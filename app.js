/* Caudal PWA App - By Pedro Felipe ≈ 10_QR_15 */
(() => {
  'use strict';

  const BRAND_SIGNATURE = 'By Pedro Felipe ≈ 10_QR_15';
  const SCHEMA_VERSION = 1;
  const DB_NAME = 'caudal_db_v1';
  const STORE_NAME = 'state_store';
  const LS_KEY = 'caudal_state_v1';
  const AUTH_KEY = 'caudal_auth_v1';

  const SUPABASE_CONFIG = {
    url: window.__CAUDAL_SUPABASE_URL__ || '',
    anonKey: window.__CAUDAL_SUPABASE_ANON_KEY__ || ''
  };

  const DEFAULT_RATES = {
    BCV_USD: 52.0,
    BCV_EUR: 56.5,
    P2P: 64.0,
    CASH: 62.0,
    MANUAL: 52.0
  };

  const CATEGORIES = [
    'Alimentación', 'Vivienda', 'Transporte', 'Salud', 'Educación',
    'Servicios', 'Ocio', 'Ingresos', 'Deudas', 'Ahorro'
  ];

  function uid() {
    return (crypto && crypto.randomUUID) ? crypto.randomUUID() : 'id_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function createCleanState() {
    const t = nowIso();
    return {
      schemaVersion: SCHEMA_VERSION,
      exportedAt: t,
      updatedAt: t,
      theme: 'dark',
      kpiOrder: ['USD', 'BS'],
      selectedYear: new Date().getFullYear(),
      selectedMonth: new Date().toISOString().slice(0, 7),
      rates: { ...DEFAULT_RATES },
      accounts: [
        { id: 'acc_usd_cash', name: 'Efectivo USD', currency: 'USD', source: 'CASH', balance: 250, updatedAt: t },
        { id: 'acc_bs_bcv', name: 'Banco BCV', currency: 'BS', source: 'BCV_USD', balance: 6500, updatedAt: t },
        { id: 'acc_p2p', name: 'Billetera P2P', currency: 'USD', source: 'P2P', balance: 180, updatedAt: t }
      ],
      transactions: [
        {
          id: 'tx_1', type: 'income', category: 'Ingresos', accountId: 'acc_usd_cash',
          amount: 500, currency: 'USD', rateSource: 'CASH', rateUsed: 62, usdBase: 500,
          date: new Date().toISOString().slice(0, 10), note: 'Salario base', isDebt: false, debtPaid: false, updatedAt: t
        },
        {
          id: 'tx_2', type: 'expense', category: 'Alimentación', accountId: 'acc_bs_bcv',
          amount: 2600, currency: 'BS', rateSource: 'BCV_USD', rateUsed: 52, usdBase: 50,
          date: new Date().toISOString().slice(0, 10), note: 'Mercado semanal', isDebt: false, debtPaid: false, updatedAt: t
        },
        {
          id: 'tx_3', type: 'expense', category: 'Deudas', accountId: 'acc_p2p',
          amount: 120, currency: 'USD', rateSource: 'P2P', rateUsed: 64, usdBase: 120,
          date: new Date().toISOString().slice(0, 10), note: 'Cuota proyectada tarjeta', isDebt: true, debtPaid: false, updatedAt: t
        }
      ],
      budgets: {
        Alimentación: 180, Vivienda: 300, Transporte: 80, Salud: 60,
        Educación: 70, Servicios: 90, Ocio: 60, Deudas: 150
      },
          investments: [],
      goals: [
        { id: 'goal_1', name: 'Fondo de emergencia', targetUsd: 1500, savedUsd: 520, updatedAt: t }
      ],
      syncQueue: []
    };
  }

  // IndexedDB + localStorage fallback
  function openIDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('No IDB'));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function persistState(state) {
    state.updatedAt = nowIso();
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (_) {}
    try {
      const db = await openIDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(state, 'current');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {}
  }

  async function loadPersistedState() {
    try {
      const db = await openIDB();
      const idbVal = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get('current');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (idbVal && idbVal.schemaVersion) return idbVal;
    } catch (_) {}
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.schemaVersion) return parsed;
      }
    } catch (_) {}
    return createCleanState();
  }

  function computeUsdBase(amount, currency, rateUsed) {
    const amt = Number(amount) || 0;
    const rate = Number(rateUsed) || 1;
    return currency === 'BS' ? (rate > 0 ? amt / rate : 0) : amt;
  }

  function formatMoney(val, currency = 'USD') {
    const n = Number(val) || 0;
    if (currency === 'BS') {
      return 'Bs ' + n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function deterministicMerge(localState, remoteState) {
    const merged = { ...localState, rates: { ...localState.rates, ...(remoteState.rates || {}) } };
    const mergeArray = (a = [], b = []) => {
      const map = new Map();
      for (const item of a) map.set(item.id, item);
      for (const item of b) {
        const prev = map.get(item.id);
        if (!prev || new Date(item.updatedAt || 0) >= new Date(prev.updatedAt || 0)) {
          map.set(item.id, item);
        }
      }
      return Array.from(map.values());
    };
    merged.accounts = mergeArray(localState.accounts, remoteState.accounts);
    merged.transactions = mergeArray(localState.transactions, remoteState.transactions);
    merged.investments = mergeArray(localState.investments, remoteState.investments);
    merged.goals = mergeArray(localState.goals, remoteState.goals);
    merged.budgets = { ...(localState.budgets || {}), ...(remoteState.budgets || {}) };
    return merged;
  }

  let state = createCleanState();
  let authSession = (() => {
    try { return JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); } catch (_) { return null; }
  })();
  let activeTab = 'home';
  let pendingSwRegistration = null;

  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme === 'light' ? 'light' : 'dark');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', state.theme === 'light' ? '#f4f7fb' : '#0b1120');
  }

  function getTotals() {
    const rateUsd = Number(state.rates.BCV_USD) || 1;
    let totalUsd = 0;
      for (const acc of state.accounts) {
    const bal = Number(acc.balance) || 0;
    const rate = Number(state.rates?.[acc.rateSource]) || rateUsd;
    totalUsd += computeUsdBase(bal, acc.currency, rate);
      }
    const totalBs = totalUsd * rateUsd;

    const projectedDebtsUsd = state.transactions
      .filter((t) => t.type === 'expense' && t.isDebt && !t.debtPaid)
      .reduce((s, t) => s + (Number(t.usdBase) || 0), 0);

    const paidDebtsUsd = state.transactions
      .filter((t) => t.type === 'expense' && t.isDebt && t.debtPaid)
      .reduce((s, t) => s + (Number(t.usdBase) || 0), 0);

    return { totalUsd, totalBs, projectedDebtsUsd, paidDebtsUsd };
  }

  function render() {
    applyTheme();
    updateNetworkPill();
    const container = document.getElementById('view-container');
    if (!container) return;

    document.querySelectorAll('.nav-btn[data-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === activeTab);
    });

    if (activeTab === 'home') renderHome(container);
    else if (activeTab === 'accounts') renderAccounts(container);
    else if (activeTab === 'balance') renderBalance(container);
    else if (activeTab === 'goals') renderGoals(container);
    else if (activeTab === 'settings') renderSettings(container);
  }

  function renderHome(container) {
    const { totalUsd, totalBs, projectedDebtsUsd, paidDebtsUsd } = getTotals();
    const order = state.kpiOrder || ['USD', 'BS'];
    const kpiCards = order.map((cur) => cur === 'USD'
      ? `<div class="kpi-box"><div class="kpi-label">Patrimonio Total (USD)</div><div class="kpi-value">${formatMoney(totalUsd, 'USD')}</div><div class="kpi-sub">Tasa BCV: ${state.rates.BCV_USD} Bs/$</div></div>`
      : `<div class="kpi-box"><div class="kpi-label">Patrimonio Total (Bs)</div><div class="kpi-value">${formatMoney(totalBs, 'BS')}</div><div class="kpi-sub">Equivalente multimoneda</div></div>`
    ).join('');

  const rateUsd = Number(state.rates.BCV_USD) || 1;
  const detectVariant = (a) => {
    const raw = `${a.id || ''} ${a.name || ''} ${a.source || ''}`.toLowerCase();
    if (raw.includes('binance')) return 'binance';
    if (raw.includes('zinli')) return 'zinli';
    if (raw.includes('bdv') || raw.includes('venezuela')) return 'bdv';
    return 'efectivo';
  };
  const creditCardsHtml = [
    `
      <article class="credit-card credit-card--total">
        <span>PATRIMONIO TOTAL</span>
        <strong>${formatMoney(totalUsd, 'USD')}</strong>
        <small>${formatMoney(totalBs, 'BS')}</small>
      </article>
    `,
    ...state.accounts.map((a) => {
      const rate = Number(state.rates?.[a.rateSource]) || rateUsd;
      const usdVal = computeUsdBase(a.balance, a.currency, rate);
      return `
        <article class="credit-card credit-card--${detectVariant(a)}">
          <span>${escapeHtml(a.name)} · ${escapeHtml(a.currency)}</span>
          <strong>${formatMoney(usdVal, 'USD')}</strong>
          <small>${formatMoney(a.balance, a.currency)}</small>
        </article>
      `;
    })
  ].join('');    

    container.innerHTML = `
      <div class="kpi-grid">${kpiCards}</div>
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Billeteras y Cuentas</h2>
          <button class="btn btn-sm btn-primary btn-registrar" data-open-tx>+ Operación</button> 
        </div>
                <div class="cards-grid">${creditCardsHtml}</div>
      </div>
      <div class="kpi-grid">
        <div class="card">
          <div class="muted">Deudas Proyectadas (Pendientes)</div>
          <div class="kpi-value" style="font-size:1.3rem;color:#fbbf24">${formatMoney(projectedDebtsUsd, 'USD')}</div>
        </div>
        <div class="card">
          <div class="muted">Deudas Pagadas (Histórico)</div>
          <div class="kpi-value" style="font-size:1.3rem;color:#34d399">${formatMoney(paidDebtsUsd, 'USD')}</div>
        </div>
      </div>
    `;
  }

  function renderAccounts(container) {
    const rows = state.accounts.map((a) => `
      <tr>
        <td><strong>${escapeHtml(a.name)}</strong></td>
        <td>${a.currency}</td>
        <td>${a.source}</td>
        <td>${formatMoney(a.balance, a.currency)}</td>
        <td><button class="btn btn-sm btn-danger" data-del-acc="${a.id}">Eliminar</button></td>
      </tr>
    `).join('');

    container.innerHTML = `
      <div class="card">
        <div class="card-header"><h2 class="card-title">Nueva Cuenta / Billetera</h2></div>
        <form id="acc-form" class="form-grid">
          <div class="field"><label>Nombre</label><input name="name" required placeholder="Ej. Zinli / Cuenta Nómina"></div>
          <div class="field"><label>Moneda</label><select name="currency"><option value="USD">USD</option><option value="BS">BS</option></select></div>
          <div class="field"><label>Fuente de tasa</label><select name="source"><option value="BCV_USD">BCV_USD</option><option value="BCV_EUR">BCV_EUR</option><option value="P2P">P2P</option><option value="CASH">CASH</option><option value="MANUAL">MANUAL</option></select></div>
          <div class="field"><label>Saldo inicial</label><input type="number" step="0.01" name="balance" value="0" required></div>
          <div class="field" style="justify-content:flex-end"><button class="btn btn-primary" type="submit">Agregar</button></div>
        </form>
      </div>
      <div class="card">
        <div class="card-header"><h2 class="card-title">Cuentas Activas</h2></div>
        <div class="table-wrap"><table><thead><tr><th>Cuenta</th><th>Moneda</th><th>Tasa</th><th>Saldo</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      </div>
    `;

    document.getElementById('acc-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const t = nowIso();
      state.accounts.push({
        id: 'acc_' + uid(),
        name: String(fd.get('name')).trim(),
        currency: fd.get('currency'),
        source: fd.get('source'),
        balance: Number(fd.get('balance')) || 0,
        updatedAt: t
      });
      enqueueSync('accounts', state.accounts[state.accounts.length - 1]);
      await persistState(state);
      toast('Cuenta agregada');
      render();
    });

    container.querySelectorAll('[data-del-acc]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delAcc;
        state.accounts = state.accounts.filter((a) => a.id !== id);
        await persistState(state);
        toast('Cuenta eliminada');
        render();
      });
    });
  }
function drawBalanceProgressChart(months) {
  const canvas = document.getElementById('balance-progress-chart');
  if (!canvas || !Array.isArray(months) || !months.length) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const maxVal = Math.max(...months.map((m) => Math.max(Math.abs(m.inc || 0), Math.abs(m.exp || 0))), 1);
  const baseY = canvas.height - 32;
  const stepX = (canvas.width - 40) / months.length;
  const barW = Math.max(6, stepX * 0.32);

  months.forEach((m, i) => {
    const x = 20 + i * stepX;
    const incH = ((m.inc || 0) / maxVal) * (canvas.height - 64);
    const expH = ((m.exp || 0) / maxVal) * (canvas.height - 64);

    ctx.fillStyle = '#10b981';
    ctx.fillRect(x, baseY - incH, barW, incH);

    ctx.fillStyle = '#ef4444';
    ctx.fillRect(x + barW + 2, baseY - expH, barW, expH);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px sans-serif';
    ctx.fillText(String(m.label || '').slice(0, 2), x, canvas.height - 12);
  });
}
  function renderBalance(container) {
    const year = Number(state.selectedYear) || new Date().getFullYear();
    const monthPrefix = `${year}-`;
    const yearTxs = state.transactions.filter((t) => (t.date || '').startsWith(monthPrefix));

    const months = Array.from({ length: 12 }, (_, i) => {
      const m = String(i + 1).padStart(2, '0');
      const key = `${year}-${m}`;
      const list = state.transactions.filter((t) => (t.date || '').startsWith(key));
      const inc = list.filter((x) => x.type === 'income').reduce((s, x) => s + (Number(x.usdBase) || 0), 0);
      const exp = list.filter((x) => x.type === 'expense' && !(x.isDebt && !x.debtPaid)).reduce((s, x) => s + (Number(x.usdBase) || 0), 0);
      return { key, label: `${m}/${year}`, inc, exp, net: inc - exp };
    });

    const annualInc = months.reduce((s, m) => s + m.inc, 0);
    const annualExp = months.reduce((s, m) => s + m.exp, 0);
    const annualNet = annualInc - annualExp;

    const budgetRows = Object.entries(state.budgets || {}).map(([cat, limit]) => {
      const spent = yearTxs
        .filter((t) => t.type === 'expense' && t.category === cat)
        .reduce((s, t) => s + (Number(t.usdBase) || 0), 0);
      const pct = limit > 0 ? Math.min(100, (spent / limit) * 100) : 0;
      return `
        <div style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;font-size:0.84rem">
            <span><strong>${escapeHtml(cat)}</strong> (${formatMoney(spent)} / ${formatMoney(limit)})</span>
            <input type="number" step="1" min="0" value="${limit}" data-budget-cat="${escapeHtml(cat)}" style="width:90px;padding:4px 8px;border-radius:8px;border:1px solid var(--border);background:var(--bg-elev);color:var(--text)">
          </div>
          <div class="progress"><div style="width:${pct}%"></div></div>
        </div>
      `;
    }).join('');

    const txRows = [...state.transactions].sort((a, b) => (b.date || '').localeCompare(a.date || '')).map((t) => {
      const badge = t.isDebt && !t.debtPaid ? 'badge-debt' : (t.type === 'income' ? 'badge-income' : 'badge-expense');
      const label = t.isDebt && !t.debtPaid ? 'Deuda proj.' : (t.type === 'income' ? 'Ingreso' : 'Egreso');
      return `
        <tr>
          <td>${escapeHtml(t.date || '')}</td>
          <td><span class="badge ${badge}">${label}</span></td>
          <td>${escapeHtml(t.category)}</td>
          <td>${formatMoney(t.amount, t.currency)}</td>
          <td>${t.rateSource} (${t.rateUsed})</td>
          <td><strong>${formatMoney(t.usdBase, 'USD')}</strong></td>
          <td>${escapeHtml(t.note || '')}</td>
          <td>
            <button class="btn btn-sm" data-edit-tx="${t.id}">Editar</button>
            <button class="btn btn-sm btn-danger" data-del-tx="${t.id}">Borrar</button>
          </td>
        </tr>
      `;
    }).join('');

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Balance Mensual y Anual</h2>
          <div style="display:flex;gap:8px;align-items:center">
            <select id="year-select" style="padding:6px 10px;border-radius:10px;border:1px solid var(--border);background:var(--bg-elev);color:var(--text)">
              ${[year - 1, year, year + 1].map((y) => `<option value="${y}" ${y === year ? 'selected' : ''}>${y}</option>`).join('')}
            </select>
            <button class="btn btn-sm btn-emerald" id="export-csv-btn">Exportar CSV</button>
            <button class="btn btn-sm btn-primary" data-open-tx>+ Nueva</button>
          </div>
        </div>
        <div class="kpi-grid">
          <div class="kpi-box"><div class="kpi-label">Ingresos Anuales</div><div class="kpi-value">${formatMoney(annualInc)}</div></div>
          <div class="kpi-box"><div class="kpi-label">Egresos Anuales</div><div class="kpi-value">${formatMoney(annualExp)}</div></div>
          <div class="kpi-box"><div class="kpi-label">Neto Anual</div><div class="kpi-value">${formatMoney(annualNet)}</div></div>
        </div>
      </div>
    <div class="card balance-chart-card">
      <h3 class="card-title" style="margin-bottom:10px;">Progreso Mensual (USD)</h3>
      <canvas id="balance-progress-chart" width="600" height="220" style="width:100%;display:block;"></canvas>
    </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:10px">Resumen Mes a Mes (${year})</h3>
        <div class="table-wrap">
          <table><thead><tr><th>Mes</th><th>Ingresos</th><th>Egresos</th><th>Neto</th></tr></thead>
          <tbody>${months.map((m) => `<tr><td>${m.label}</td><td>${formatMoney(m.inc)}</td><td>${formatMoney(m.exp)}</td><td><strong>${formatMoney(m.net)}</strong></td></tr>`).join('')}</tbody></table>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:10px">Presupuestos Editables por Categoría</h3>
        ${budgetRows}
      </div>

      <div class="card">
        <h3 class="card-title" style="margin-bottom:10px">Movimientos (Tasa Congelada)</h3>
        <div class="table-wrap">
          <table><thead><tr><th>Fecha</th><th>Tipo</th><th>Categoría</th><th>Monto</th><th>Tasa</th><th>usdBase</th><th>Nota</th><th>Acciones</th></tr></thead>
          <tbody>${txRows}</tbody></table>
        </div>
      </div>
    `;
  drawBalanceProgressChart(months);
    document.getElementById('year-select').addEventListener('change', async (e) => {
      state.selectedYear = Number(e.target.value);
      await persistState(state);
      render();
    });

    document.getElementById('export-csv-btn').addEventListener('click', exportCsv);

    container.querySelectorAll('[data-budget-cat]').forEach((input) => {
      input.addEventListener('change', async () => {
        state.budgets[input.dataset.budgetCat] = Number(input.value) || 0;
        await persistState(state);
        toast('Presupuesto actualizado');
        render();
      });
    });

    container.querySelectorAll('[data-edit-tx]').forEach((btn) => {
      btn.addEventListener('click', () => openTxModal(btn.dataset.editTx));
    });

    container.querySelectorAll('[data-del-tx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tx = state.transactions.find((x) => x.id === btn.dataset.delTx);
        if (!tx) return;
        revertAccountBalance(tx);
        state.transactions = state.transactions.filter((x) => x.id !== tx.id);
        await persistState(state);
        toast('Movimiento eliminado y saldo recalculado');
        render();
      });
    });
  }
  function renderGoals(container) {
    const items = state.goals.map((g) => {
      const pct = g.targetUsd > 0 ? Math.min(100, (g.savedUsd / g.targetUsd) * 100) : 0;
      return `
        <div class="card" style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between"><strong>${escapeHtml(g.name)}</strong><span>${formatMoney(g.savedUsd)} / ${formatMoney(g.targetUsd)}</span></div>
          <div class="progress"><div style="width:${pct}%"></div></div>
        </div>
      `;
    }).join('');
    container.innerHTML = `
      <div class="card">
        <h2 class="card-title" style="margin-bottom:10px">Metas de Ahorro</h2>
        <form id="goal-form" class="form-grid" style="margin-bottom:14px">
          <div class="field"><label>Meta</label><input name="name" required placeholder="Ej. Viaje / Laptop"></div>
          <div class="field"><label>Objetivo (USD)</label><input type="number" step="0.01" name="targetUsd" required></div>
          <div class="field"><label>Ahorrado (USD)</label><input type="number" step="0.01" name="savedUsd" value="0" required></div>
          <div class="field" style="justify-content:flex-end"><button class="btn btn-emerald" type="submit">Crear Meta</button></div>
        </form>
        ${items}
      </div>
    `;
    document.getElementById('goal-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      state.goals.push({
        id: 'goal_' + uid(),
        name: String(fd.get('name')).trim(),
        targetUsd: Number(fd.get('targetUsd')) || 0,
        savedUsd: Number(fd.get('savedUsd')) || 0,
        updatedAt: nowIso()
      });
      await persistState(state);
      toast('Meta creada');
      render();
    });
  }

  function renderSettings(container) {
    const rateInputs = Object.entries(state.rates).map(([k, v]) => `
      <div class="field"><label>${k}</label><input type="number" step="0.01" data-rate-key="${k}" value="${v}"></div>
    `).join('');

    container.innerHTML = `
      <div class="card">
        <h2 class="card-title">Cuenta y Sincronización (Sin límite de sesiones)</h2>
        <p class="muted">Estado: <strong>${authSession ? escapeHtml(authSession.email || authSession.mode) : 'Modo local / Invitado'}</strong></p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" id="open-auth-btn">Iniciar sesión / Registro con código</button>
          <button class="btn btn-emerald" id="sync-now-btn">Sincronizar ahora (${state.syncQueue.length} pendientes)</button>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">Tasas Vigentes (No reescriben historial)</h2>
        <div class="form-grid">${rateInputs}</div>
        <div style="margin-top:12px"><button class="btn btn-primary" id="save-rates-btn">Guardar tasas</button></div>
      </div>

      <div class="card">
        <h2 class="card-title">Respaldo JSON de Emergencia y Plantilla Limpia</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" id="export-json-btn">Exportar JSON</button>
          <label class="btn" style="cursor:pointer">Importar JSON<input type="file" id="import-json-input" accept="application/json" hidden></label>
          <button class="btn btn-danger" id="wipe-clean-btn">Vaciar a plantilla limpia</button>
        </div>
      </div>
    `;

    document.getElementById('open-auth-btn').addEventListener('click', openAuthModal);
    document.getElementById('sync-now-btn').addEventListener('click', syncNow);
    document.getElementById('save-rates-btn').addEventListener('click', async () => {
      container.querySelectorAll('[data-rate-key]').forEach((inp) => {
        state.rates[inp.dataset.rateKey] = Number(inp.value) || 1;
      });
      await persistState(state);
      toast('Tasas vigentes actualizadas');
      render();
    });

    document.getElementById('export-json-btn').addEventListener('click', () => {
      const payload = { ...state, schemaVersion: SCHEMA_VERSION, exportedAt: nowIso() };
      downloadFile('caudal-backup.json', JSON.stringify(payload, null, 2), 'application/json');
      toast('Respaldo JSON descargado');
    });

    document.getElementById('import-json-input').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.accounts) || !Array.isArray(parsed.transactions)) {
          throw new Error('Estructura inválida');
        }
        state = { ...createCleanState(), ...parsed, schemaVersion: SCHEMA_VERSION };
        await persistState(state);
        toast('Respaldo restaurado');
        render();
      } catch (err) {
        toast('Error al importar JSON: ' + err.message);
      }
    });

    document.getElementById('wipe-clean-btn').addEventListener('click', async () => {
      if (!confirm('¿Vaciar todos los datos a una plantilla limpia?')) return;
      state = createCleanState();
      state.accounts = [];
      state.transactions = [];
      state.investments = [];
      state.goals = [];
      await persistState(state);
      toast('Plantilla limpia aplicada');
      render();
    });
  }

  function applyAccountBalance(tx, sign = 1) {
    const acc = state.accounts.find((a) => a.id === tx.accountId);
    if (!acc) return;
    if (tx.isDebt && !tx.debtPaid) return;
    const delta = (Number(tx.amount) || 0) * (tx.type === 'income' ? 1 : -1) * sign;
    acc.balance = Number(acc.balance || 0) + delta;
    acc.updatedAt = nowIso();
  }

  function revertAccountBalance(tx) {
    applyAccountBalance(tx, -1);
  }

  function openTxModal(editId = null) {
    const existing = editId ? state.transactions.find((t) => t.id === editId) : null;
    const modalBody = document.getElementById('modal-body');
    const accOptions = state.accounts.map((a) => `<option value="${a.id}" ${existing && existing.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)} (${a.currency})</option>`).join('');
    const catOptions = CATEGORIES.map((c) => `<option value="${c}" ${existing && existing.category === c ? 'selected' : ''}>${c}</option>`).join('');

    modalBody.innerHTML = `
      <h3 class="card-title" style="margin-bottom:12px">${existing ? 'Editar Operación' : 'Nueva Operación'}</h3>
      <form id="tx-form" class="form-grid">
        <div class="field"><label>Tipo</label><select name="type"><option value="expense" ${existing?.type === 'expense' ? 'selected' : ''}>Egreso</option><option value="income" ${existing?.type === 'income' ? 'selected' : ''}>Ingreso</option></select></div>
        <div class="field"><label>Cuenta</label><select name="accountId">${accOptions}</select></div>
        <div class="field"><label>Categoría</label><select name="category">${catOptions}</select></div>
        <div class="field"><label>Monto</label><input type="number" step="0.01" name="amount" value="${existing?.amount ?? ''}" required></div>
        <div class="field"><label>Moneda</label><select name="currency"><option value="USD" ${existing?.currency === 'USD' ? 'selected' : ''}>USD</option><option value="BS" ${existing?.currency === 'BS' ? 'selected' : ''}>BS</option></select></div>
        <div class="field"><label>Fuente Tasa</label><select name="rateSource">${Object.keys(state.rates).map((k) => `<option value="${k}" ${existing?.rateSource === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
        <div class="field"><label>Tasa a congelar</label><input type="number" step="0.01" name="rateUsed" value="${existing?.rateUsed ?? state.rates.BCV_USD}" required></div>
        <div class="field"><label>Fecha</label><input type="date" name="date" value="${existing?.date || new Date().toISOString().slice(0, 10)}" required></div>
        <div class="field" style="grid-column:1/-1"><label>Nota</label><input name="note" value="${escapeHtml(existing?.note || '')}"></div>
        <div class="field"><label><input type="checkbox" name="isDebt" ${existing?.isDebt ? 'checked' : ''}> Deuda proyectada</label></div>
        <div class="field"><label><input type="checkbox" name="debtPaid" ${existing?.debtPaid ? 'checked' : ''}> Deuda pagada</label></div>
        <div style="grid-column:1/-1;display:flex;gap:8px;justify-content:flex-end">
          <button type="button" class="btn" id="close-modal-btn">Cancelar</button>
          <button type="submit" class="btn btn-primary">Guardar</button>
        </div>
      </form>
    `;
    openModal();

    document.getElementById('close-modal-btn').addEventListener('click', closeModal);
    document.getElementById('tx-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      if (existing) revertAccountBalance(existing);

      const amount = Number(fd.get('amount')) || 0;
      const currency = fd.get('currency');
      const rateSource = fd.get('rateSource');
      const rateUsed = Number(fd.get('rateUsed')) || state.rates[rateSource] || 1;
      const isDebt = fd.get('isDebt') === 'on';
      const debtPaid = fd.get('debtPaid') === 'on';
      const txObj = {
        id: existing ? existing.id : 'tx_' + uid(),
        type: fd.get('type'),
        accountId: fd.get('accountId'),
        category: fd.get('category'),
        amount,
        currency,
        rateSource,
        rateUsed,
        usdBase: computeUsdBase(amount, currency, rateUsed),
        date: fd.get('date'),
        note: String(fd.get('note') || '').trim(),
        isDebt,
        debtPaid,
        updatedAt: nowIso()
      };

      if (existing) {
        state.transactions = state.transactions.map((x) => x.id === existing.id ? txObj : x);
      } else {
        state.transactions.push(txObj);
      }
      applyAccountBalance(txObj, 1);
      enqueueSync('transactions', txObj);
      await persistState(state);
      closeModal();
      toast('Operación guardada con tasa congelada');
      render();
    });
  }

  function openAuthModal() {
    const modalBody = document.getElementById('modal-body');
    modalBody.innerHTML = `
      <h3 class="card-title" style="margin-bottom:8px">Acceso Caudal</h3>
      <p class="muted" style="margin-top:0">Nota: En una PWA web no es técnicamente posible impedir que alguien reenvíe el enlace de invitación o tome capturas de pantalla.</p>
      <div style="display:flex;gap:8px;margin-bottom:12px">
        <button class="btn btn-sm btn-primary" id="tab-login">Iniciar sesión</button>
        <button class="btn btn-sm" id="tab-signup">Registro con código</button>
      </div>
      <form id="auth-form" class="form-grid">
        <div class="field" style="grid-column:1/-1"><label>Correo</label><input type="email" name="email" required></div>
        <div class="field" style="grid-column:1/-1"><label>Contraseña</label><input type="password" name="password" required minlength="6"></div>
        <div class="field" id="invite-field" style="grid-column:1/-1;display:none"><label>Código de invitación (1 solo uso)</label><input name="inviteCode" placeholder="CAUDAL-XXXX"></div>
        <div style="grid-column:1/-1;display:flex;gap:8px;justify-content:flex-end">
          <button type="button" class="btn" id="close-auth-btn">Cerrar</button>
          <button type="submit" class="btn btn-emerald" id="auth-submit-btn">Continuar</button>
        </div>
      </form>
    `;
    openModal();

    let mode = 'login';
    const inviteField = document.getElementById('invite-field');
    document.getElementById('tab-login').addEventListener('click', () => { mode = 'login'; inviteField.style.display = 'none'; });
    document.getElementById('tab-signup').addEventListener('click', () => { mode = 'signup'; inviteField.style.display = 'block'; });
    document.getElementById('close-auth-btn').addEventListener('click', closeModal);

    document.getElementById('auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const email = String(fd.get('email')).trim();
      const password = String(fd.get('password'));
      const inviteCode = String(fd.get('inviteCode') || '').trim();

      if (!SUPABASE_CONFIG.url || !SUPABASE_CONFIG.anonKey) {
        if (mode === 'signup' && !inviteCode) {
          toast('Ingresa un código de invitación para prueba local');
          return;
        }
        authSession = { mode: 'local-demo', email, codeUsed: inviteCode || null, at: nowIso() };
        localStorage.setItem(AUTH_KEY, JSON.stringify(authSession));
        closeModal();
        toast('Sesión local de prueba activa');
        render();
        return;
      }

      try {
        if (mode === 'signup') {
          const res = await fetch(`${SUPABASE_CONFIG.url}/functions/v1/invite-signup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_CONFIG.anonKey },
            body: JSON.stringify({ email, password, inviteCode })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Error en registro');
          authSession = { mode: 'supabase', email, userId: data.userId };
        } else {
          const res = await fetch(`${SUPABASE_CONFIG.url}/auth/v1/token?grant_type=password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_CONFIG.anonKey },
            body: JSON.stringify({ email, password })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error_description || 'Credenciales inválidas');
          authSession = { mode: 'supabase', email, accessToken: data.access_token, userId: data.user?.id };
        }
        localStorage.setItem(AUTH_KEY, JSON.stringify(authSession));
        closeModal();
        toast('Autenticado en Supabase');
        render();
      } catch (err) {
        toast(err.message);
      }
    });
  }

  function enqueueSync(table, record) {
    state.syncQueue.push({ id: uid(), table, record, queuedAt: nowIso() });
  }

  async function syncNow() {
    if (!navigator.onLine) {
      toast('Sin conexión: cambios en cola offline');
      return;
    }
    if (!SUPABASE_CONFIG.url || !authSession?.accessToken) {
      state.syncQueue = [];
      await persistState(state);
      toast('Cola local conciliada (sin límite de sesiones)');
      render();
      return;
    }
    try {
      const res = await fetch(`${SUPABASE_CONFIG.url}/rest/v1/caudal_snapshots?user_id=eq.${authSession.userId}&select=payload,updated_at`, {
        headers: { 'apikey': SUPABASE_CONFIG.anonKey, 'Authorization': `Bearer ${authSession.accessToken}` }
      });
      const rows = await res.json();
      if (Array.isArray(rows) && rows[0]?.payload) {
        state = deterministicMerge(state, rows[0].payload);
      }
      await fetch(`${SUPABASE_CONFIG.url}/rest/v1/caudal_snapshots`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_CONFIG.anonKey,
          'Authorization': `Bearer ${authSession.accessToken}`,
          'Prefer': 'resolution=merge-duplicates'
        },
        body: JSON.stringify({ user_id: authSession.userId, payload: state, updated_at: nowIso() })
      });
      state.syncQueue = [];
      await persistState(state);
      toast('Sincronizado con Supabase');
      render();
    } catch (err) {
      toast('Error de sync: ' + err.message);
    }
  }

  function exportCsv() {
    const header = ['id', 'date', 'type', 'category', 'amount', 'currency', 'rateSource', 'rateUsed', 'usdBase', 'isDebt', 'debtPaid', 'note'];
    const lines = [header.join(',')];
    for (const t of state.transactions) {
      const row = header.map((k) => `"${String(t[k] ?? '').replace(/"/g, '""')}"`);
      lines.push(row.join(','));
    }
    downloadFile(`caudal-balance-${state.selectedYear}.csv`, lines.join('\n'), 'text/csv;charset=utf-8;');
    toast('CSV exportado');
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openModal() { document.getElementById('modal-backdrop').classList.add('open'); }
  function closeModal() { document.getElementById('modal-backdrop').classList.remove('open'); }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function updateNetworkPill() {
    const dot = document.getElementById('net-dot');
    const txt = document.getElementById('net-text');
    if (!dot || !txt) return;
    if (navigator.onLine) { dot.classList.remove('offline'); txt.textContent = 'Online'; }
    else { dot.classList.add('offline'); txt.textContent = 'Offline'; }
  }

  async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            pendingSwRegistration = reg;
            document.getElementById('update-banner').style.display = 'flex';
          }
        });
      });
    } catch (_) {}
  }

  function bindEvents() {
    document.querySelectorAll('.nav-btn[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => { activeTab = btn.dataset.tab; render(); });
    });
    document.getElementById('theme-toggle').addEventListener('click', async () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      await persistState(state);
      render();
    });
    document.getElementById('kpi-swap-btn').addEventListener('click', async () => {
      state.kpiOrder = (state.kpiOrder[0] === 'USD') ? ['BS', 'USD'] : ['USD', 'BS'];
      await persistState(state);
      render();
    });
    document.getElementById('quick-add-btn').addEventListener('click', () => openTxModal(null));
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-open-tx]')) openTxModal(null);
      if (e.target.id === 'modal-backdrop') closeModal();
    });
    document.getElementById('apply-update-btn').addEventListener('click', () => {
      if (pendingSwRegistration && pendingSwRegistration.waiting) {
        pendingSwRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
        window.location.reload();
      }
    });
    window.addEventListener('online', () => { updateNetworkPill(); syncNow(); });
    window.addEventListener('offline', updateNetworkPill);
  }

  async function boot() {
    try {
      state = await loadPersistedState();
      bindEvents();
      render();
      registerServiceWorker();
      if (navigator.onLine && state.syncQueue.length > 0) syncNow();
    } catch (err) {
      console.error('Boot error:', err);
      state = createCleanState();
      bindEvents();
      render();
      } finally {
    const splash = document.getElementById('caudal-splash');
    if (splash) {
      setTimeout(() => {
        splash.classList.add('caudal-splash--hide');
        setTimeout(() => splash.remove(), 500);
      }, 2000);
    }
    }
  }

  window.__CAUDAL_SIGNATURE__ = BRAND_SIGNATURE;
  document.addEventListener('DOMContentLoaded', boot);
})();
