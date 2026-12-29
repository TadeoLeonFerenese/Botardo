import { pathToFileURL } from 'node:url';
import { reconcilePendingOrders } from './application/reconcilePendingOrders.ts';
import { createTelemetryStore } from './application/telemetryStore.ts';
import { createAutonomousTradingLoop } from './application/tradingLoop.ts';
import type { AlertNotifierPort } from './domain/ports/alertNotifierPort.ts';
import type { ExchangePort, SpotSymbolRules } from './domain/ports/exchangePort.ts';
import { parseDecimal } from './domain/risk/decimal.ts';
import type { SpotStrategyConfig } from './domain/strategy/spotStrategy.ts';
import { parseEnv } from './infrastructure/config/env.ts';
import { openDatabase } from './infrastructure/db/client.ts';
import {
  createSqliteBotRepository,
  createSqliteDashboardReader,
} from './infrastructure/db/sqliteBotRepository.ts';
import { createSqlitePositionLedger } from './infrastructure/db/sqlitePositionLedger.ts';
import { createBinanceMarketDataAdapter } from './infrastructure/exchanges/binanceMarketDataAdapter.ts';
import { createBinanceSpotAdapter } from './infrastructure/exchanges/binanceSpotAdapter.ts';
import { evaluateFlashOutlier } from './infrastructure/exchanges/flashOutlierFilter.ts';
import { createShadowExchangeAdapter } from './infrastructure/exchanges/shadowExchangeAdapter.ts';
import { createHttpControlServer } from './infrastructure/http/server.ts';
import { createLogger } from './infrastructure/logging/logger.ts';
import { registerGracefulShutdown } from './infrastructure/runtime/lifecycle.ts';
import {
  createTelegramBotAdapter,
  type TelegramBotAdapter,
} from './infrastructure/telegram/telegramBotAdapter.ts';

const DEFAULT_STRATEGY_CONFIG: SpotStrategyConfig = {
  strategyId: 'ema-rsi-spot-v1',
  fastEmaPeriod: 9,
  slowEmaPeriod: 21,
  rsiPeriod: 14,
  rsiBuyMin: parseDecimal('50'),
  rsiBuyMax: parseDecimal('70'),
  rsiOverboughtExit: parseDecimal('78'),
  atrPeriod: 14,
  atrStopMultiplier: parseDecimal('2'),
  minStopLossPct: parseDecimal('1'),
  maxStopLossPct: parseDecimal('5'),
};

function buildDefaultShadowRules(symbols: readonly string[]): Record<string, SpotSymbolRules> {
  const rules: Record<string, SpotSymbolRules> = {};
  for (const symbol of symbols) {
    rules[symbol] = {
      symbol,
      stepSize: parseDecimal('0.0001'),
      minNotionalUsd: parseDecimal('10'),
      tickSize: parseDecimal('0.01'),
    };
  }
  return rules;
}

export async function startBot(
  rawEnv: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  const env = parseEnv(rawEnv);
  const logger = createLogger({ level: env.logLevel, name: 'botardo' });

  const dbHandle = await openDatabase(env.databaseUrl);
  const repository = createSqliteBotRepository(dbHandle.db);
  const dashboardReader = createSqliteDashboardReader(dbHandle.db);
  const ledger = createSqlitePositionLedger(dbHandle.db);
  const telemetry = createTelemetryStore();

  const logAlert: AlertNotifierPort = {
    notify(event) {
      if (event.severity === 'CRITICAL') {
        logger.error({ alert: event }, event.message);
      } else if (event.severity === 'WARN') {
        logger.warn({ alert: event }, event.message);
      } else {
        logger.info({ alert: event }, event.message);
      }
      return Promise.resolve();
    },
  };

  const marketData = createBinanceMarketDataAdapter({
    baseUrl: env.exchangeBaseUrl,
    httpTimeoutMs: env.httpTimeoutMs,
  });

  const exchange: ExchangePort =
    env.binanceApiKey !== undefined && env.binanceApiSecret !== undefined
      ? createBinanceSpotAdapter({
          baseUrl: env.exchangeBaseUrl,
          apiKey: env.binanceApiKey,
          apiSecret: env.binanceApiSecret,
          httpTimeoutMs: env.httpTimeoutMs,
        })
      : createShadowExchangeAdapter({
          config: {
            initialQuoteBalanceUsd: parseDecimal(String(env.maxCapitalUsd)),
            feeBps: parseDecimal('10'),
            slippageBps: parseDecimal('5'),
          },
          symbolRules: buildDefaultShadowRules(env.tradingSymbols),
          getReferencePrice: (symbol) => marketData.getLatestPrice(symbol),
        });

  let telegramBot: TelegramBotAdapter | undefined;
  if (env.telegramBotToken !== undefined && env.telegramAllowedChatId !== undefined) {
    telegramBot = createTelegramBotAdapter({
      botToken: env.telegramBotToken,
      allowedChatId: env.telegramAllowedChatId,
      mode: env.exchangeMode,
      repository,
      ledger,
      exchange,
      onError: (context, error) => {
        logger.error({ context, err: error }, 'Telegram adapter error');
      },
    });
  }

  const alerts: AlertNotifierPort = {
    async notify(event) {
      await logAlert.notify(event);
      if (telegramBot !== undefined) {
        await telegramBot.notify(event);
      }
    },
  };

  const reconciliation = await reconcilePendingOrders({
    exchange,
    repository,
    alerts,
  });

  logger.info(
    {
      mode: env.exchangeMode,
      checked: reconciliation.checked,
      updated: reconciliation.updated,
      unresolved: reconciliation.unresolved.length,
      errors: reconciliation.errors.length,
    },
    'Startup order reconciliation completed',
  );

  const tradingLoop = createAutonomousTradingLoop(
    {
      mode: env.exchangeMode,
      marketData,
      exchange,
      repository,
      ledger,
      alerts,
      validatePrice: (candidate, history) => evaluateFlashOutlier(candidate, history),
      onCycleResult: (symbol, result) => {
        telemetry.recordCycle(symbol, result);
        logger.info({ symbol, outcome: result.outcome }, 'Trading cycle completed');
      },
      onError: (context, error) => {
        logger.error({ context, err: error }, 'Trading loop error');
      },
    },
    {
      symbols: env.tradingSymbols,
      interval: env.tradingInterval,
      candleLimit: 60,
      pollMs: env.tradingPollMs,
      strategyConfig: DEFAULT_STRATEGY_CONFIG,
      tradeNotionalUsd: parseDecimal(String(env.tradingNotionalUsd)),
      maxCapitalUsd: parseDecimal(String(env.maxCapitalUsd)),
      maxPositionUsd: parseDecimal(String(env.maxPositionUsd)),
      maxDailyLossPct: parseDecimal(String(env.maxDailyLossPct)),
    },
  );

  const server = await createHttpControlServer({
    mode: env.exchangeMode,
    ...(env.apiBearerToken !== undefined ? { apiBearerToken: env.apiBearerToken } : {}),
    ...(env.corsOrigins !== undefined ? { corsOrigins: env.corsOrigins } : {}),
    repository,
    exchange,
    alerts,
    ledger,
    dashboardReader,
    getTelemetry: () => telemetry.getSnapshot(),
    initialCapitalUsd: parseDecimal(String(env.maxCapitalUsd)),
    logger,
  });

  registerGracefulShutdown({
    stopLoop: () => {
      tradingLoop.stop();
      telegramBot?.stop();
    },
    closeServer: () => server.close(),
    closeDatabase: () => {
      dbHandle.close();
    },
    logger,
  });

  await server.listen({ host: env.host, port: env.port });
  logger.info(
    {
      host: env.host,
      port: env.port,
      mode: env.exchangeMode,
      tradingEnabled: env.tradingEnabled,
      telegramEnabled: telegramBot !== undefined,
      symbols: env.tradingSymbols,
      interval: env.tradingInterval,
    },
    'Botardo HTTP API ready',
  );

  if (telegramBot !== undefined) {
    telegramBot.start();
    logger.info('Telegram control bot polling started');
  }

  if (env.tradingEnabled) {
    tradingLoop.start();
    logger.info(
      { symbols: env.tradingSymbols, interval: env.tradingInterval, pollMs: env.tradingPollMs },
      'Autonomous trading loop started',
    );
  }
}

const isDirectExecution =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  startBot().catch((error: unknown) => {
    const fallbackLogger = createLogger({ level: 'error', name: 'botardo' });
    fallbackLogger.fatal({ err: error }, 'Fatal startup failure');
    process.exit(1);
  });
}
