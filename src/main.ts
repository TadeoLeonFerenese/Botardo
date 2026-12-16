import { pathToFileURL } from 'node:url';
import { reconcilePendingOrders } from './application/reconcilePendingOrders.ts';
import type { AlertNotifierPort } from './domain/ports/alertNotifierPort.ts';
import type { ExchangePort } from './domain/ports/exchangePort.ts';
import { parseDecimal } from './domain/risk/decimal.ts';
import { parseEnv } from './infrastructure/config/env.ts';
import { openDatabase } from './infrastructure/db/client.ts';
import { createSqliteBotRepository } from './infrastructure/db/sqliteBotRepository.ts';
import { createBinanceSpotAdapter } from './infrastructure/exchanges/binanceSpotAdapter.ts';
import { createShadowExchangeAdapter } from './infrastructure/exchanges/shadowExchangeAdapter.ts';
import { createHttpControlServer } from './infrastructure/http/server.ts';
import { createLogger } from './infrastructure/logging/logger.ts';
import { registerGracefulShutdown } from './infrastructure/runtime/lifecycle.ts';

export async function startBot(
  rawEnv: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  const env = parseEnv(rawEnv);
  const logger = createLogger({ level: env.logLevel, name: 'botardo' });

  const dbHandle = await openDatabase(env.databaseUrl);
  const repository = createSqliteBotRepository(dbHandle.db);

  const alerts: AlertNotifierPort = {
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
          symbolRules: {},
          getReferencePrice: (symbol) =>
            Promise.reject(new Error(`No reference price feed configured for ${symbol}`)),
        });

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

  const server = await createHttpControlServer({
    mode: env.exchangeMode,
    ...(env.apiBearerToken !== undefined ? { apiBearerToken: env.apiBearerToken } : {}),
    repository,
    exchange,
    alerts,
    logger,
  });

  registerGracefulShutdown({
    closeServer: () => server.close(),
    closeDatabase: () => {
      dbHandle.close();
    },
    logger,
  });

  await server.listen({ host: env.host, port: env.port });
  logger.info({ host: env.host, port: env.port, mode: env.exchangeMode }, 'Botardo HTTP API ready');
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
