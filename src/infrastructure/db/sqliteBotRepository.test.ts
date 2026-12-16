import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { generateClientOrderId } from '../../domain/orders/clientOrderId.ts';
import {
  createSpotOrderIntent,
  type SpotOrder,
  transitionOrderState,
} from '../../domain/orders/orderStateMachine.ts';
import { formatDecimal, parseDecimal } from '../../domain/risk/decimal.ts';
import { type DatabaseHandle, openDatabase } from './client.ts';
import { auditEvents } from './schema.ts';
import { createSqliteBotRepository, OrderNotFoundError } from './sqliteBotRepository.ts';

function makeOrder(
  intentId: string,
  overrides: {
    readonly createdAtMs?: number;
    readonly orderType?: 'MARKET' | 'LIMIT';
    readonly quantity?: string;
    readonly limitPrice?: string;
  } = {},
): SpotOrder {
  const idResult = generateClientOrderId({
    mode: 'TESTNET',
    strategyId: 'shadow-v1',
    symbol: 'BTCUSDT',
    side: 'BUY',
    intentId,
  });
  if (!idResult.ok) {
    throw new Error('Failed to generate test clientOrderId');
  }

  const orderType = overrides.orderType ?? 'MARKET';
  const intent = createSpotOrderIntent({
    clientOrderId: idResult.clientOrderId,
    mode: 'TESTNET',
    symbol: 'BTCUSDT',
    side: 'BUY',
    orderType,
    quantity: parseDecimal(overrides.quantity ?? '0.12345678'),
    ...(orderType === 'LIMIT'
      ? { limitPrice: parseDecimal(overrides.limitPrice ?? '65432.1') }
      : {}),
    createdAtMs: overrides.createdAtMs ?? 1_700_000_000_000,
  });
  if (!intent.ok) {
    throw new Error(`Failed to create test order: ${intent.reason}`);
  }
  return intent.order;
}

describe('sqliteBotRepository (durable BotRepositoryPort)', () => {
  const openHandles: DatabaseHandle[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (openHandles.length > 0) {
      openHandles.pop()?.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir !== undefined) {
        try {
          await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 20 });
        } catch {
          // On Windows, @libsql/client may hold WAL/SHM handles in os.tmpdir() until process exit
        }
      }
    }
  });

  async function createMemoryRepo() {
    const handle = await openDatabase(':memory:');
    openHandles.push(handle);
    return { handle, repo: createSqliteBotRepository(handle.db) };
  }

  it('atomically persists order intent once and returns existing order on duplicate or concurrent calls', async () => {
    const { repo } = await createMemoryRepo();
    const order = makeOrder('sig-concurrent-1', {
      orderType: 'LIMIT',
      quantity: '0.12345678',
      limitPrice: '65432.1',
    });

    const [first, second] = await Promise.all([
      repo.recordOrderIntentIfAbsent(order),
      repo.recordOrderIntentIfAbsent(order),
    ]);

    const createdCount = [first, second].filter((r) => r.created).length;
    const duplicateResult = first.created ? second : first;
    expect(createdCount).toBe(1);
    expect(duplicateResult.created).toBe(false);
    if (!duplicateResult.created) {
      expect(duplicateResult.existingOrder.clientOrderId).toBe(order.clientOrderId);
      expect(formatDecimal(duplicateResult.existingOrder.quantity)).toBe('0.12345678');
      expect(duplicateResult.existingOrder.limitPrice).toBe(parseDecimal('65432.1'));
    }

    const fetched = await repo.getOrderByClientOrderId(order.clientOrderId);
    expect(fetched).toEqual(order);
    expect(await repo.getOrderByClientOrderId('bot_t_000000000000000000000000')).toBeNull();
  });

  it('persists order state transitions and rejects updating a non-existent order', async () => {
    const { repo } = await createMemoryRepo();
    const pending = makeOrder('sig-update-1', { quantity: '1' });
    await repo.recordOrderIntentIfAbsent(pending);

    const submitted = transitionOrderState(pending, {
      nextStatus: 'SUBMITTED',
      exchangeOrderId: 'bin-9001',
      updatedAtMs: 1_700_000_001_000,
    });
    expect(submitted.ok).toBe(true);
    if (!submitted.ok) return;

    await repo.updateOrder(submitted.order);
    const loaded = await repo.getOrderByClientOrderId(pending.clientOrderId);
    expect(loaded?.status).toBe('SUBMITTED');
    expect(loaded?.exchangeOrderId).toBe('bin-9001');

    const unknownOrder = makeOrder('sig-never-persisted');
    await expect(repo.updateOrder(unknownOrder)).rejects.toBeInstanceOf(OrderNotFoundError);
  });

  it('returns only non-terminal orders in chronological order for startup reconciliation', async () => {
    const { repo } = await createMemoryRepo();

    const oPending = makeOrder('rec-pending', { createdAtMs: 300 });
    const oUnknown = makeOrder('rec-unknown', { createdAtMs: 100 });
    const oSubmitted = makeOrder('rec-submitted', { createdAtMs: 400 });
    const oPartial = makeOrder('rec-partial', { createdAtMs: 200, quantity: '2' });
    const oFilled = makeOrder('rec-filled', { createdAtMs: 50 });
    const oCanceled = makeOrder('rec-canceled', { createdAtMs: 60 });
    const oFailed = makeOrder('rec-failed', { createdAtMs: 70 });

    for (const o of [oPending, oUnknown, oSubmitted, oPartial, oFilled, oCanceled, oFailed]) {
      await repo.recordOrderIntentIfAbsent(o);
    }

    const tUnknown = transitionOrderState(oUnknown, {
      nextStatus: 'UNKNOWN_OUTCOME',
      updatedAtMs: 101,
    });
    const tSubmitted = transitionOrderState(oSubmitted, {
      nextStatus: 'SUBMITTED',
      exchangeOrderId: 'bin-sub',
      updatedAtMs: 401,
    });
    const tPartialSub = transitionOrderState(oPartial, {
      nextStatus: 'SUBMITTED',
      exchangeOrderId: 'bin-part',
      updatedAtMs: 201,
    });
    const tPartial = tPartialSub.ok
      ? transitionOrderState(tPartialSub.order, {
          nextStatus: 'PARTIALLY_FILLED',
          filledQuantity: parseDecimal('0.5'),
          updatedAtMs: 202,
        })
      : tPartialSub;
    const tFilledUnk = transitionOrderState(oFilled, {
      nextStatus: 'UNKNOWN_OUTCOME',
      updatedAtMs: 51,
    });
    const tFilled = tFilledUnk.ok
      ? transitionOrderState(tFilledUnk.order, { nextStatus: 'FILLED', updatedAtMs: 52 })
      : tFilledUnk;
    const tCanceledUnk = transitionOrderState(oCanceled, {
      nextStatus: 'UNKNOWN_OUTCOME',
      updatedAtMs: 61,
    });
    const tCanceled = tCanceledUnk.ok
      ? transitionOrderState(tCanceledUnk.order, { nextStatus: 'CANCELED', updatedAtMs: 62 })
      : tCanceledUnk;
    const tFailed = transitionOrderState(oFailed, {
      nextStatus: 'FAILED_BEFORE_EXCHANGE',
      updatedAtMs: 71,
    });

    for (const res of [tUnknown, tSubmitted, tPartial, tFilled, tCanceled, tFailed]) {
      expect(res.ok).toBe(true);
      if (res.ok) {
        await repo.updateOrder(res.order);
      }
    }

    const queue = await repo.listOrdersPendingReconciliation();
    expect(queue.map((o) => o.clientOrderId)).toEqual([
      oUnknown.clientOrderId,
      oPartial.clientOrderId,
      oPending.clientOrderId,
      oSubmitted.clientOrderId,
    ]);
  });

  it('defaults bot risk state to ACTIVE, persists HALTED states, and appends audit events', async () => {
    const { handle, repo } = await createMemoryRepo();

    expect(await repo.getBotRiskState()).toBe('ACTIVE');

    await repo.setBotRiskState('HALTED_KILL_SWITCH', 1_700_000_010_000);
    expect(await repo.getBotRiskState()).toBe('HALTED_KILL_SWITCH');

    await repo.appendAuditEvent({
      eventType: 'KILL_SWITCH_TRIGGERED',
      actor: 'operator',
      reason: 'Emergency halt',
      metadata: { source: 'http', ip: '127.0.0.1' },
      createdAtMs: 1_700_000_010_000,
    });
    await repo.appendAuditEvent({
      eventType: 'MANUAL_CHECK',
      actor: 'operator',
      reason: 'No metadata event',
      createdAtMs: 1_700_000_011_000,
    });

    const rows = await handle.db.select().from(auditEvents);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      eventType: 'KILL_SWITCH_TRIGGERED',
      actor: 'operator',
      reason: 'Emergency halt',
      metadataJson: JSON.stringify({ source: 'http', ip: '127.0.0.1' }),
    });
    expect(rows[1]?.metadataJson).toBeNull();
  });

  it('enables WAL + FULL sync on file-backed DB and preserves orders, halt state, and audit events across restarts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'botardo-db-'));
    tempDirs.push(dir);
    const dbFileUrl = pathToFileURL(join(dir, 'nested', 'bot.db')).href;

    const handle1 = await openDatabase(dbFileUrl);
    const journalMode = await handle1.client.execute('PRAGMA journal_mode');
    const syncMode = await handle1.client.execute('PRAGMA synchronous');
    const rawJournalMode = journalMode.rows[0]?.[0];
    expect(typeof rawJournalMode === 'string' ? rawJournalMode.toLowerCase() : '').toBe('wal');
    expect(Number(syncMode.rows[0]?.[0])).toBe(2);

    const repo1 = createSqliteBotRepository(handle1.db);
    const order = makeOrder('sig-restart-1', { quantity: '0.5' });
    await repo1.recordOrderIntentIfAbsent(order);
    await repo1.setBotRiskState('HALTED_DAILY_LOSS', 1_700_000_020_000);
    await repo1.appendAuditEvent({
      eventType: 'DAILY_LOSS_HALT',
      actor: 'circuit-breaker',
      reason: 'Daily loss >= 2%',
      createdAtMs: 1_700_000_020_000,
    });
    handle1.close();

    // Reopen on the same file (idempotent DDL + crash survival)
    const handle2 = await openDatabase(dbFileUrl);
    openHandles.push(handle2);
    const repo2 = createSqliteBotRepository(handle2.db);

    expect(await repo2.getBotRiskState()).toBe('HALTED_DAILY_LOSS');
    const restoredOrder = await repo2.getOrderByClientOrderId(order.clientOrderId);
    expect(restoredOrder).toEqual(order);
    const restoredAudits = await handle2.db.select().from(auditEvents);
    expect(restoredAudits).toHaveLength(1);
    expect(restoredAudits[0]?.eventType).toBe('DAILY_LOSS_HALT');
  });
});
