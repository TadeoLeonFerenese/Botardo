import { reactivateBot, triggerKillSwitch } from '../../application/botControlUseCases.ts';
import { reconcilePendingOrders } from '../../application/reconcilePendingOrders.ts';
import type { ExchangeMode } from '../../domain/exchangeMode.ts';
import type { AlertNotifierPort } from '../../domain/ports/alertNotifierPort.ts';
import type { BotRepositoryPort } from '../../domain/ports/botRepositoryPort.ts';
import type { ExchangePort } from '../../domain/ports/exchangePort.ts';
import type { PositionLedgerPort } from '../../domain/ports/positionLedgerPort.ts';
import { formatDecimal } from '../../domain/risk/decimal.ts';

export interface TelegramCommandRouterDeps {
  readonly mode: ExchangeMode;
  readonly allowedChatId: string;
  readonly repository: BotRepositoryPort;
  readonly ledger: PositionLedgerPort;
  readonly exchange: ExchangePort;
  readonly alerts: AlertNotifierPort;
  readonly nowMs?: () => number;
}

export interface IncomingTelegramMessage {
  readonly chatId: string;
  readonly text: string;
}

export type TelegramCommandResult =
  { readonly authorized: false } | { readonly authorized: true; readonly replyText: string };

const HELP_TEXT = [
  'Botardo commands:',
  '/status — mode, risk state, open positions, daily PnL',
  '/killswitch [reason] — immediate emergency halt',
  '/reactivate <confirmation> — restore ACTIVE state',
  '/reconcile — reconcile pending exchange orders',
  '/help — show this list',
].join('\n');

function parseCommand(rawText: string): { readonly command: string; readonly args: string } {
  const trimmed = rawText.trim();
  const spaceIndex = trimmed.search(/\s/);
  const head = spaceIndex === -1 ? trimmed : trimmed.slice(0, spaceIndex);
  const args = spaceIndex === -1 ? '' : trimmed.slice(spaceIndex + 1).trim();
  const withoutMention = head.split('@')[0] ?? head;
  return { command: withoutMention.toLowerCase(), args };
}

export async function handleTelegramCommand(
  deps: TelegramCommandRouterDeps,
  incoming: IncomingTelegramMessage,
): Promise<TelegramCommandResult> {
  // Fail-closed allowlist: silently ignore unauthorized chats without replying.
  if (incoming.chatId.trim() !== deps.allowedChatId.trim()) {
    return { authorized: false };
  }

  const now = (deps.nowMs ?? Date.now)();
  const { command, args } = parseCommand(incoming.text);

  if (command === '/status') {
    const utcDay = new Date(now).toISOString().slice(0, 10);
    const [riskState, pendingOrders, openPositions, dailyPnlUsd] = await Promise.all([
      deps.repository.getBotRiskState(),
      deps.repository.listOrdersPendingReconciliation(),
      deps.ledger.listOpenPositions(),
      deps.ledger.getDailyRealizedPnlUsd(utcDay),
    ]);

    const positionsSummary =
      openPositions.length === 0
        ? 'none'
        : openPositions
            .map(
              (pos) =>
                `${pos.symbol}:${formatDecimal(pos.quantity)}@${formatDecimal(pos.entryPrice)}`,
            )
            .join(', ');

    return {
      authorized: true,
      replyText: [
        `Mode: ${deps.mode}`,
        `Risk State: ${riskState}`,
        `Pending Orders: ${String(pendingOrders.length)}`,
        `Open Positions: ${positionsSummary}`,
        `Daily Realized PnL (${utcDay}): ${formatDecimal(dailyPnlUsd)} USD`,
      ].join('\n'),
    };
  }

  if (command === '/killswitch') {
    const reason = args.length > 0 ? args : 'Telegram kill switch';
    const result = await triggerKillSwitch(
      { repository: deps.repository, alerts: deps.alerts },
      { actor: 'telegram', reason, nowMs: now },
    );
    return {
      authorized: true,
      replyText: `Kill switch activated. State: ${result.state}`,
    };
  }

  if (command === '/reactivate') {
    const result = await reactivateBot(
      { repository: deps.repository, alerts: deps.alerts },
      { actor: 'telegram', confirmation: args, nowMs: now },
    );

    if (!result.ok) {
      return {
        authorized: true,
        replyText: `Reactivation rejected (${result.reason}). State remains ${result.state}. Usage: /reactivate <confirmation>`,
      };
    }

    return {
      authorized: true,
      replyText: `Bot reactivated. State: ${result.state}`,
    };
  }

  if (command === '/reconcile') {
    const report = await reconcilePendingOrders(
      { exchange: deps.exchange, repository: deps.repository, alerts: deps.alerts },
      now,
    );
    return {
      authorized: true,
      replyText: `Reconciliation complete: checked=${String(report.checked)}, updated=${String(report.updated)}, unresolved=${String(report.unresolved.length)}, errors=${String(report.errors.length)}`,
    };
  }

  return {
    authorized: true,
    replyText: HELP_TEXT,
  };
}
