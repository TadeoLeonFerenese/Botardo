import { describe, expect, it } from 'vitest';
import { createTelemetryStore } from '../../application/telemetryStore.ts';
import type { AlertEvent, AlertNotifierPort } from '../../domain/ports/alertNotifierPort.ts';
import type { SpotSymbolRules } from '../../domain/ports/exchangePort.ts';
import { parseDecimal, ZERO_DECIMAL } from '../../domain/risk/decimal.ts';
import { openDatabase } from '../db/client.ts';
import {
  createSqliteBotRepository,
  createSqliteDashboardReader,
} from '../db/sqliteBotRepository.ts';
import { createSqlitePositionLedger } from '../db/sqlitePositionLedger.ts';
import { createShadowExchangeAdapter } from '../exchanges/shadowExchangeAdapter.ts';
import { createHttpControlServer } from './server.ts';

const TEST_TOKEN = '0123456789abcdef0123456789abcdef';

const BTC_RULES: SpotSymbolRules = {
  symbol: 'BTCUSDT',
  stepSize: parseDecimal('0.001'),
  minNotionalUsd: parseDecimal('10'),
  tickSize: parseDecimal('0.01'),
};

function makeShadowExchange() {
  return createShadowExchangeAdapter({
    config: {
      initialQuoteBalanceUsd: parseDecimal('1000'),
      feeBps: ZERO_DECIMAL,
      slippageBps: ZERO_DECIMAL,
    },
    symbolRules: { BTCUSDT: BTC_RULES },
    getReferencePrice: () => Promise.resolve(parseDecimal('100')),
  });
}

describe('httpControlServer', () => {
  it('enforces fail-closed auth (401 missing/invalid, 503 unconfigured) on /v1/* routes', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
    const alerts: AlertNotifierPort = { notify: () => Promise.resolve() };
    const exchange = makeShadowExchange();

    const authedServer = await createHttpControlServer({
      mode: 'TESTNET',
      apiBearerToken: TEST_TOKEN,
      repository,
      exchange,
      alerts,
    });
    const unconfiguredServer = await createHttpControlServer({
      mode: 'TESTNET',
      repository,
      exchange,
      alerts,
    });

    try {
      const noHeader = await authedServer.inject({ method: 'GET', url: '/v1/bot/status' });
      expect(noHeader.statusCode).toBe(401);

      const wrongToken = await authedServer.inject({
        method: 'GET',
        url: '/v1/bot/status',
        headers: { authorization: 'Bearer wrong-token' },
      });
      expect(wrongToken.statusCode).toBe(401);

      const unconfigured = await unconfiguredServer.inject({
        method: 'GET',
        url: '/v1/bot/status',
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
      });
      expect(unconfigured.statusCode).toBe(503);
      expect(unconfigured.json()).toEqual({ error: 'AUTH_NOT_CONFIGURED' });
    } finally {
      await authedServer.close();
      await unconfiguredServer.close();
      dbHandle.close();
    }
  });

  it('serves public /health with Helmet security headers and enforces rate limit 429', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
    const alerts: AlertNotifierPort = { notify: () => Promise.resolve() };
    const server = await createHttpControlServer({
      mode: 'TESTNET',
      apiBearerToken: TEST_TOKEN,
      repository,
      exchange: makeShadowExchange(),
      alerts,
      rateLimitMax: 2,
      rateLimitWindowMs: 60_000,
    });

    try {
      const r1 = await server.inject({ method: 'GET', url: '/health' });
      expect(r1.statusCode).toBe(200);
      expect(r1.headers['x-content-type-options']).toBe('nosniff');
      expect(r1.json()).toEqual({ status: 'ok', mode: 'TESTNET', riskState: 'ACTIVE' });

      const r2 = await server.inject({ method: 'GET', url: '/health' });
      expect(r2.statusCode).toBe(200);

      const r3 = await server.inject({ method: 'GET', url: '/health' });
      expect(r3.statusCode).toBe(429);
    } finally {
      await server.close();
      dbHandle.close();
    }
  });

  it('handles kill-switch, blank & valid reactivation, status, and reconcile end-to-end', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
    const sentAlerts: AlertEvent[] = [];
    const alerts: AlertNotifierPort = {
      notify: (event) => {
        sentAlerts.push(event);
        return Promise.resolve();
      },
    };
    const server = await createHttpControlServer({
      mode: 'TESTNET',
      apiBearerToken: TEST_TOKEN,
      repository,
      exchange: makeShadowExchange(),
      alerts,
      nowMs: () => 1_700_000_000_000,
    });

    const authHeaders = { authorization: `Bearer ${TEST_TOKEN}` };

    try {
      const invalidKill = await server.inject({
        method: 'POST',
        url: '/v1/bot/kill-switch',
        headers: authHeaders,
        payload: { actor: '', reason: '' },
      });
      expect(invalidKill.statusCode).toBe(400);

      const killRes = await server.inject({
        method: 'POST',
        url: '/v1/bot/kill-switch',
        headers: authHeaders,
        payload: { actor: 'operator', reason: 'Emergency halt' },
      });
      expect(killRes.statusCode).toBe(200);
      expect(killRes.json()).toEqual({ ok: true, riskState: 'HALTED_KILL_SWITCH' });

      const statusAfterKill = await server.inject({
        method: 'GET',
        url: '/v1/bot/status',
        headers: authHeaders,
      });
      expect(statusAfterKill.statusCode).toBe(200);
      expect(statusAfterKill.json()).toEqual({
        mode: 'TESTNET',
        riskState: 'HALTED_KILL_SWITCH',
        pendingOrdersCount: 0,
      });

      const blankReactivate = await server.inject({
        method: 'POST',
        url: '/v1/bot/reactivate',
        headers: authHeaders,
        payload: { actor: 'operator', confirmation: '   ' },
      });
      expect(blankReactivate.statusCode).toBe(400);
      expect(await repository.getBotRiskState()).toBe('HALTED_KILL_SWITCH');

      const okReactivate = await server.inject({
        method: 'POST',
        url: '/v1/bot/reactivate',
        headers: authHeaders,
        payload: { actor: 'operator', confirmation: 'Verified exchange fills' },
      });
      expect(okReactivate.statusCode).toBe(200);
      expect(okReactivate.json()).toEqual({ ok: true, riskState: 'ACTIVE' });

      const reconcileRes = await server.inject({
        method: 'POST',
        url: '/v1/bot/reconcile',
        headers: authHeaders,
      });
      expect(reconcileRes.statusCode).toBe(200);
      expect(reconcileRes.json()).toEqual({
        reconciledCount: 0,
        unresolvedCount: 0,
        errorCount: 0,
      });

      expect(sentAlerts).toHaveLength(2);
    } finally {
      await server.close();
      dbHandle.close();
    }
  });

  it('serves CSP-safe dashboard HTML, external JS, and secret-free live telemetry snapshot', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
    const ledger = createSqlitePositionLedger(dbHandle.db);
    const dashboardReader = createSqliteDashboardReader(dbHandle.db);
    const telemetry = createTelemetryStore();
    telemetry.recordCycle(
      'BTCUSDT',
      {
        outcome: 'HOLD',
        reason: 'NO_SIGNAL',
        latestPrice: parseDecimal('67000'),
        indicators: {
          fastEma: parseDecimal('66900'),
          slowEma: parseDecimal('66800'),
          rsi: parseDecimal('55'),
          atr: parseDecimal('150'),
        },
      },
      1_700_000_000_000,
    );

    const server = await createHttpControlServer({
      mode: 'TESTNET',
      apiBearerToken: TEST_TOKEN,
      repository,
      exchange: makeShadowExchange(),
      alerts: { notify: () => Promise.resolve() },
      ledger,
      dashboardReader,
      getTelemetry: () => telemetry.getSnapshot(),
      nowMs: () => 1_700_000_000_000,
    });

    try {
      const htmlRes = await server.inject({ method: 'GET', url: '/' });
      expect(htmlRes.statusCode).toBe(200);
      expect(htmlRes.headers['content-type']).toContain('text/html');
      expect(htmlRes.body).toContain('<script src="/dashboard.js" defer></script>');

      const jsRes = await server.inject({ method: 'GET', url: '/dashboard.js' });
      expect(jsRes.statusCode).toBe(200);
      expect(jsRes.headers['content-type']).toContain('application/javascript');

      const snapRes = await server.inject({ method: 'GET', url: '/dashboard/snapshot' });
      expect(snapRes.statusCode).toBe(200);
      expect(snapRes.body).not.toContain(TEST_TOKEN);
      expect(snapRes.json()).toMatchObject({
        mode: 'TESTNET',
        riskState: 'ACTIVE',
        initialCapitalUsd: '1000',
        availableUsd: '1000',
        totalEquityUsd: '1000',
        totalRealizedPnlUsd: '0',
        dailyPnlUsd: '0',
        symbols: [{ symbol: 'BTCUSDT', latestPrice: '67000', outcome: 'HOLD' }],
      });

      const unauthedTelemetry = await server.inject({ method: 'GET', url: '/v1/bot/telemetry' });
      expect(unauthedTelemetry.statusCode).toBe(401);

      const authedTelemetry = await server.inject({
        method: 'GET',
        url: '/v1/bot/telemetry',
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
      });
      expect(authedTelemetry.statusCode).toBe(200);
      expect(authedTelemetry.json()).toMatchObject({
        mode: 'TESTNET',
        totalEquityUsd: '1000',
      });
    } finally {
      await server.close();
      dbHandle.close();
    }
  });

  it('enforces explicit CORS allowlist for external clients like quant-pulse', async () => {
    const dbHandle = await openDatabase(':memory:');
    const repository = createSqliteBotRepository(dbHandle.db);
    const server = await createHttpControlServer({
      mode: 'TESTNET',
      apiBearerToken: TEST_TOKEN,
      repository,
      exchange: makeShadowExchange(),
      alerts: { notify: () => Promise.resolve() },
      corsOrigins: ['https://localhost', 'capacitor://localhost'],
    });

    try {
      const allowed = await server.inject({
        method: 'GET',
        url: '/v1/bot/telemetry',
        headers: {
          authorization: `Bearer ${TEST_TOKEN}`,
          origin: 'https://localhost',
        },
      });
      expect(allowed.statusCode).toBe(200);
      expect(allowed.headers['access-control-allow-origin']).toBe('https://localhost');

      const blocked = await server.inject({
        method: 'GET',
        url: '/v1/bot/telemetry',
        headers: {
          authorization: `Bearer ${TEST_TOKEN}`,
          origin: 'https://evil.example.com',
        },
      });
      expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await server.close();
      dbHandle.close();
    }
  });
});
