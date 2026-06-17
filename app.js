// ── STATE ──────────────────────────────────────────────────
const state = {
  allHoldings: [],   // parsed from CSV
  allPnL:      [],   // parsed from P&L CSV
  livePrices:  {},   // symbol → current price
  activeFY:    null,
  fyList:      [],
};

// ── FINANCIAL YEAR UTILS ───────────────────────────────────
function getFY(dateStr) {
  if (!dateStr) return null;
  const d = parseDate(dateStr);
  if (!d) return null;
  const y = d.getFullYear(), m = d.getMonth(); // 0-indexed
  // India FY: April (3) to March (2)
  return m >= 3 ? `${y}-${y+1}` : `${y-1}-${y}`;
}

function getFYLabel(fy) {
  if (!fy) return '';
  const [a, b] = fy.split('-');
  return `FY ${a.slice(2)}–${b.slice(2)}`;
}

function parseDate(s) {
  if (!s) return null;
  // dd-mm-yyyy or dd/mm/yyyy or yyyy-mm-dd
  s = s.trim();
  let m;
  if ((m = s.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/)))
    return new Date(+m[3], +m[2]-1, +m[1]);
  if ((m = s.match(/^(\d{4})[\/\-](\d{2})[\/\-](\d{2})$/)))
    return new Date(+m[1], +m[2]-1, +m[3]);
  return new Date(s);
}

function parseMoney(s) {
  if (!s && s !== 0) return 0;
  return parseFloat(String(s).replace(/[₹,\s]/g, '')) || 0;
}

// ── CSV PARSING ────────────────────────────────────────────
function detectCSVType(headers) {
  const h = headers.map(x => x.toLowerCase().trim());
  if (h.some(x => x.includes('isin') || x.includes('tradingsymbol') || x.includes('instrument'))) return 'holdings';
  if (h.some(x => x.includes('trade date') || x.includes('buy date') || x.includes('sell date'))) return 'pnl';
  if (h.some(x => x.includes('symbol') && !x.includes('buy'))) return 'holdings';
  return 'holdings'; // default
}

function parseHoldingsCSV(rows, headers) {
  return rows.map((row, idx) => {
    const r = {};
    headers.forEach((h, i) => r[h.toLowerCase().trim()] = (row[i] || '').trim());

    // Flexible column mapping
    const symbol =
      r['tradingsymbol'] || r['symbol'] || r['stock'] || r['instrument'] || r['name'] || '';
    const qty = parseMoney(r['quantity'] || r['qty'] || r['shares'] || 0);
    const avg = parseMoney(r['average cost'] || r['average price'] || r['avg price'] || r['avg cost'] || r['buy price'] || 0);
    const invested = parseMoney(r['invested value'] || r['buy value'] || r['investment'] || 0) || qty * avg;
    const ltp = parseMoney(r['ltp'] || r['last price'] || r['current price'] || r['price'] || 0);
    const curVal = parseMoney(r['current value'] || r['market value'] || 0) || qty * ltp;
    const pnl = parseMoney(r['p&l'] || r['pnl'] || r['profit/loss'] || r['profit & loss'] || 0) || (curVal - invested);
    const dateStr = r['date'] || r['buy date'] || r['trade date'] || '';
    const fy = getFY(dateStr) || 'Unknown';

    if (!symbol) return null;
    return { symbol, qty, avg, invested, ltp, curVal, pnl, fy, raw: r };
  }).filter(Boolean);
}

function parsePnLCSV(rows, headers) {
  return rows.map(row => {
    const r = {};
    headers.forEach((h, i) => r[h.toLowerCase().trim()] = (row[i] || '').trim());

    const symbol = r['symbol'] || r['tradingsymbol'] || r['instrument'] || r['stock'] || '';
    const buyDate = r['buy date'] || r['trade date'] || r['date'] || '';
    const sellDate = r['sell date'] || r['closing date'] || '';
    const qty = parseMoney(r['quantity'] || r['qty'] || 0);
    const buyVal = parseMoney(r['buy value'] || r['buy amount'] || r['purchase value'] || 0);
    const sellVal = parseMoney(r['sell value'] || r['sell amount'] || 0);
    const realised = parseMoney(r['realised p&l'] || r['realized pnl'] || r['profit/loss'] || r['p&l'] || 0);
    const fy = getFY(buyDate) || getFY(sellDate) || 'Unknown';

    if (!symbol) return null;
    return { symbol, buyDate, sellDate, qty, buyVal, sellVal, realised, fy, raw: r };
  }).filter(Boolean);
}

// ── FILE UPLOAD ────────────────────────────────────────────
function handleFiles(files) {
  let pending = files.length;
  let newHoldings = [], newPnL = [];

  Array.from(files).forEach(file => {
    Papa.parse(file, {
      complete(result) {
        const data = result.data.filter(r => r.some(c => c.trim()));
        if (data.length < 2) { pending--; if (!pending) afterLoad(newHoldings, newPnL); return; }

        // Auto-detect header row (skip info rows at top)
        let headerIdx = 0;
        for (let i = 0; i < Math.min(8, data.length); i++) {
          if (data[i].some(c => /symbol|instrument|tradingsymbol|date|qty|quantity/i.test(c))) {
            headerIdx = i; break;
          }
        }
        const headers = data[headerIdx];
        const rows = data.slice(headerIdx + 1);
        const type = detectCSVType(headers);

        if (type === 'holdings') newHoldings.push(...parseHoldingsCSV(rows, headers));
        else newPnL.push(...parsePnLCSV(rows, headers));

        pending--;
        if (!pending) afterLoad(newHoldings, newPnL);
      },
      error() { pending--; if (!pending) afterLoad(newHoldings, newPnL); }
    });
  });
}

function afterLoad(holdings, pnl) {
  if (!holdings.length && !pnl.length) { showToast('⚠️ Could not parse CSV. Check file format.'); return; }
  state.allHoldings.push(...holdings);
  state.allPnL.push(...pnl);
  buildFYList();
  showDashboard();
  renderDashboard();
  showToast(`✓ Loaded ${holdings.length} holdings, ${pnl.length} P&L rows`);
}

function buildFYList() {
  const set = new Set();
  state.allHoldings.forEach(h => set.add(h.fy));
  state.allPnL.forEach(p => set.add(p.fy));
  set.delete('Unknown');
  state.fyList = [...set].sort();
  if (!state.activeFY || !state.fyList.includes(state.activeFY)) {
    state.activeFY = state.fyList[state.fyList.length - 1] || 'Unknown';
  }
}

// ── UI SWITCH ──────────────────────────────────────────────
function showDashboard() {
  document.getElementById('uploadZone').style.display = 'none';
  document.getElementById('dashboard').style.display = 'block';
}

// ── RENDER ─────────────────────────────────────────────────
function renderDashboard() {
  renderFYTabs();
  renderKPIs();
  renderLineChart();
  renderPieChart();
  renderFYCompareChart();
  renderTable();
  updateFYBadge();
}

function updateFYBadge() {
  document.getElementById('fy-label').textContent = getFYLabel(state.activeFY) || state.activeFY;
}

function renderFYTabs() {
  const container = document.getElementById('fyTabs');
  const allFY = ['All', ...state.fyList];
  container.innerHTML = allFY.map(fy =>
    `<button class="fy-tab ${(fy === (state.activeFY || 'All')) ? 'active' : ''}"
       data-fy="${fy}">${fy === 'All' ? 'All FYs' : getFYLabel(fy)}</button>`
  ).join('');
  container.querySelectorAll('.fy-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeFY = btn.dataset.fy === 'All' ? null : btn.dataset.fy;
      renderDashboard();
    });
  });
}

function filteredHoldings() {
  if (!state.activeFY) return state.allHoldings;
  return state.allHoldings.filter(h => h.fy === state.activeFY);
}

function renderKPIs() {
  const h = filteredHoldings();
  const invested = h.reduce((s, r) => s + r.invested, 0);
  const curVal   = h.reduce((s, r) => s + (r.curVal || r.invested), 0);
  const pnl      = curVal - invested;
  const pct      = invested > 0 ? (pnl / invested * 100) : 0;

  // Realised from P&L
  const pnlData = state.activeFY
    ? state.allPnL.filter(p => p.fy === state.activeFY)
    : state.allPnL;
  const realised = pnlData.reduce((s, r) => s + r.realised, 0);

  const cards = [
    { label: 'Total Invested', value: fmt(invested), cls: '' },
    { label: 'Current Value',  value: fmt(curVal),   cls: '' },
    { label: 'Unrealised P&L', value: (pnl >= 0 ? '+' : '') + fmt(pnl) + ` (${pct.toFixed(1)}%)`, cls: pnl >= 0 ? 'green' : 'red' },
    { label: 'Realised P&L',   value: (realised >= 0 ? '+' : '') + fmt(realised), cls: realised >= 0 ? 'green' : 'red' },
    { label: 'Stocks Held',    value: h.length, cls: '' },
  ];

  document.getElementById('kpiRow').innerHTML = cards.map(c =>
    `<div class="kpi-card">
      <div class="kpi-label">${c.label}</div>
      <div class="kpi-value ${c.cls}">${c.value}</div>
     </div>`
  ).join('');
}

let lineChartInst, pieChartInst, barChartInst;

function renderLineChart() {
  const h = filteredHoldings();
  const ctx = document.getElementById('lineChart').getContext('2d');
  if (lineChartInst) lineChartInst.destroy();

  // Group by FY for a FY-over-FY line
  const grouped = {};
  (state.activeFY ? h : state.allHoldings).forEach(row => {
    if (!grouped[row.fy]) grouped[row.fy] = { invested: 0, value: 0 };
    grouped[row.fy].invested += row.invested;
    grouped[row.fy].value   += (row.curVal || row.invested);
  });
  const labels = Object.keys(grouped).sort();
  const invData = labels.map(k => grouped[k].invested);
  const valData = labels.map(k => grouped[k].value);

  lineChartInst = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels.map(getFYLabel),
      datasets: [
        { label: 'Invested', data: invData, borderColor: '#4f7cff', backgroundColor: 'rgba(79,124,255,0.08)', tension: 0.4, fill: true, pointRadius: 4 },
        { label: 'Value',    data: valData, borderColor: '#34d399', backgroundColor: 'rgba(52,211,153,0.08)', tension: 0.4, fill: true, pointRadius: 4 },
      ]
    },
    options: {
      responsive: true,
      plugins: { legend: { labels: { color: '#7a8098', font: { family: 'DM Sans' } } } },
      scales: {
        x: { ticks: { color: '#4a5070' }, grid: { color: '#1a1e2a' } },
        y: { ticks: { color: '#4a5070', callback: v => '₹' + (v>=1e5 ? (v/1e5).toFixed(1)+'L' : (v/1000).toFixed(0)+'K') }, grid: { color: '#1a1e2a' } }
      }
    }
  });
}

function renderPieChart() {
  const h = filteredHoldings();
  const ctx = document.getElementById('pieChart').getContext('2d');
  if (pieChartInst) pieChartInst.destroy();

  // Top 8 + Others
  const sorted = [...h].sort((a,b) => (b.curVal||b.invested) - (a.curVal||a.invested));
  const top = sorted.slice(0, 8);
  const othersVal = sorted.slice(8).reduce((s,r) => s + (r.curVal||r.invested), 0);
  const labels = top.map(r => r.symbol);
  const data   = top.map(r => r.curVal || r.invested);
  if (othersVal > 0) { labels.push('Others'); data.push(othersVal); }

  const COLORS = ['#4f7cff','#34d399','#fbbf24','#f87171','#a78bfa','#38bdf8','#fb923c','#e879f9','#6b7280'];

  pieChartInst = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{ data, backgroundColor: COLORS.slice(0, data.length), borderWidth: 0 }]
    },
    options: {
      responsive: true,
      cutout: '65%',
      plugins: { legend: { position: 'bottom', labels: { color: '#7a8098', font: { size: 11, family: 'DM Sans' }, boxWidth: 10, padding: 12 } } }
    }
  });
}

function renderFYCompareChart() {
  const ctx = document.getElementById('fyBarChart').getContext('2d');
  if (barChartInst) barChartInst.destroy();
  if (state.fyList.length < 1) return;

  const labels = state.fyList.map(getFYLabel);
  const invested = state.fyList.map(fy => state.allHoldings.filter(h => h.fy===fy).reduce((s,r)=>s+r.invested,0));
  const value    = state.fyList.map(fy => state.allHoldings.filter(h => h.fy===fy).reduce((s,r)=>s+(r.curVal||r.invested),0));
  const realised = state.fyList.map(fy => state.allPnL.filter(p=>p.fy===fy).reduce((s,r)=>s+r.realised,0));

  barChartInst = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Invested',       data: invested, backgroundColor: 'rgba(79,124,255,0.7)',  borderRadius: 4 },
        { label: 'Current Value',  data: value,    backgroundColor: 'rgba(52,211,153,0.7)',  borderRadius: 4 },
        { label: 'Realised P&L',   data: realised, backgroundColor: 'rgba(251,191,36,0.7)', borderRadius: 4 },
      ]
    },
    options: {
      responsive: true,
      plugins: { legend: { labels: { color: '#7a8098', font: { family: 'DM Sans' } } } },
      scales: {
        x: { ticks: { color: '#4a5070' }, grid: { color: '#1a1e2a' } },
        y: { ticks: { color: '#4a5070', callback: v => '₹' + (v>=1e5?(v/1e5).toFixed(1)+'L':(v/1000).toFixed(0)+'K') }, grid: { color: '#1a1e2a' } }
      }
    }
  });
}

let currentSort = 'pnl_desc';

function renderTable(filter = '') {
  let rows = filteredHoldings();

  // Apply live prices if available
  rows = rows.map(r => {
    const live = state.livePrices[r.symbol] || state.livePrices[r.symbol + '.NS'];
    if (live) {
      const curVal = live * r.qty;
      const pnl = curVal - r.invested;
      return { ...r, ltp: live, curVal, pnl };
    }
    return r;
  });

  if (filter) rows = rows.filter(r => r.symbol.toLowerCase().includes(filter.toLowerCase()));

  // Sort
  rows.sort((a,b) => {
    if (currentSort === 'pnl_desc') return (b.pnl||0) - (a.pnl||0);
    if (currentSort === 'pnl_asc')  return (a.pnl||0) - (b.pnl||0);
    if (currentSort === 'value_desc') return (b.curVal||b.invested) - (a.curVal||a.invested);
    if (currentSort === 'alpha') return a.symbol.localeCompare(b.symbol);
    return 0;
  });

  const body = document.getElementById('holdingsBody');
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="9" style="text-align:center;color:var(--text-dim);padding:32px">No data for selected FY</td></tr>`;
    return;
  }
  body.innerHTML = rows.map(r => {
    const pnl   = r.pnl || 0;
    const pct   = r.invested > 0 ? (pnl / r.invested * 100) : 0;
    const pCls  = pnl >= 0 ? 'pnl-pos' : 'pnl-neg';
    const pSign = pnl >= 0 ? '+' : '';
    return `<tr>
      <td>${r.symbol}</td>
      <td>${r.qty || '—'}</td>
      <td>${r.avg ? '₹'+r.avg.toFixed(2) : '—'}</td>
      <td>${fmt(r.invested)}</td>
      <td>${r.ltp ? '₹'+r.ltp.toFixed(2) : '—'}</td>
      <td>${fmt(r.curVal || r.invested)}</td>
      <td class="${pCls}">${pSign}${fmt(pnl)}</td>
      <td class="${pCls}">${pSign}${pct.toFixed(1)}%</td>
      <td><span class="fy-chip">${getFYLabel(r.fy)}</span></td>
    </tr>`;
  }).join('');
}

// ── LIVE PRICES (Yahoo Finance via allorigins proxy) ──────
async function fetchLivePrices() {
  const symbols = [...new Set(state.allHoldings.map(h => h.symbol))];
  if (!symbols.length) { showToast('No holdings to fetch prices for.'); return; }

  const statusEl = document.getElementById('liveStatus');
  statusEl.textContent = `⏳ Fetching prices for ${symbols.length} stocks…`;

  let fetched = 0, failed = 0;

  // Batch into groups of 5 to avoid rate limits
  const batches = [];
  for (let i = 0; i < symbols.length; i += 5) batches.push(symbols.slice(i, i+5));

  for (const batch of batches) {
    await Promise.all(batch.map(async sym => {
      const ticker = sym.endsWith('.NS') ? sym : sym + '.NS';
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?interval=1d&range=1d`;
      const proxy = `https://api.allorigins.win/get?url=${encodeURIComponent(url)}`;
      try {
        const res = await fetch(proxy, { signal: AbortSignal.timeout(8000) });
        const json = await res.json();
        const data = JSON.parse(json.contents);
        const price = data?.chart?.result?.[0]?.meta?.regularMarketPrice;
        if (price) { state.livePrices[sym] = price; fetched++; }
        else failed++;
      } catch { failed++; }
    }));
    await new Promise(r => setTimeout(r, 300)); // rate limit
  }

  statusEl.textContent = `✓ Fetched ${fetched} prices. ${failed ? failed + ' failed (try NSE symbol names).' : ''}`;
  renderTable(document.getElementById('searchInput').value);
  renderKPIs();
  renderPieChart();
  showToast(`Updated ${fetched} live prices`);
}

// ── FORMAT ────────────────────────────────────────────────
function fmt(n) {
  if (!n && n !== 0) return '—';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e7) return sign + '₹' + (abs/1e7).toFixed(2) + 'Cr';
  if (abs >= 1e5) return sign + '₹' + (abs/1e5).toFixed(2) + 'L';
  if (abs >= 1e3) return sign + '₹' + (abs/1e3).toFixed(2) + 'K';
  return sign + '₹' + abs.toFixed(0);
}

// ── TOAST ─────────────────────────────────────────────────
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3000);
}

// ── DEMO DATA ─────────────────────────────────────────────
function loadDemoData() {
  const demo = [
    { symbol: 'RELIANCE',  qty: 10, avg: 2450, invested: 24500, ltp: 2820, curVal: 28200, pnl: 3700,  fy: '2024-2025' },
    { symbol: 'TCS',       qty:  5, avg: 3800, invested: 19000, ltp: 4150, curVal: 20750, pnl: 1750,  fy: '2024-2025' },
    { symbol: 'INFY',      qty: 15, avg:  980, invested: 14700, ltp:  920, curVal: 13800, pnl: -900,  fy: '2024-2025' },
    { symbol: 'HDFCBANK',  qty:  8, avg: 1620, invested: 12960, ltp: 1780, curVal: 14240, pnl: 1280,  fy: '2024-2025' },
    { symbol: 'WIPRO',     qty: 20, avg:  460, invested:  9200, ltp:  510, curVal: 10200, pnl: 1000,  fy: '2024-2025' },
    { symbol: 'TATAMOTORS',qty: 12, avg:  780, invested:  9360, ltp:  950, curVal: 11400, pnl: 2040,  fy: '2025-2026' },
    { symbol: 'BAJFINANCE',qty:  3, avg: 6800, invested: 20400, ltp: 7200, curVal: 21600, pnl: 1200,  fy: '2025-2026' },
    { symbol: 'SBIN',      qty: 30, avg:  620, invested: 18600, ltp:  580, curVal: 17400, pnl: -1200, fy: '2025-2026' },
    { symbol: 'AXISBANK',  qty: 10, avg: 1050, invested: 10500, ltp: 1140, curVal: 11400, pnl:  900,  fy: '2025-2026' },
    { symbol: 'MARUTI',    qty:  2, avg:10500, invested: 21000, ltp:11200, curVal: 22400, pnl: 1400,  fy: '2025-2026' },
  ];
  state.allHoldings = demo;
  state.allPnL = [
    { symbol: 'SUZLON', buyDate: '2024-05-10', sellDate: '2024-09-15', qty: 100, buyVal: 4200, sellVal: 5800, realised: 1600, fy: '2024-2025' },
    { symbol: 'IRFC',   buyDate: '2024-06-01', sellDate: '2025-01-10', qty:  50, buyVal: 7200, sellVal: 9100, realised: 1900, fy: '2024-2025' },
    { symbol: 'ZOMATO', buyDate: '2025-05-12', sellDate: '2026-01-20', qty:  30, buyVal: 5400, sellVal: 6200, realised:  800, fy: '2025-2026' },
  ];
  buildFYList();
  showDashboard();
  renderDashboard();
  showToast('📊 Demo data loaded — upload your own CSV anytime!');
}

// ── EVENT WIRING ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  const csvInput  = document.getElementById('csvInput');
  const dropArea  = document.getElementById('dropArea');

  document.getElementById('uploadBtn').addEventListener('click', () => csvInput.click());
  document.getElementById('uploadBtn2').addEventListener('click', () => csvInput.click());
  document.getElementById('addMoreBtn').addEventListener('click', () => csvInput.click());
  document.getElementById('fetchLiveBtn').addEventListener('click', fetchLivePrices);

  csvInput.addEventListener('change', e => { if (e.target.files.length) handleFiles(e.target.files); });

  dropArea.addEventListener('dragover', e => { e.preventDefault(); dropArea.classList.add('drag-over'); });
  dropArea.addEventListener('dragleave', () => dropArea.classList.remove('drag-over'));
  dropArea.addEventListener('drop', e => {
    e.preventDefault(); dropArea.classList.remove('drag-over');
    if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files);
  });

  document.getElementById('searchInput').addEventListener('input', e => renderTable(e.target.value));
  document.getElementById('sortSelect').addEventListener('change', e => {
    currentSort = e.target.value;
    renderTable(document.getElementById('searchInput').value);
  });

  // Load demo by default
  loadDemoData();
});
