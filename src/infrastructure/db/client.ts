import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Client, createClient } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema.ts';

export type BotDatabase = LibSQLDatabase<typeof schema>;

export interface DatabaseHandle {
  readonly client: Client;
  readonly db: BotDatabase;
  close(): void;
}

const BOOTSTRAP_STATEMENTS: readonly string[] = [
  'PRAGMA journal_mode = WAL',
  'PRAGMA synchronous = FULL',
  'PRAGMA busy_timeout = 5000',
  'PRAGMA foreign_keys = ON',
  `CREATE TABLE IF NOT EXISTS orders (
    client_order_id TEXT PRIMARY KEY,
    mode TEXT NOT NULL,
    symbol TEXT NOT NULL,
    side TEXT NOT NULL,
    order_type TEXT NOT NULL,
    quantity TEXT NOT NULL,
    filled_quantity TEXT NOT NULL,
    limit_price TEXT,
    exchange_order_id TEXT,
    status TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status)',
  `CREATE TABLE IF NOT EXISTS bot_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    risk_state TEXT NOT NULL,
    updated_at_ms INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS audit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    actor TEXT NOT NULL,
    reason TEXT NOT NULL,
    metadata_json TEXT,
    created_at_ms INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS open_positions (
    symbol TEXT PRIMARY KEY,
    quantity TEXT NOT NULL,
    entry_price TEXT NOT NULL,
    stop_loss_pct TEXT NOT NULL,
    opened_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS daily_pnl (
    utc_day TEXT PRIMARY KEY,
    realized_pnl_usd TEXT NOT NULL,
    updated_at_ms INTEGER NOT NULL
  )`,
];

function ensureParentDirectory(databaseUrl: string): void {
  if (!databaseUrl.startsWith('file:')) {
    return;
  }

  const withoutQuery = databaseUrl.split('?')[0] ?? databaseUrl;
  if (withoutQuery === 'file::memory:') {
    return;
  }

  const filePath = withoutQuery.startsWith('file://')
    ? fileURLToPath(withoutQuery)
    : withoutQuery.slice('file:'.length);

  if (filePath.length > 0 && filePath !== ':memory:') {
    mkdirSync(dirname(filePath), { recursive: true });
  }
}

export async function openDatabase(databaseUrl: string): Promise<DatabaseHandle> {
  ensureParentDirectory(databaseUrl);

  const client = createClient({ url: databaseUrl });
  for (const sql of BOOTSTRAP_STATEMENTS) {
    await client.execute(sql);
  }

  const db = drizzle(client, { schema });

  return {
    client,
    db,
    close(): void {
      client.close();
    },
  };
}
