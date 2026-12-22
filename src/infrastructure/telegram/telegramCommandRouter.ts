import { reactivateBot, triggerKillSwitch } from '../../application/botControlUseCases.ts';
import { reconcilePendingOrders } from '../../application/reconcilePendingOrders.ts';
import type { ExchangeMode } from '../../domain/exchangeMode.ts';
import type { AlertNotifierPort } from '../../domain/ports/alertNotifierPort.ts';
import type { BotRepositoryPort } from '../../domain/ports/botRepositoryPort.ts';
import type { ExchangePort } from '../../domain/ports/exchangePort.ts';
import type { PositionLedgerPort } from '../../domain/ports/positionLedgerPort.ts';
import type { BotRiskState } from '../../domain/risk/circuitBreaker.ts';
import { formatDecimal, ZERO_DECIMAL } from '../../domain/risk/decimal.ts';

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
  '🤖 Comandos de Botardo:',
  '/status — ver estado, posiciones abiertas y ganancia/pérdida de hoy',
  '/killswitch [motivo] — frenar el bot de emergencia',
  '/reactivate <confirmación> — volver a activar el bot',
  '/reconcile — sincronizar órdenes pendientes con Binance',
  '/help — ver esta ayuda',
].join('\n');

function formatRiskState(state: BotRiskState): string {
  if (state === 'ACTIVE') {
    return '🟢 ACTIVO';
  }
  if (state === 'HALTED_KILL_SWITCH') {
    return '🔴 DETENIDO (Kill Switch)';
  }
  return '🔴 DETENIDO (Límite de pérdida diaria)';
}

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
        ? 'ninguna'
        : openPositions
            .map(
              (pos) =>
                `${pos.symbol} (${formatDecimal(pos.quantity)} @ $${formatDecimal(pos.entryPrice)}, SL ${formatDecimal(pos.stopLossPct)}%)`,
            )
            .join(', ');

    const pnlSign = dailyPnlUsd >= ZERO_DECIMAL ? '+' : '';

    return {
      authorized: true,
      replyText: [
        `📊 Estado de Botardo (${deps.mode})`,
        `• Estado: ${formatRiskState(riskState)}`,
        `• Órdenes pendientes: ${String(pendingOrders.length)}`,
        `• Posiciones abiertas: ${positionsSummary}`,
        `• Ganancia/Pérdida hoy (${utcDay}): ${pnlSign}${formatDecimal(dailyPnlUsd)} USD`,
      ].join('\n'),
    };
  }

  if (command === '/killswitch') {
    const reason = args.length > 0 ? args : 'Detenido manualmente desde Telegram';
    const result = await triggerKillSwitch(
      { repository: deps.repository, alerts: deps.alerts },
      { actor: 'telegram', reason, nowMs: now },
    );
    return {
      authorized: true,
      replyText: `🛑 Kill switch activado.\nEstado actual: ${formatRiskState(result.state)}`,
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
        replyText: `⚠️ No se reactivó (${result.reason}). Sigue en ${formatRiskState(result.state)}.\nUsá: /reactivate <motivo de confirmación>`,
      };
    }

    return {
      authorized: true,
      replyText: `✅ Bot reactivado correctamente.\nEstado actual: ${formatRiskState(result.state)}`,
    };
  }

  if (command === '/reconcile') {
    const report = await reconcilePendingOrders(
      { exchange: deps.exchange, repository: deps.repository, alerts: deps.alerts },
      now,
    );
    return {
      authorized: true,
      replyText: `🔄 Reconciliación lista: revisadas=${String(report.checked)}, actualizadas=${String(report.updated)}, sin resolver=${String(report.unresolved.length)}, errores=${String(report.errors.length)}`,
    };
  }

  return {
    authorized: true,
    replyText: HELP_TEXT,
  };
}
