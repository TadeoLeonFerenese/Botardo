import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import { z } from 'zod';
import { reactivateBot, triggerKillSwitch } from '../../application/botControlUseCases.ts';
import { reconcilePendingOrders } from '../../application/reconcilePendingOrders.ts';
import type { TelemetrySnapshot } from '../../application/telemetryStore.ts';
import type { ExchangeMode } from '../../domain/exchangeMode.ts';
import type { AlertNotifierPort } from '../../domain/ports/alertNotifierPort.ts';
import type { BotRepositoryPort } from '../../domain/ports/botRepositoryPort.ts';
import type { ExchangePort } from '../../domain/ports/exchangePort.ts';
import type { PositionLedgerPort } from '../../domain/ports/positionLedgerPort.ts';
import {
  add,
  type Decimal,
  formatDecimal,
  mulFloor,
  parseDecimal,
  sub,
  ZERO_DECIMAL,
} from '../../domain/risk/decimal.ts';
import {
  DEFAULT_STRATEGY_PROFILE,
  type StrategyProfile,
} from '../../domain/strategy/strategyProfiles.ts';
import type { DashboardReader } from '../db/sqliteBotRepository.ts';
import { verifyBearerToken } from './bearerAuth.ts';
import { DASHBOARD_HTML, DASHBOARD_JS } from './dashboardAssets.ts';

const DEFAULT_RATE_LIMIT_MAX = 60;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;

const killSwitchBodySchema = z.object({
  actor: z.string().trim().min(1, { error: 'actor is required' }),
  reason: z.string().trim().min(1, { error: 'reason is required' }),
});

const reactivateBodySchema = z.object({
  actor: z.string().trim().min(1, { error: 'actor is required' }),
  confirmation: z.string(),
});

export interface HttpControlServerDeps {
  readonly mode: ExchangeMode;
  readonly apiBearerToken?: string;
  readonly repository: BotRepositoryPort;
  readonly exchange: ExchangePort;
  readonly alerts: AlertNotifierPort;
  readonly ledger?: PositionLedgerPort;
  readonly dashboardReader?: DashboardReader;
  readonly getTelemetry?: () => TelemetrySnapshot;
  readonly initialCapitalUsd?: Decimal;
  readonly strategyProfile?: StrategyProfile;
  readonly logger?: Logger;
  readonly corsOrigins?: readonly string[] | false;
  readonly rateLimitMax?: number;
  readonly rateLimitWindowMs?: number;
  readonly nowMs?: () => number;
}

export async function createHttpControlServer(
  deps: HttpControlServerDeps,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  await app.register(helmet);
  await app.register(cors, {
    origin:
      deps.corsOrigins === undefined || deps.corsOrigins === false ? false : [...deps.corsOrigins],
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  });
  await app.register(rateLimit, {
    max: deps.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX,
    timeWindow: deps.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS,
  });

  app.setErrorHandler((error, _request, reply) => {
    const statusCode =
      typeof error === 'object' &&
      error !== null &&
      'statusCode' in error &&
      typeof (error as { readonly statusCode?: unknown }).statusCode === 'number'
        ? (error as { readonly statusCode: number }).statusCode
        : 500;

    if (statusCode === 429) {
      return reply.code(429).send({ error: 'RATE_LIMIT_EXCEEDED' });
    }

    deps.logger?.error({ err: error }, 'Unhandled HTTP control server error');
    return reply.code(500).send({ error: 'INTERNAL_ERROR' });
  });

  app.get('/', (_request, reply) => {
    return reply.code(200).type('text/html; charset=utf-8').send(DASHBOARD_HTML);
  });

  app.get('/dashboard.js', (_request, reply) => {
    return reply.code(200).type('application/javascript; charset=utf-8').send(DASHBOARD_JS);
  });

  async function buildSnapshotPayload() {
    const now = (deps.nowMs ?? Date.now)();
    const utcDay = new Date(now).toISOString().slice(0, 10);

    const [
      riskState,
      pendingOrders,
      openPositions,
      dailyPnlUsd,
      totalRealizedPnlUsd,
      recentOrders,
      recentAuditEvents,
    ] = await Promise.all([
      deps.repository.getBotRiskState(),
      deps.repository.listOrdersPendingReconciliation(),
      deps.ledger !== undefined ? deps.ledger.listOpenPositions() : Promise.resolve([]),
      deps.ledger !== undefined
        ? deps.ledger.getDailyRealizedPnlUsd(utcDay)
        : Promise.resolve(ZERO_DECIMAL),
      deps.ledger !== undefined
        ? deps.ledger.getTotalRealizedPnlUsd()
        : Promise.resolve(ZERO_DECIMAL),
      deps.dashboardReader !== undefined
        ? deps.dashboardReader.listRecentOrders(15)
        : Promise.resolve([]),
      deps.dashboardReader !== undefined
        ? deps.dashboardReader.listRecentAuditEvents(15)
        : Promise.resolve([]),
    ]);

    const telemetry = deps.getTelemetry?.() ?? { symbols: [], recentTicks: [] };
    const priceBySymbol = new Map<string, Decimal>();
    for (const item of telemetry.symbols) {
      priceBySymbol.set(item.symbol, parseDecimal(item.latestPrice));
    }

    let openCostBasisUsd = ZERO_DECIMAL;
    let inPositionsUsd = ZERO_DECIMAL;
    for (const pos of openPositions) {
      const markPrice = priceBySymbol.get(pos.symbol) ?? pos.entryPrice;
      openCostBasisUsd = add(openCostBasisUsd, mulFloor(pos.quantity, pos.entryPrice));
      inPositionsUsd = add(inPositionsUsd, mulFloor(pos.quantity, markPrice));
    }

    const initialCapitalUsd = deps.initialCapitalUsd ?? parseDecimal('1000');
    const availableUsd = sub(add(initialCapitalUsd, totalRealizedPnlUsd), openCostBasisUsd);
    const totalEquityUsd = add(availableUsd, inPositionsUsd);
    const unrealizedPnlUsd = sub(inPositionsUsd, openCostBasisUsd);

    return {
      mode: deps.mode,
      strategyProfile: deps.strategyProfile ?? DEFAULT_STRATEGY_PROFILE,
      riskState,
      pendingOrdersCount: pendingOrders.length,
      initialCapitalUsd: formatDecimal(initialCapitalUsd),
      availableUsd: formatDecimal(availableUsd),
      inPositionsUsd: formatDecimal(inPositionsUsd),
      totalEquityUsd: formatDecimal(totalEquityUsd),
      unrealizedPnlUsd: formatDecimal(unrealizedPnlUsd),
      totalRealizedPnlUsd: formatDecimal(totalRealizedPnlUsd),
      dailyPnlUsd: formatDecimal(dailyPnlUsd),
      updatedAtMs: now,
      symbols: telemetry.symbols,
      recentTicks: telemetry.recentTicks,
      openPositions: openPositions.map((pos) => ({
        symbol: pos.symbol,
        quantity: formatDecimal(pos.quantity),
        entryPrice: formatDecimal(pos.entryPrice),
        stopLossPct: formatDecimal(pos.stopLossPct),
        openedAtMs: pos.openedAtMs,
        updatedAtMs: pos.updatedAtMs,
      })),
      recentOrders: recentOrders.map((order) => ({
        clientOrderId: order.clientOrderId,
        symbol: order.symbol,
        side: order.side,
        quantity: formatDecimal(order.quantity),
        filledQuantity: formatDecimal(order.filledQuantity),
        status: order.status,
        updatedAtMs: order.updatedAtMs,
      })),
      recentAuditEvents,
    };
  }

  app.get('/dashboard/snapshot', async (_request, reply) => {
    return reply.code(200).send(await buildSnapshotPayload());
  });

  app.get('/health', async (_request, reply) => {
    const riskState = await deps.repository.getBotRiskState();
    return reply.code(200).send({
      status: 'ok',
      mode: deps.mode,
      riskState,
    });
  });

  await app.register(
    (v1) => {
      v1.addHook('onRequest', async (request, reply) => {
        const authResult = verifyBearerToken(request.headers.authorization, deps.apiBearerToken);
        if (authResult === 'NOT_CONFIGURED') {
          return reply.code(503).send({ error: 'AUTH_NOT_CONFIGURED' });
        }
        if (authResult === 'UNAUTHORIZED') {
          return reply.code(401).send({ error: 'UNAUTHORIZED' });
        }
        return undefined;
      });

      v1.get('/bot/status', async (_request, reply) => {
        const [riskState, pendingOrders] = await Promise.all([
          deps.repository.getBotRiskState(),
          deps.repository.listOrdersPendingReconciliation(),
        ]);

        return reply.code(200).send({
          mode: deps.mode,
          riskState,
          pendingOrdersCount: pendingOrders.length,
        });
      });

      v1.get('/bot/telemetry', async (_request, reply) => {
        return reply.code(200).send(await buildSnapshotPayload());
      });

      v1.post('/bot/kill-switch', async (request, reply) => {
        const parsed = killSwitchBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply.code(400).send({ error: 'INVALID_BODY' });
        }

        const nowMs = (deps.nowMs ?? Date.now)();
        const result = await triggerKillSwitch(
          {
            repository: deps.repository,
            alerts: deps.alerts,
          },
          { ...parsed.data, nowMs },
        );

        return reply.code(200).send({
          ok: true,
          riskState: result.state,
        });
      });

      v1.post('/bot/reactivate', async (request, reply) => {
        const parsed = reactivateBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply.code(400).send({ error: 'INVALID_BODY' });
        }

        const nowMs = (deps.nowMs ?? Date.now)();
        const result = await reactivateBot(
          {
            repository: deps.repository,
            alerts: deps.alerts,
          },
          { ...parsed.data, nowMs },
        );

        if (!result.ok) {
          return reply.code(400).send({ ok: false, reason: result.reason });
        }

        return reply.code(200).send({
          ok: true,
          riskState: result.state,
        });
      });

      v1.post('/bot/reconcile', async (_request, reply) => {
        const nowMs = (deps.nowMs ?? Date.now)();
        const report = await reconcilePendingOrders(
          {
            exchange: deps.exchange,
            repository: deps.repository,
            alerts: deps.alerts,
          },
          nowMs,
        );

        return reply.code(200).send({
          reconciledCount: report.updated,
          unresolvedCount: report.unresolved.length,
          errorCount: report.errors.length,
        });
      });
    },
    { prefix: '/v1' },
  );

  return app;
}
