export const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Botardo — Live Control Panel</title>
  <style>
    :root {
      --bg: #0b0f17;
      --card: #131a26;
      --border: #223047;
      --text: #e6edf7;
      --muted: #8ea0b8;
      --green: #22c55e;
      --red: #ef4444;
      --amber: #f59e0b;
      --blue: #38bdf8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding: 20px;
      line-height: 1.45;
    }
    .wrap { max-width: 1180px; margin: 0 auto; }
    header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 20px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border);
    }
    h1 { margin: 0; font-size: 22px; letter-spacing: 0.3px; }
    .badges { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .badge {
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.5px;
      background: #1d283a;
      border: 1px solid var(--border);
    }
    .badge.ok { color: var(--green); border-color: rgba(34,197,94,0.4); }
    .badge.danger { color: var(--red); border-color: rgba(239,68,68,0.5); }
    .badge.warn { color: var(--amber); border-color: rgba(245,158,11,0.5); }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 14px;
      margin-bottom: 18px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
    }
    .label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.5px; }
    .value { font-size: 24px; font-weight: 700; margin-top: 6px; font-variant-numeric: tabular-nums; }
    .sub { font-size: 12px; color: var(--muted); margin-top: 4px; }
    .two-col {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 14px;
      margin-bottom: 18px;
    }
    h2 { margin: 0 0 12px 0; font-size: 15px; color: var(--blue); text-transform: uppercase; letter-spacing: 0.5px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--border); font-variant-numeric: tabular-nums; }
    th { color: var(--muted); font-weight: 600; font-size: 11px; text-transform: uppercase; }
    .empty { color: var(--muted); font-size: 13px; padding: 10px 0; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .pos { color: var(--green); }
    .neg { color: var(--red); }
    .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 8px; }
    input {
      background: #0c121c;
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 13px;
      min-width: 220px;
    }
    button {
      border: 0;
      border-radius: 8px;
      padding: 8px 14px;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
      color: #fff;
      background: #2563eb;
    }
    button.kill { background: var(--red); }
    button.ok { background: #16a34a; }
    .msg { font-size: 12px; margin-top: 8px; color: var(--amber); min-height: 18px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Botardo — Panel en Vivo</h1>
        <div class="sub" id="last-refresh">Conectando...</div>
      </div>
      <div class="badges">
        <span class="badge" id="mode-badge">MODE: --</span>
        <span class="badge" id="risk-badge">RISK: --</span>
        <span class="badge" id="pending-badge">PENDING: 0</span>
      </div>
    </header>

    <section class="grid" id="kpi-grid">
      <div class="card">
        <div class="label">Precio Live (<span id="sym-name">BTCUSDT</span>)</div>
        <div class="value mono" id="sym-price">--</div>
        <div class="sub" id="sym-outcome">Esperando primer ciclo...</div>
      </div>
      <div class="card">
        <div class="label">Tendencia (EMA 9 / EMA 21)</div>
        <div class="value mono" id="sym-ema">--</div>
        <div class="sub" id="sym-ema-bias">--</div>
      </div>
      <div class="card">
        <div class="label">Momentum &amp; Volatilidad</div>
        <div class="value mono" id="sym-rsi">RSI --</div>
        <div class="sub mono" id="sym-atr">ATR --</div>
      </div>
      <div class="card">
        <div class="label">PnL Realizado Hoy (UTC)</div>
        <div class="value mono" id="daily-pnl">0 USD</div>
        <div class="sub" id="open-pos-count">Posiciones abiertas: 0</div>
      </div>
    </section>

    <section class="card" style="margin-bottom:18px;">
      <h2>Control de Emergencia (requiere API_BEARER_TOKEN)</h2>
      <div class="controls">
        <input id="bearer-input" type="password" placeholder="API_BEARER_TOKEN (solo memoria)" autocomplete="off" />
        <button class="kill" id="btn-kill" type="button">Kill Switch</button>
        <button class="ok" id="btn-reactivate" type="button">Reactivar</button>
        <button id="btn-reconcile" type="button">Reconciliar</button>
      </div>
      <div class="msg" id="control-msg"></div>
    </section>

    <section class="two-col">
      <div class="card">
        <h2>Últimos Ciclos de Mercado</h2>
        <div id="ticks-container" class="empty">Sin ciclos todavía.</div>
      </div>
      <div class="card">
        <h2>Posiciones Abiertas (SQLite)</h2>
        <div id="positions-container" class="empty">Sin posiciones abiertas.</div>
      </div>
    </section>

    <section class="two-col">
      <div class="card">
        <h2>Últimas Órdenes (SQLite)</h2>
        <div id="orders-container" class="empty">Sin órdenes registradas.</div>
      </div>
      <div class="card">
        <h2>Auditoría (SQLite)</h2>
        <div id="audit-container" class="empty">Sin eventos de auditoría.</div>
      </div>
    </section>
  </div>
  <script src="/dashboard.js" defer></script>
</body>
</html>
`;

export const DASHBOARD_JS = `(function () {
  function fmtTime(ms) {
    if (!ms) return '--';
    return new Date(ms).toLocaleTimeString();
  }

  function el(tag, text, className) {
    var node = document.createElement(tag);
    if (text !== undefined) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }

  function renderTable(containerId, headers, rows, emptyText) {
    var container = document.getElementById(containerId);
    if (!container) return;
    container.textContent = '';
    if (!rows || rows.length === 0) {
      container.appendChild(el('div', emptyText, 'empty'));
      return;
    }
    var table = document.createElement('table');
    var thead = document.createElement('thead');
    var trHead = document.createElement('tr');
    headers.forEach(function (h) { trHead.appendChild(el('th', h)); });
    thead.appendChild(trHead);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    rows.forEach(function (cells) {
      var tr = document.createElement('tr');
      cells.forEach(function (cell) { tr.appendChild(el('td', cell, 'mono')); });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  async function refresh() {
    try {
      var res = await fetch('/dashboard/snapshot', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();

      document.getElementById('last-refresh').textContent =
        'Actualizado: ' + fmtTime(data.updatedAtMs) + ' (auto-refresh cada 4s)';

      var modeBadge = document.getElementById('mode-badge');
      modeBadge.textContent = 'MODE: ' + data.mode;
      modeBadge.className = 'badge ' + (data.mode === 'LIVE' ? 'warn' : 'ok');

      var riskBadge = document.getElementById('risk-badge');
      riskBadge.textContent = 'RISK: ' + data.riskState;
      riskBadge.className = 'badge ' + (data.riskState === 'ACTIVE' ? 'ok' : 'danger');

      document.getElementById('pending-badge').textContent = 'PENDING: ' + data.pendingOrdersCount;

      var pnlEl = document.getElementById('daily-pnl');
      pnlEl.textContent = data.dailyPnlUsd + ' USD';
      pnlEl.className = 'value mono ' + (Number(data.dailyPnlUsd) < 0 ? 'neg' : 'pos');

      document.getElementById('open-pos-count').textContent =
        'Posiciones abiertas: ' + data.openPositions.length;

      var primary = data.symbols[0];
      if (primary) {
        document.getElementById('sym-name').textContent = primary.symbol;
        document.getElementById('sym-price').textContent = '$' + primary.latestPrice;
        document.getElementById('sym-outcome').textContent =
          primary.outcome + ' (' + primary.detail + ') · ' + fmtTime(primary.updatedAtMs);

        if (primary.indicators) {
          document.getElementById('sym-ema').textContent =
            primary.indicators.fastEma + ' / ' + primary.indicators.slowEma;
          var bias = Number(primary.indicators.fastEma) > Number(primary.indicators.slowEma)
            ? 'Sesgo alcista (EMA9 > EMA21)'
            : 'Sesgo bajista/lateral (EMA9 <= EMA21)';
          document.getElementById('sym-ema-bias').textContent = bias;
          document.getElementById('sym-rsi').textContent = 'RSI ' + primary.indicators.rsi;
          document.getElementById('sym-atr').textContent = 'ATR ' + primary.indicators.atr;
        }
      }

      renderTable(
        'ticks-container',
        ['Hora', 'Par', 'Precio', 'Resultado'],
        data.recentTicks.slice(0, 8).map(function (t) {
          return [fmtTime(t.timestampMs), t.symbol, '$' + t.latestPrice, t.outcome + ' (' + t.detail + ')'];
        }),
        'Esperando primer ciclo de mercado...'
      );

      renderTable(
        'positions-container',
        ['Par', 'Cantidad', 'Entrada', 'Stop %'],
        data.openPositions.map(function (p) {
          return [p.symbol, p.quantity, '$' + p.entryPrice, p.stopLossPct + '%'];
        }),
        'Sin posiciones abiertas.'
      );

      renderTable(
        'orders-container',
        ['Hora', 'Par', 'Lado', 'Cant.', 'Estado'],
        data.recentOrders.slice(0, 8).map(function (o) {
          return [fmtTime(o.updatedAtMs), o.symbol, o.side, o.quantity, o.status];
        }),
        'Sin órdenes registradas.'
      );

      renderTable(
        'audit-container',
        ['Hora', 'Evento', 'Actor', 'Motivo'],
        data.recentAuditEvents.slice(0, 8).map(function (a) {
          return [fmtTime(a.createdAtMs), a.eventType, a.actor, a.reason];
        }),
        'Sin eventos de auditoría.'
      );
    } catch (err) {
      document.getElementById('last-refresh').textContent = 'Error leyendo estado: ' + err.message;
    }
  }

  async function callControl(path, body) {
    var token = document.getElementById('bearer-input').value.trim();
    var msg = document.getElementById('control-msg');
    if (!token) {
      msg.textContent = 'Ingresá tu API_BEARER_TOKEN primero (o usá Telegram).';
      return;
    }
    try {
      var res = await fetch(path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + token,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      var data = await res.json();
      msg.textContent = 'HTTP ' + res.status + ': ' + JSON.stringify(data);
      await refresh();
    } catch (err) {
      msg.textContent = 'Error: ' + err.message;
    }
  }

  document.getElementById('btn-kill').addEventListener('click', function () {
    callControl('/v1/bot/kill-switch', { actor: 'dashboard', reason: 'Dashboard emergency stop' });
  });
  document.getElementById('btn-reactivate').addEventListener('click', function () {
    callControl('/v1/bot/reactivate', { actor: 'dashboard', confirmation: 'Confirmed from local dashboard' });
  });
  document.getElementById('btn-reconcile').addEventListener('click', function () {
    callControl('/v1/bot/reconcile');
  });

  refresh();
  setInterval(refresh, 4000);
})();
`;
