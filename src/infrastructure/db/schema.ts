import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const orders = sqliteTable(
  'orders',
  {
    clientOrderId: text('client_order_id').primaryKey(),
    mode: text('mode').notNull(),
    symbol: text('symbol').notNull(),
    side: text('side').notNull(),
    orderType: text('order_type').notNull(),
    quantity: text('quantity').notNull(),
    filledQuantity: text('filled_quantity').notNull(),
    limitPrice: text('limit_price'),
    exchangeOrderId: text('exchange_order_id'),
    status: text('status').notNull(),
    createdAtMs: integer('created_at_ms').notNull(),
    updatedAtMs: integer('updated_at_ms').notNull(),
  },
  (table) => [index('idx_orders_status').on(table.status)],
);

export const botState = sqliteTable('bot_state', {
  id: integer('id').primaryKey(),
  riskState: text('risk_state').notNull(),
  updatedAtMs: integer('updated_at_ms').notNull(),
});

export const auditEvents = sqliteTable('audit_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  eventType: text('event_type').notNull(),
  actor: text('actor').notNull(),
  reason: text('reason').notNull(),
  metadataJson: text('metadata_json'),
  createdAtMs: integer('created_at_ms').notNull(),
});

export const openPositions = sqliteTable('open_positions', {
  symbol: text('symbol').primaryKey(),
  quantity: text('quantity').notNull(),
  entryPrice: text('entry_price').notNull(),
  stopLossPct: text('stop_loss_pct').notNull(),
  openedAtMs: integer('opened_at_ms').notNull(),
  updatedAtMs: integer('updated_at_ms').notNull(),
});

export const dailyPnl = sqliteTable('daily_pnl', {
  utcDay: text('utc_day').primaryKey(),
  realizedPnlUsd: text('realized_pnl_usd').notNull(),
  updatedAtMs: integer('updated_at_ms').notNull(),
});

export type OrderRow = typeof orders.$inferSelect;
export type NewOrderRow = typeof orders.$inferInsert;
export type BotStateRow = typeof botState.$inferSelect;
export type AuditEventRow = typeof auditEvents.$inferSelect;
export type OpenPositionRow = typeof openPositions.$inferSelect;
export type DailyPnlRow = typeof dailyPnl.$inferSelect;
