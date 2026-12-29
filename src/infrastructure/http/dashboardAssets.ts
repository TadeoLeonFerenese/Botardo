export const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Botardo — Panel en Vivo</title>
  <style>
    :root {
      --bg: #0b0f17;
      --card: #131a26;
      --card-highlight: #162235;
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
      grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
      gap: 14px;
      margin-bottom: 18px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
    }
    .card.wallet {
      background: var(--card-highlight);
      border-color: rgba(56,189,248,0.45);
    }
    .label { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.5px; }
    .value { font-size: 26px; font-weight: 800; margin-top: 6px; font-variant-numeric: tabular-nums; }
    .sub { font-size: 13px; color: var(--muted); margin-top: 6px; }
    .sub strong { color: var(--text); }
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
        <span class="badge" id="mode-badge">MODO: --</span>
        <span class="badge" id="profile-badge">PERFIL: --</span>
        <span class="badge" id="risk-badge">ESTADO: --</span>
        <span class="badge" id="pending-badge">PENDIENTES: 0</span>
      </div>
    </header>

    <section class="grid" id="kpi-grid">
      <div class="card wallet">
        <div class="label">Tu Guita Actual (Capital Total)</div>
        <div class="value mono" id="total-equity">--</div>
        <div class="sub" id="wallet-breakdown">Libre: -- · En crypto: --</div>
        <div class="sub" id="wallet-pnl">Ganancia/Pérdida total: --</div>
      </div>
      <div class="card">
        <div class="label">Precio Live (<span id="sym-name">BTCUSDT</span>)</div>
        <div class="value mono" id="sym-price">--</div>
        <div class="sub" id="sym-outcome">Esperando primer ciclo...</div>
      </div>
      <div class="card">
        <div class="label">Qué está mirando el bot</div>
        <div class="value mono" id="sym-rsi" style="font-size:22px;">RSI --</div>
        <div class="sub mono" id="sym-ema">EMA 9: -- · EMA 21: --</div>
        <div class="sub" id="sym-ema-bias">--</div>
      </div>
      <div class="card">
        <div class="label">Ganancia Abierta / Hoy (UTC)</div>
        <div class="value mono" id="unrealized-pnl">$0.00 USD</div>
        <div class="sub" id="daily-pnl-sub">Cerrado hoy: $0.00 USD · Posiciones: 0</div>
        <div class="sub mono" id="sym-atr">Volatilidad (ATR): --</div>
      </div>
    </section>

    <section class="card" style="margin-bottom:18px;">
      <h2>Mercado en Vivo (Todos los Pares Monitoreados)</h2>
      <div id="markets-container" class="empty">Esperando lecturas de mercado...</div>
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

  function fmtUsd(val) {
    var num = Number(val);
    if (!Number.isFinite(num)) return '--';
    return '$' + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtSignedUsd(val) {
    var num = Number(val);
    if (!Number.isFinite(num)) return '--';
    var sign = num > 0 ? '+' : num < 0 ? '-' : '';
    return sign + '$' + Math.abs(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtNum(val, decimals) {
    var num = Number(val);
    if (!Number.isFinite(num)) return '--';
    return num.toFixed(decimals === undefined ? 2 : decimals);
  }

  function describeOutcome(outcome, detail) {
    if (outcome === 'HOLD' && detail === 'NO_SIGNAL') return 'Esperando oportunidad de compra';
    if (outcome === 'HOLD' && detail === 'ALREADY_IN_POSITION') return 'En posición (monitoreando Stop-Loss)';
    if (outcome === 'SKIPPED_OUTLIER') return 'Pico raro ignorado (protección anti-crash)';
    if (outcome === 'SIGNAL_EXECUTED') return 'Orden ejecutada (' + detail + ')';
    if (outcome === 'STOP_LOSS_EXECUTED') return 'Stop-Loss ejecutado';
    return outcome + ' (' + detail + ')';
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
        'Actualizado: ' + fmtTime(data.updatedAtMs) + ' (se actualiza solo cada 4s)';

      var modeBadge = document.getElementById('mode-badge');
      modeBadge.textContent = data.mode === 'LIVE' ? 'MODO: REAL (LIVE)' : 'MODO: PRUEBA (TESTNET)';
      modeBadge.className = 'badge ' + (data.mode === 'LIVE' ? 'warn' : 'ok');

      var profileBadge = document.getElementById('profile-badge');
      var profile = data.strategyProfile || 'BALANCED';
      profileBadge.textContent = 'PERFIL: ' + profile;
      profileBadge.className = 'badge ' + (profile === 'AGGRESSIVE' ? 'warn' : 'ok');

      var riskBadge = document.getElementById('risk-badge');
      riskBadge.textContent = data.riskState === 'ACTIVE' ? 'ESTADO: ACTIVO' : 'ESTADO: DETENIDO';
      riskBadge.className = 'badge ' + (data.riskState === 'ACTIVE' ? 'ok' : 'danger');

      document.getElementById('pending-badge').textContent = 'PENDIENTES: ' + data.pendingOrdersCount;

      var equityEl = document.getElementById('total-equity');
      equityEl.textContent = fmtUsd(data.totalEquityUsd) + ' USD';
      var totalDiff = Number(data.totalEquityUsd) - Number(data.initialCapitalUsd);
      var totalPct = Number(data.initialCapitalUsd) > 0
        ? (totalDiff / Number(data.initialCapitalUsd)) * 100
        : 0;
      equityEl.className = 'value mono ' + (totalDiff < 0 ? 'neg' : totalDiff > 0 ? 'pos' : '');

      document.getElementById('wallet-breakdown').textContent =
        'Libre: ' + fmtUsd(data.availableUsd) + ' · Invertido en crypto: ' + fmtUsd(data.inPositionsUsd);

      var pnlLine = document.getElementById('wallet-pnl');
      pnlLine.textContent =
        'Ganancia/Pérdida acumulada: ' + fmtSignedUsd(totalDiff) + ' (' + (totalPct >= 0 ? '+' : '') + totalPct.toFixed(2) + '%) · Base: ' + fmtUsd(data.initialCapitalUsd);

      var unrealizedNum = Number(data.unrealizedPnlUsd || 0);
      var unrealizedEl = document.getElementById('unrealized-pnl');
      unrealizedEl.textContent = fmtSignedUsd(unrealizedNum) + ' USD';
      unrealizedEl.className = 'value mono ' + (unrealizedNum < 0 ? 'neg' : unrealizedNum > 0 ? 'pos' : '');

      document.getElementById('daily-pnl-sub').textContent =
        'Cerrado hoy: ' + fmtSignedUsd(data.dailyPnlUsd) + ' USD · Posiciones abiertas: ' + data.openPositions.length;

      var primary = data.symbols[0];
      if (primary) {
        document.getElementById('sym-name').textContent = primary.symbol;
        document.getElementById('sym-price').textContent = fmtUsd(primary.latestPrice);
        document.getElementById('sym-outcome').textContent =
          describeOutcome(primary.outcome, primary.detail) + ' · ' + fmtTime(primary.updatedAtMs);

        if (primary.indicators) {
          var fast = Number(primary.indicators.fastEma);
          var slow = Number(primary.indicators.slowEma);
          document.getElementById('sym-ema').textContent =
            'EMA rápida: ' + fmtUsd(fast) + ' · EMA lenta: ' + fmtUsd(slow);
          var bias = fast > slow
            ? 'Tendencia alcista — buscando entrada por momentum'
            : 'Tendencia bajista/lateral — esperando cruce alcista';
          document.getElementById('sym-ema-bias').textContent = bias;
          document.getElementById('sym-rsi').textContent = 'RSI ' + fmtNum(primary.indicators.rsi, 2);
          document.getElementById('sym-atr').textContent = 'Volatilidad (ATR): ' + fmtUsd(primary.indicators.atr);
        }
      }

      renderTable(
        'markets-container',
        ['Par', 'Precio Live', 'EMA Rápida / Lenta', 'RSI', 'ATR', 'Estado'],
        (data.symbols || []).map(function (s) {
          var emaText = s.indicators
            ? fmtUsd(s.indicators.fastEma) + ' / ' + fmtUsd(s.indicators.slowEma)
            : '--';
          var rsiText = s.indicators ? fmtNum(s.indicators.rsi, 2) : '--';
          var atrText = s.indicators ? fmtUsd(s.indicators.atr) : '--';
          return [s.symbol, fmtUsd(s.latestPrice), emaText, rsiText, atrText, describeOutcome(s.outcome, s.detail)];
        }),
        'Esperando lecturas de mercado...'
      );

      renderTable(
        'ticks-container',
        ['Hora', 'Par', 'Precio', 'Qué hizo'],
        data.recentTicks.slice(0, 8).map(function (t) {
          return [fmtTime(t.timestampMs), t.symbol, fmtUsd(t.latestPrice), describeOutcome(t.outcome, t.detail)];
        }),
        'Esperando primer ciclo de mercado...'
      );

      renderTable(
        'positions-container',
        ['Par', 'Cantidad', 'Entrada', 'Stop-Loss'],
        data.openPositions.map(function (p) {
          return [p.symbol, p.quantity, fmtUsd(p.entryPrice), fmtNum(p.stopLossPct, 2) + '%'];
        }),
        'Sin posiciones abiertas.'
      );

      renderTable(
        'orders-container',
        ['Hora', 'Par', 'Tipo', 'Cantidad', 'Estado'],
        data.recentOrders.slice(0, 8).map(function (o) {
          return [fmtTime(o.updatedAtMs), o.symbol, o.side === 'BUY' ? 'COMPRA' : 'VENTA', o.quantity, o.status];
        }),
        'Sin órdenes registradas.'
      );

      renderTable(
        'audit-container',
        ['Hora', 'Evento', 'Quién', 'Motivo'],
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
    callControl('/v1/bot/kill-switch', { actor: 'dashboard', reason: 'Frenado desde el panel local' });
  });
  document.getElementById('btn-reactivate').addEventListener('click', function () {
    callControl('/v1/bot/reactivate', { actor: 'dashboard', confirmation: 'Confirmado desde panel local' });
  });
  document.getElementById('btn-reconcile').addEventListener('click', function () {
    callControl('/v1/bot/reconcile');
  });

  refresh();
  setInterval(refresh, 4000);
})();
`;
