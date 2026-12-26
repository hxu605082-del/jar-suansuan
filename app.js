/* Jar · 分装式生活费管理 — 零构建版
   内部以 HKD 为基准；信封由用户自定义；动效遵循 ui-motion 的决策门。 */

const KEY = 'yue.v1';
const BASE = 'HKD';
const BUILD = 'v48';

/* 埋点：默认完全关闭。只有开关为 true 且下面填了真实的 Umami website-id 才会发请求。 */
const ANALYTICS_ENABLED = false;
const UMAMI_ID = 'YOUR_UMAMI_ID';

/* OCR 默认只使用同源 vendor；仅把它明确改成 true 才恢复旧的公网 CDN 兜底。 */
const OCR_ALLOW_REMOTE = false;

const CURS = {
  HKD: { sym: 'HK$', name: '港元' },
  CNY: { sym: '¥',   name: '人民币' },
  USD: { sym: 'US$', name: '美元' },
};
const DEFAULT_RATES = { HKD: 1, CNY: 1.09, USD: 7.8 };

const PALETTE = ['#F26B21', '#E8B84B', '#5B8DEF', '#46A758', '#C678DD', '#E5484D', '#3FB6C9', '#B08968'];
const RATE_CHECK_DAYS = 3;
const RATE_MAX_AGE_H = 12;
const RATE_TIMEOUT_MS = 8000;

const RATE_SOURCES = [
  {
    name: 'ChinaMoney',
    url: 'https://www.chinamoney.com.cn/ags/ms/cm-u-bk-ccpr/CcprHisNew',
    /* 中国货币网返回“1 外币 = ? CNY”的中间价；换算成与旧源相同的“1 HKD = ? 外币”。 */
    pick: j => {
      const head = j && j.data && Array.isArray(j.data.head) ? j.data.head : [];
      const rows = j && Array.isArray(j.records) ? j.records : [];
      const iCny = head.indexOf('HKD/CNY');
      const iUsd = head.indexOf('USD/CNY');
      if (iCny < 0 || iUsd < 0) return null;
      let latest = null;
      for (const row of rows) {
        if (!row || !Array.isArray(row.values) || !row.date) continue;
        if (!latest || String(row.date) > String(latest.date)) latest = row;
      }
      if (!latest) return null;
      const cny = Number(latest.values[iCny]);
      const usdCny = Number(latest.values[iUsd]);
      if (!(cny > 0) || !(usdCny > 0)) return null;
      return { cny, usd: usdCny / cny };
    },
  },
  {
    name: 'open.er-api.com',
    url: 'https://open.er-api.com/v6/latest/HKD',
    pick: j => (j && j.rates ? { cny: j.rates.CNY, usd: j.rates.USD } : null),
  },
  {
    name: 'jsDelivr currency-api',
    url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/hkd.min.json',
    pick: j => (j && j.hkd ? { cny: j.hkd.cny, usd: j.hkd.usd } : null),
  },
];
const DEFAULT_ENVS = [
  { id: 'saving',  name: '存款',     color: '#46A758', kind: 'saving' },
  { id: 'food',    name: '吃饭',     color: '#F26B21', kind: 'spend'  },
  { id: 'grocery', name: '买菜日用', color: '#E8B84B', kind: 'spend'  },
  { id: 'transit', name: '交通订阅', color: '#5B8DEF', kind: 'spend'  },
];

/* ---------------- 存储 ---------------- */
let S = migrate(load());

function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw); } catch (e) {}
  return null;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('保存失败：存储空间不足'); return false; }
  scheduleSync();
  return true;
}
/* 只落盘、不触发同步：把 pull 拉回来的内容（以及已清掉的墓碑）写回 localStorage */
function persistLocal() {
  try { if (S) localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
}

/* 导入候选账本：先完整迁移，再写入 localStorage；写失败就恢复旧 S，当前账本不受影响。 */
function applyImportedBackup(data) {
  if (!data || !data.settings || !Array.isArray(data.txs)) throw new Error('bad');
  const candidate = migrate(data);
  const prev = S;
  S = candidate;
  if (!save()) { S = prev; return false; }
  return true;
}

/* 后台同步：登录了才动，防抖 800ms，失败静默（本地永远是准的） */
let syncTimer = null;
function scheduleSync() {
  if (typeof JarSync === 'undefined' || !S || !JarSync.isLoggedIn()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    JarSync.sync(S).then(r => { if (r && r.ok) { persistLocal(); render(false); } }).catch(() => {});
  }, 800);
}

function migrate(s) {
  if (!s || !s.settings) return s;
  const st = s.settings;
  st.appName = st.appName || 'Jar';
  st.lang = st.lang || (typeof I18n !== 'undefined' ? I18n.detect() : 'zh-Hans');
  st.textScale = [1, 1.5, 2].indexOf(Number(st.textScale)) !== -1 ? Number(st.textScale) : 1;
  st.userId = st.userId || '';
  st.startDay = Number(st.startDay) || 5;
  st.income = Number(st.income) || 0;
  st.incomeCurrency = CURS[st.incomeCurrency] ? st.incomeCurrency : 'HKD';
  st.spendCurrency = CURS[st.spendCurrency] ? st.spendCurrency : 'HKD';
  st.rates = Object.assign({}, DEFAULT_RATES, st.rates || {});
  if (!st.ratesUpdated) {
    const n = new Date();
    st.ratesUpdated = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  }
  st.cycleMode = st.cycleMode === 'interval' ? 'interval' : 'monthly';
  st.intervalDays = Math.max(1, Number(st.intervalDays) || 7);
  st.autoRate = st.autoRate !== false;
  st.celebrate = st.celebrate !== false;
  if (!Array.isArray(st.recurring)) st.recurring = [];
  st.reminderTime = st.reminderTime || '21:30';
  st.mode = st.mode === 'track' ? 'track' : 'budget';
  st.rateMeta = st.rateMeta || null;
  st.rateError = st.rateError || '';
  delete st.symbol;

  if (!Array.isArray(st.envelopes) || !st.envelopes.length) {
    st.envelopes = DEFAULT_ENVS.map(e => ({ ...e }));
  } else {
    st.envelopes.forEach(e => {
      if (!e.kind) e.kind = e.id === 'saving' ? 'saving' : 'spend';
      if (!e.color) e.color = '#8A8F98';
    });
    if (!st.envelopes.some(e => e.kind === 'saving')) {
      st.envelopes.unshift({ id: 'saving', name: '存款', color: '#46A758', kind: 'saving' });
    }
  }

  s.cycles = s.cycles || {};
  s.txs = s.txs || [];
  /* 已删除的流水留一份墓碑：离线删除时也要让云端知道，否则下次拉取会把它加回来 */
  if (!s.tombstones || typeof s.tombstones !== 'object' || Array.isArray(s.tombstones)) s.tombstones = {};
  Object.keys(s.cycles).forEach(k => {
    const c = s.cycles[k];
    if (c.incomeBase == null) {
      c.incomeCurrency = c.incomeCurrency || 'HKD';
      c.incomeRate = c.incomeRate || (st.rates[c.incomeCurrency] || 1);
      c.incomeBase = round2((Number(c.income) || 0) * c.incomeRate);
    }
    if (!c.alloc) c.alloc = {};
  });
  s.txs.forEach(t => {
    if (t.base == null) {
      t.currency = t.currency || 'HKD';
      t.rate = t.rate || (st.rates[t.currency] || 1);
      t.base = round2((Number(t.amount) || 0) * t.rate);
    }
  });
  return s;
}

/* ---------------- 货币 ---------------- */
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const round4 = n => Math.round((Number(n) || 0) * 10000) / 10000;
const rateOf = cur => Number(S && S.settings && S.settings.rates[cur]) || 1;
const toBase = (v, cur) => round2(v * rateOf(cur));
const fromBase = (b, cur) => { const r = rateOf(cur); return r > 0 ? b / r : b; };
const SP = () => (S ? S.settings.spendCurrency : 'HKD');
const IP = () => (S ? S.settings.incomeCurrency : 'HKD');

function fmt(v, cur) {
  const c = CURS[cur] || CURS.HKD;
  const n = Math.abs(Number(v) || 0);
  const digits = Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2;
  return c.sym + ' ' + n.toLocaleString('en-HK', {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
}
const M = base => fmt(fromBase(base, SP()), SP());

/* 汇率行：按「花销货币」显示，1 外币 = ? 花销货币 */
function rateRowsHtml(rates, spendCur) {
  return Object.keys(CURS).filter(k => k !== spendCur).map(k => {
    const v = round4((rates[k] || 1) / (rates[spendCur] || 1));
    return `<div class="row"><label>1 ${CURS[k].name} =</label>
      <span class="pair"><input data-rate="${k}" type="number" inputmode="decimal" step="0.0001" value="${v}" aria-label="汇率"><em>${CURS[spendCur].name}</em></span>
    </div>`;
  }).join('');
}
/* 把输入框的值写回 rates（基准仍是 1 单位 = ? HKD） */
function readRateInputs(rates, spendCur, root) {
  (root || document).querySelectorAll('[data-rate]').forEach(i => {
    const k = i.dataset.rate;
    const v = Number(i.value);
    if (k && v > 0) rates[k] = round4(v * (rates[spendCur] || 1));
  });
}

/* ---------------- 汇率 ---------------- */
function rateAgeMs() {
  const m = S && S.settings && S.settings.rateMeta;
  return m && m.at ? Date.now() - new Date(m.at).getTime() : Infinity;
}
function rateMetaText() {
  const m = S.settings.rateMeta;
  if (!m || !m.at) return `${S.settings.ratesUpdated}（手动）`;
  const d = new Date(m.at);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())} · ${m.source}`;
}
/* 拿到的是「1 HKD = 多少外币」，要倒过来存成「1 外币 = 多少 HKD」 */
async function fetchRates() {
  if (typeof fetch !== 'function') return { ok: false, error: '浏览器不支持 fetch' };
  for (const s of RATE_SOURCES) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), RATE_TIMEOUT_MS);
    try {
      const res = await fetch(s.url, { cache: 'no-store', signal: ctl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const p = s.pick(await res.json());
      if (!p || !(p.cny > 0) || !(p.usd > 0)) throw new Error('返回结构不符');
      S.settings.rates.CNY = round4(1 / p.cny);
      S.settings.rates.USD = round4(1 / p.usd);
      S.settings.ratesUpdated = iso(new Date());
      S.settings.rateMeta = { at: new Date().toISOString(), source: s.name };
      S.settings.rateError = '';
      save();
      return { ok: true, source: s.name };
    } catch (e) {
      S.settings.rateError = s.name + ': ' + (e && e.name === 'AbortError' ? 'timeout' : (e.message || e));
    } finally {
      clearTimeout(timer);
    }
  }
  save();
  return { ok: false, error: S.settings.rateError };
}
function maybeAutoFetch() {
  if (!S || !S.settings || !S.settings.autoRate) return;
  if (rateAgeMs() < RATE_MAX_AGE_H * 3600 * 1000) return;
  fetchRates().then(r => {
    render(false);
    toast(r.ok ? '汇率已自动更新' : '自动汇率失败，沿用上次');
  }).catch(() => {});
}

/* ---------------- 日期 ---------------- */
const pad = n => String(n).padStart(2, '0');
const d0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const diffDays = (a, b) => Math.round((d0(b) - d0(a)) / 86400000);
const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

function cycleBounds(date, startDay) {
  const y = date.getFullYear(), m = date.getMonth(), day = date.getDate();
  let sy = y, sm = m;
  if (day < startDay) { sm = m - 1; if (sm < 0) { sm = 11; sy--; } }
  const start = new Date(sy, sm, Math.min(startDay, daysInMonth(sy, sm)));
  let ny = sy, nm = sm + 1;
  if (nm > 11) { nm = 0; ny++; }
  const next = new Date(ny, nm, Math.min(startDay, daysInMonth(ny, nm)));
  const end = new Date(next); end.setDate(end.getDate() - 1);
  return { start, end };
}

/* ---------------- 信封 ---------------- */
const envs = () => S.settings.envelopes;
const spends = () => envs().filter(e => e.kind === 'spend');
const savingEnv = () => envs().find(e => e.kind === 'saving');
const isTrack = () => !!(S && S.settings && S.settings.mode === 'track');

function newEnv(name) {
  return {
    id: 'e' + Date.now().toString(36),
    name: name || '新信封',
    color: PALETTE[envs().length % PALETTE.length],
    kind: 'spend',
  };
}

/* ---------------- 周期 ---------------- */
function periodOf(startDate) {
  const st = S.settings;
  if (st.cycleMode === 'interval') {
    const len = Math.max(1, Number(st.intervalDays) || 7);
    return { start: iso(startDate), end: iso(addDays(startDate, len - 1)) };
  }
  const b = cycleBounds(startDate, st.startDay);
  return { start: iso(b.start), end: iso(b.end) };
}

function buildCycle(startDate, makeCurrent) {
  const c = ensureCycle(periodOf(startDate));
  if (makeCurrent) { S.currentCycleId = c.id; save(); }
  return c;
}

/* 找到或新建覆盖 p.start .. p.end 的一期。新一期的默认分配沿用上一期改过的值。 */
function ensureCycle(p) {
  let c = Object.values(S.cycles).find(x => x.start === p.start);
  if (!c) {
    const st = S.settings;
    const cur = st.incomeCurrency;
    const inc = Number(st.income) || 0;
    const rate = st.rates[cur] || 1;
    const incBase = round2(inc * rate);
    const past = Object.values(S.cycles).filter(x => x.end < p.start).sort((a, b) => a.end.localeCompare(b.end));
    const prev = past.length ? past[past.length - 1] : null;
    const last = (prev && prev.alloc) ? prev.alloc : (st.lastAllocBase || {});
    const alloc = {};
    const spList = envs().filter(e => e.kind === 'spend');
    const savingAmt = round2(incBase * 0.35);
    const restAmt = Math.max(0, round2(incBase - savingAmt));
    const each = spList.length ? Math.floor((restAmt / spList.length) * 100) / 100 : 0;
    let given = 0;
    envs().forEach(e => {
      if (last[e.id] != null) { alloc[e.id] = last[e.id]; return; }
      if (e.kind === 'saving') { alloc[e.id] = savingAmt; return; }
      const idx = spList.indexOf(e);
      const v = idx === spList.length - 1 ? round2(restAmt - given) : each;
      alloc[e.id] = v;
      given = round2(given + v);
    });
    c = {
      id: 'c' + p.start, start: p.start, end: p.end,
      income: inc, incomeCurrency: cur, incomeRate: rate,
      incomeBase: incBase, alloc, confirmed: false,
    };
    S.cycles[c.id] = c;
  }
  return c;
}

function findCycleContaining(date) {
  const t = iso(date);
  return Object.values(S.cycles).find(c => c.start <= t && c.end >= t) || null;
}

function currentCycle() {
  const today = new Date(), t = iso(today);
  let cy = (S.currentCycleId && S.cycles[S.currentCycleId]) || null;
  if (!cy) cy = findCycleContaining(today);
  if (!cy) cy = buildCycle(today, true);
  let guard = 0;
  while (cy.end < t && guard++ < 400) {
    cy = buildCycle(addDays(new Date(cy.end + 'T00:00:00'), 1), true);
  }
  return cy;
}

function cycleOf(isoDateTime) {
  const d = new Date(isoDateTime);
  return findCycleContaining(d) || buildCycle(d, false);
}

function startNewCycleNow() {
  const now = new Date();
  const t = iso(now);
  const cur = currentCycle();
  if (cur.start === t) { toast('本期就是今天开始的'); return; }
  const oldEnd = cur.end;
  const prevEnd = iso(addDays(now, -1));
  if (prevEnd >= cur.start) cur.end = prevEnd;
  if (periodOf(now).start === t) {
    buildCycle(now, true);
  } else {
    /* 月度模式：今天开新一期，先到原定结束日；结束后的下一期仍按到账日滚动 */
    const c = ensureCycle({ start: t, end: oldEnd >= t ? oldEnd : t });
    S.currentCycleId = c.id;
    save();
  }
  toast('新的一期开始了');
  render(true);
}

/* ---------------- 派生 ---------------- */
function envTotals(cy) {
  const acc = {};
  envs().forEach(e => acc[e.id] = { spent: 0, inn: 0, out: 0 });
  S.txs.filter(t => t.cycle === cy.id).forEach(t => {
    if (t.type === 'exp' && acc[t.env]) acc[t.env].spent += t.base;
    if (t.type === 'xfer') {
      if (acc[t.from]) acc[t.from].out += t.base;
      if (acc[t.to]) acc[t.to].inn += t.base;
    }
  });
  return envs().map(e => {
    const a = acc[e.id], budget = Number(cy.alloc[e.id]) || 0;
    return { ...e, budget, spent: a.spent, inn: a.inn, out: a.out,
      remaining: budget - a.spent + a.inn - a.out };
  });
}

function summary(cy) {
  const list = envTotals(cy);
  const sp = list.filter(e => e.kind === 'spend');
  const budgetTotal = sp.reduce((s, e) => s + e.budget, 0);
  const spentTotal = sp.reduce((s, e) => s + e.spent, 0);
  const remainTotal = sp.reduce((s, e) => s + e.remaining, 0);

  const today = new Date();
  const end = new Date(cy.end + 'T23:59:59');
  const daysLeft = Math.max(1, diffDays(today, end) + 1);
  const totalDays = Math.max(1, diffDays(new Date(cy.start + 'T00:00:00'), end) + 1);
  const dayIndex = Math.min(totalDays, Math.max(1, diffDays(new Date(cy.start + 'T00:00:00'), today) + 1));

  return {
    envs: list, budgetTotal, spentTotal, remainTotal,
    usedPct: budgetTotal > 0 ? Math.min(100, (spentTotal / budgetTotal) * 100) : 0,
    todayAllowance: Math.max(0, remainTotal / daysLeft),
    daysLeft, dayIndex, totalDays,
  };
}

/* ---------------- 视图 ---------------- */
const app = document.getElementById('app');
let route = 'home';
let currentView = '';
let lastAllow = null;
let txFilter = 'all';

function textScaleValue() {
  const v = S && S.settings ? Number(S.settings.textScale) : 1;
  return [1, 1.5, 2].indexOf(v) !== -1 ? v : 1;
}
function applyTextScale() {
  const scale = textScaleValue();
  const root = typeof document !== 'undefined' && document.documentElement;
  if (!root) return;
  if (root.style) root.style.fontSize = (scale * 100) + '%';
  if (root.dataset) root.dataset.textScale = String(scale);
}

/* 默认信封在三种语言下的名字；自定义信封不动 */
const DEFAULT_ENV_NAMES = {
  saving:  { 'zh-Hans': '存款',     'zh-Hant': '存款',     en: 'Savings' },
  food:    { 'zh-Hans': '吃饭',     'zh-Hant': '吃飯',     en: 'Food' },
  grocery: { 'zh-Hans': '买菜日用', 'zh-Hant': '買菜日用', en: 'Groceries' },
  transit: { 'zh-Hans': '交通订阅', 'zh-Hant': '交通訂閱', en: 'Transport' },
};
function localizeEnvNames(lang) {
  const key = lang === 'en' ? 'en' : lang === 'zh-Hant' ? 'zh-Hant' : 'zh-Hans';
  let changed = false;
  envs().forEach(e => {
    const table = DEFAULT_ENV_NAMES[e.id];
    if (!table) return;
    const variants = Object.keys(table).map(k => table[k]);
    if (variants.indexOf(e.name) !== -1 && e.name !== table[key]) {
      e.name = table[key];
      changed = true;
    }
  });
  return changed;
}

function render(animate) {
  /* Safari 点击按钮不会聚焦它：2s 内刚点的元素作为本轮重绘的焦点归属。 */
  const previous = openerElement(2000);
  const returnKey = route === currentView && previous && typeof app.contains === 'function' && app.contains(previous)
    ? focusKey(previous) : '';
  applyTextScale();
  if (!S) return renderSetup();
  if (typeof I18n !== 'undefined') {
    I18n.set(S.settings.lang || 'zh-Hans');
    if (localizeEnvNames(S.settings.lang)) save();
  }
  showTabbar(true);
  if (route === 'settings') {
    renderSettings();
  } else if (route === 'txs') {
    renderTxs();
  } else if (route === 'review') {
    renderReview();
  } else {
    const cy = currentCycle();
    app.innerHTML = viewHome(cy, summary(cy));
    bindHome(cy);
  }
  setTab(route);
  if (animate && route !== currentView) {
    app.classList.remove('enter');
    void app.offsetWidth;
    app.classList.add('enter');
  }
  currentView = route;
  if (typeof I18n !== 'undefined') I18n.apply(document.documentElement);
  enhanceSelects();
  if (returnKey) {
    let target = null;
    try { target = document.querySelector(returnKey); } catch (e) {}
    if (!target && returnKey[0] === '#') target = document.getElementById(returnKey.slice(1));
    if (target && target.focus) target.focus({ preventScroll: true });
  }
}

/* 让整行都能打开原生下拉（箭头去掉后只有文字可点，容易误以为不可选） */
function enhanceSelects() {
  document.querySelectorAll('.row-select').forEach(row => {
    const s = row.querySelector('select');
    if (!s || row.dataset.enh) return;
    row.dataset.enh = '1';
    row.addEventListener('click', e => {
      if (e.target === s) return;
      try { if (s.showPicker) s.showPicker(); else s.focus(); } catch (err) {}
    });
  });
}

function showTabbar(v) {
  const t = document.getElementById('tabbar');
  if (t) t.style.display = v ? '' : 'none';
}
function setTab(t) {
  document.querySelectorAll('#tabbar button').forEach(b => {
    const on = b.dataset.tab === t;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}

function viewTop() {
  const name = S.settings.userId || '朋友';
  return `<div class="top">
    <div>
      <div class="brand">${escapeHtml(S.settings.appName)}</div>
      <div class="greet">你好，${escapeHtml(name)}</div>
    </div>
    <button type="button" class="chip scan-open" id="scan-open" aria-label="截图记账">截图记账</button>
  </div>`;
}

function viewHome(cy, sum) {
  const stale = staleDays();
  const autoFailed = !!(S.settings.rateError && S.settings.autoRate);
  const autoHealthy = !!(S.settings.autoRate && S.settings.rateMeta && !S.settings.rateError);
  const needCheck = !autoHealthy && stale >= RATE_CHECK_DAYS;
  const staleTip = autoFailed
    ? `<div class="banner"><div>自动汇率取不到，沿用上次（${escapeHtml(rateMetaText())}）。</div><button id="check-rates">核对</button></div>`
    : needCheck
      ? `<div class="banner"><div>汇率已 ${stale} 天没核对，换算可能偏了。</div><button id="check-rates">核对</button></div>`
      : '';

  const banner = cy.confirmed ? '' : `
    <div class="banner">
      <div>本期生活费到账了吗？<br><b>${fmt(cy.income, cy.incomeCurrency)}</b>${cy.incomeCurrency !== SP() ? ` ≈ ${M(cy.incomeBase)}` : ''}</div>
      <button id="confirm-cycle">确认</button>
    </div>`;

  const track = isTrack();
  const activeDays = (() => {
    const set = new Set();
    S.txs.filter(t => t.type === 'exp' && t.cycle === cy.id).forEach(t => set.add(iso(new Date(t.at))));
    return set.size;
  })();

  const rows = sum.envs.map(e => {
    const saving = e.kind === 'saving';
    if (track) {
      if (saving && !e.spent) return '';
      const share = sum.spentTotal > 0 ? Math.round((e.spent / sum.spentTotal) * 100) : 0;
      return `<div class="env">
        <div class="env-head">
          <div class="env-name"><span class="dot" style="background:${e.color}"></span>${escapeHtml(e.name)}</div>
          <div class="env-left">${M(e.spent)}<small>${share}%</small></div>
        </div>
        <div class="env-bar"><i style="width:${share}%;background:${e.color}"></i></div>
      </div>`;
    }
    const pct = e.budget > 0 ? Math.min(100, (Math.max(0, e.spent) / e.budget) * 100) : 0;
    const over = e.remaining < 0;
    return `<div class="env ${over ? 'over' : ''} ${saving ? 'saving' : ''}">
      <div class="env-head">
        <div class="env-name"><span class="dot" style="background:${e.color}"></span>${escapeHtml(e.name)}</div>
        <div class="env-left">${saving
          ? (cy.confirmed ? '✅ 已划走' : '待划走')
          : `${over ? '超支' : '剩'} ${M(Math.abs(e.remaining))}<small>/ ${M(e.budget)}</small>`}</div>
      </div>
      <div class="env-bar"><i style="width:${pct}%;background:${over ? 'var(--red)' : e.color}"></i></div>
      <div class="env-foot">
        <span>已用 ${M(e.spent)}</span>
        <span>${saving ? '不计入消费' : `日均 ${M(e.remaining / sum.daysLeft)}`}</span>
      </div>
    </div>`;
  }).join('');

  const hero = track
    ? `<div class="hero">
        <div class="hero-label">本期已花</div>
        <div class="hero-amount"><span class="cur">${CURS[SP()].sym}</span><span id="allow">0</span></div>
        <div class="hero-sub">第 ${sum.dayIndex} 天 / 共 ${sum.totalDays} 天 · 日均 ${M(sum.spentTotal / Math.max(1, sum.dayIndex))}</div>
        <div class="hero-sub" style="margin-top:8px">记账 ${activeDays} 天 · ${S.txs.filter(t => t.type === 'exp' && t.cycle === cy.id).length} 笔</div>
        ${staleTip}
        ${banner}
      </div>`
    : `<div class="hero">
        <div class="hero-label">今天还能花</div>
        <div class="hero-amount"><span class="cur">${CURS[SP()].sym}</span><span id="allow">0</span></div>
        <div class="hero-sub">本期第 ${sum.dayIndex} 天 / 共 ${sum.totalDays} 天 · 剩 ${sum.daysLeft} 天</div>
        <div class="meter"><i style="width:${sum.usedPct}%"></i></div>
        <div class="hero-sub" style="margin-top:10px">已用 ${M(sum.spentTotal)} / ${M(sum.budgetTotal)}（${Math.round(sum.usedPct)}%）</div>
        ${staleTip}
        ${banner}
      </div>`;

  return `
    ${viewTop()}
    ${hero}

    <div class="section-title">${track ? '分类' : '信封'}</div>
    <div class="card">${rows}</div>

    ${(() => {
      const due = recDue(cy);
      if (!due.length) return '';
      const total = due.reduce((s, r) => s + toBase(r.amount, r.currency || SP()), 0);
      return `<div class="card" style="padding-top:0;padding-bottom:0">
        <button class="link-row" id="rec-open" style="border-top:0">固定支出 ${due.length} 笔待确认 · ${M(total)}</button>
      </div>`;
    })()}

    ${(() => {
      const pc = prevCycleOf(cy);
      return pc ? `<div class="card" style="padding-top:0;padding-bottom:0">
        <button class="link-row" id="open-review">上期复盘 · ${pc.start.slice(5)} → ${pc.end.slice(5)}</button>
      </div>` : '';
    })()}

    ${S.txs.length === 0 ? viewFirstRun() : `
    <div class="section-title">本期走势</div>
    ${viewChart(cy)}
    ${viewCats(sum)}

    <div class="section-title">最近</div>
    ${viewRecent()}`}

    <button class="fab" id="open-sheet">＋ 记一笔</button>
  `;
}

function viewFirstRun() {
  return `<div class="card first-run">
    <svg class="fr-ring" viewBox="0 0 512 512" aria-hidden="true">
      <circle cx="256" cy="256" r="134"/>
      <circle class="fr-core" cx="256" cy="256" r="30"/>
    </svg>
    <div class="fr-title">还没有记录</div>
    <div class="fr-sub">记下第一笔，这里会出现走势和占比。</div>
    <div class="fr-tip">一天 2–3 笔就够，不用追求全记。</div>
  </div>`;
}

function staleDays() {
  const d = new Date(S.settings.ratesUpdated + 'T00:00:00');
  if (isNaN(d)) return 0;
  return Math.max(0, diffDays(d, new Date()));
}

function viewChart(cy) {
  const start = new Date(cy.start + 'T00:00:00');
  const end = new Date(cy.end + 'T00:00:00');
  const today = new Date();
  const per = {};
  S.txs.filter(t => t.type === 'exp' && t.cycle === cy.id).forEach(t => {
    const k = iso(new Date(t.at));
    per[k] = (per[k] || 0) + t.base;
  });

  const pts = [];
  let cursor = new Date(start), guard = 0;
  while (cursor <= end && cursor <= today && guard++ < 400) {
    const k = iso(cursor);
    pts.push({ d: k, v: fromBase(per[k] || 0, SP()) });
    cursor = addDays(cursor, 1);
  }
  if (pts.length < 2) {
    return `<div class="card chart-card"><div class="chart-empty">记满两天，这里会出现趋势</div></div>`;
  }

  const W = 320, H = 96, P = 8;
  const max = Math.max(...pts.map(p => p.v), 1);
  const xy = pts.map((p, i) => [
    P + i * (W - 2 * P) / (pts.length - 1),
    H - P - (p.v / max) * (H - 2 * P),
  ]);
  const line = xy.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const area = `M${xy[0][0].toFixed(1)},${H - P} ` +
    xy.map(p => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ') +
    ` L${xy[xy.length - 1][0].toFixed(1)},${H - P} Z`;

  const total = pts.reduce((s, p) => s + p.v, 0);
  const avg = total / pts.length;
  const peak = pts.reduce((a, b) => (b.v > a.v ? b : a), pts[0]);
  const gid = 'g' + cy.id.replace(/[^a-z0-9]/gi, '');

  return `<div class="card chart-card">
    <div class="chart-head">
      <b>每日花费</b>
      <span>日均 ${fmt(avg, SP())} · 最高 ${fmt(peak.v, SP())}</span>
    </div>
    <div class="chart">
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="本期每日花费折线">
        <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#F26B21" stop-opacity=".28"/>
          <stop offset="100%" stop-color="#F26B21" stop-opacity="0"/>
        </linearGradient></defs>
        <path d="${area}" fill="url(#${gid})"/>
        <polyline class="line" points="${line}"/>
        ${xy.map((p, i) => pts[i].v > 0
          ? `<circle class="dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.4"/>` : '').join('')}
      </svg>
    </div>
    <div class="chart-head" style="padding-top:4px">
      <span>${pts[0].d.slice(5)}</span><span>${pts[pts.length - 1].d.slice(5)}</span>
    </div>
  </div>`;
}

function viewCats(sum) {
  const sp = sum.envs.filter(e => e.kind === 'spend');
  const total = sp.reduce((s, e) => s + e.spent, 0);
  if (total <= 0) return `<div class="card"><div class="chart-empty">还没有支出</div></div>`;
  return `<div class="card">
    <div class="chart-head"><b>钱花在哪</b><span>共 ${M(total)}</span></div>
    ${sp.map(e => {
      const pct = Math.round((e.spent / total) * 100);
      return `<div class="cat">
        <span class="name">${escapeHtml(e.name)}</span>
        <span class="bar"><i style="width:${pct}%;background:${e.color}"></i></span>
        <span class="val">${pct}% · ${M(e.spent)}</span>
      </div>`;
    }).join('')}
  </div>`;
}

function viewRecent() {
  const list = [...S.txs].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  if (!list.length) return `<div class="empty">还没有记录。点下面的按钮记第一笔。</div>`;
  return list.map(t => {
    const env = envs().find(e => e.id === (t.type === 'xfer' ? t.to : t.env));
    const d = new Date(t.at);
    const foreign = t.type === 'exp' && t.currency && t.currency !== SP();
    return `<button class="tx" data-recent="${t.id}">
      <div class="tx-main">
        <div class="tx-note">${t.note ? escapeHtml(t.note) : escapeHtml(env ? env.name : '记录')}</div>
        <div class="meta">${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())} · ${escapeHtml(env ? env.name : '')}${foreign ? ` · ≈ ${M(t.base)}` : ''}</div>
      </div>
      <div class="amt ${t.type === 'xfer' ? 'xfer' : ''}">${t.type === 'xfer' ? '→' : '-'}${fmt(t.amount, t.currency || SP())}</div>
    </button>`;
  }).join('');
}

function bindHome(cy) {
  const s = summary(cy);
  const target = fromBase(isTrack() ? s.spentTotal : s.todayAllowance, SP());
  animateNumber(document.getElementById('allow'), target);
  const c = document.getElementById('confirm-cycle');
  if (c) c.onclick = () => { cy.confirmed = true; save(); toast('本期开始记账'); render(false); };
  const g = document.getElementById('check-rates');
  if (g) g.onclick = openRateSheet;
  document.getElementById('open-sheet').onclick = () => openSheet();
  bindScanEntry();
  const ro = document.getElementById('rec-open');
  if (ro) ro.onclick = openRecConfirm;
  const rv = document.getElementById('open-review');
  if (rv) rv.onclick = () => { route = 'review'; render(true); };
  app.querySelectorAll('[data-recent]').forEach(b => {
    b.onclick = () => {
      const t = S.txs.find(x => x.id === b.dataset.recent);
      if (t) openSheet(t);
    };
  });
}

/* ---------------- 记一笔 ---------------- */
let draft = { id: null, env: null, raw: '0', cur: 'HKD' };
let lastFocus = null;
let lastFocusKey = '';
let lastActivated = null;
let lastActivatedAt = 0;
/* Safari/iOS 点击按钮不会把焦点放到按钮上（document.activeElement 仍是 body）。
   捕获阶段记下刚点的可交互元素，弹层关闭时仍能把焦点还给“触发按钮”。 */
document.addEventListener('click', e => {
  const t = e.target && e.target.closest
    ? e.target.closest('button, a[href], input, select, textarea, [role="button"]') : null;
  if (t) { lastActivated = t; lastActivatedAt = Date.now(); }
}, true);
function openerElement(maxAgeMs) {
  const a = document.activeElement;
  if (a && a !== document.body && a !== document.documentElement) return a;
  if (maxAgeMs != null && Date.now() - lastActivatedAt > maxAgeMs) return a;
  return lastActivated && lastActivated.isConnected ? lastActivated : a;
}

const sheet = document.getElementById('sheet');
const sheetAmount = document.getElementById('sheet-amount');
const sheetHint = document.getElementById('sheet-hint');
const sheetCur = document.getElementById('sheet-cur');
const envPick = document.getElementById('env-pick');
const curPick = document.getElementById('cur-pick');
const noteInput = document.getElementById('note');
const saveBtn = document.getElementById('save-tx');

const modalOpeners = new WeakMap();
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function activeSheetBox() {
  const list = document.querySelectorAll('.sheet.open');
  return list.length ? list[list.length - 1] : null;
}
function modalFocusables(box) {
  return Array.from(box.querySelectorAll(FOCUSABLE)).filter(el => el.getClientRects().length > 0);
}
function cssEsc(v) {
  return String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}
function focusKey(el) {
  if (!el || el === document.body) return '';
  if (el.id) return '#' + el.id;
  const d = el.dataset || {};
  if (d.rec) return `[data-rec="${cssEsc(d.rec)}"]`;
  if (d.recent) return `[data-recent="${cssEsc(d.recent)}"]`;
  if (d.tx) return `[data-tx="${cssEsc(d.tx)}"]`;
  if (d.mode) return `[data-mode="${cssEsc(d.mode)}"]`;
  if (d.lang) return `[data-lang="${cssEsc(d.lang)}"]`;
  if (d.textScale) return `[data-text-scale="${cssEsc(d.textScale)}"]`;
  if (d.c) {
    const seg = el.closest && el.closest('.seg');
    if (seg && seg.id) return `#${cssEsc(seg.id)} [data-c="${cssEsc(d.c)}"]`;
  }
  if (d.settingsPane) return `[data-settings-pane="${cssEsc(d.settingsPane)}"]`;
  return '';
}
function focusAfterViewChange(key) {
  let target = null;
  if (key) { try { target = document.querySelector(key); } catch (e) {} }
  if (!target && key && key[0] === '#') target = document.getElementById(key.slice(1));
  if (!target) target = document.getElementById(route === 'settings' ? 'settings-back' : 'open-sheet');
  if (!target) target = document.querySelector(`#tabbar button[data-tab="${route}"]`);
  if (target && target.focus) target.focus({ preventScroll: true });
}
function localizeSubtree(root) {
  if (typeof I18n !== 'undefined' && S) { I18n.set(S.settings.lang); I18n.apply(root); }
}
function syncModalBackground() {
  const open = !!activeSheetBox();
  [app, document.getElementById('tabbar')].forEach(el => {
    if (!el) return;
    if (open) { el.setAttribute('inert', ''); el.setAttribute('aria-hidden', 'true'); }
    else {
      if (el.removeAttribute) { el.removeAttribute('inert'); el.removeAttribute('aria-hidden'); }
    }
  });
}
function showDynamicSheet(box, initialSelector) {
  const openerEl = openerElement();
  modalOpeners.set(box, { el: openerEl, key: focusKey(openerEl) });
  box.setAttribute('aria-hidden', 'false');
  box.classList.add('open');
  syncModalBackground();
  localizeSubtree(box);
  const target = (initialSelector && box.querySelector(initialSelector)) || modalFocusables(box)[0];
  if (target) target.focus({ preventScroll: true });
  else {
    const panel = box.querySelector('.sheet-panel');
    if (panel) { panel.setAttribute('tabindex', '-1'); panel.focus({ preventScroll: true }); }
  }
}
function closeDynamicSheet(box) {
  if (!box || !box.classList.contains('open')) return;
  if (typeof box.__onClose === 'function') { try { box.__onClose(); } catch (e) {} }
  box.classList.remove('open');
  box.setAttribute('aria-hidden', 'true');
  syncModalBackground();
  const opener = modalOpeners.get(box);
  modalOpeners.delete(box);
  setTimeout(() => {
    if (box.parentNode) box.remove();
    if (activeSheetBox()) return;
    const active = document.activeElement;
    const movedElsewhere = active && active !== document.body && active !== document.documentElement
      && !box.contains(active) && (!opener || active !== opener.el);
    if (movedElsewhere) return;
    if (opener && opener.el && opener.el.isConnected && opener.el.focus) opener.el.focus({ preventScroll: true });
    else focusAfterViewChange(opener && opener.key);
  }, 160);
}
function trapSheetFocus(e, box) {
  const list = modalFocusables(box);
  if (!list.length) {
    e.preventDefault();
    const panel = box.querySelector('.sheet-panel');
    if (panel) { panel.setAttribute('tabindex', '-1'); panel.focus({ preventScroll: true }); }
    return;
  }
  const first = list[0], last = list[list.length - 1], active = document.activeElement;
  if (e.shiftKey && (active === first || !box.contains(active))) {
    e.preventDefault();
    last.focus({ preventScroll: true });
  } else if (!e.shiftKey && (active === last || !box.contains(active))) {
    e.preventDefault();
    first.focus({ preventScroll: true });
  }
}

function openSheet(tx) {
  if (tx) {
    draft = { id: tx.id, env: tx.env, raw: String(tx.amount), cur: tx.currency || SP() };
    noteInput.value = tx.note || '';
  } else {
    const list = spends();
    draft = { id: null, env: list[0] ? list[0].id : null, raw: '0', cur: SP() };
    noteInput.value = '';
  }
  lastFocus = openerElement();
  lastFocusKey = focusKey(lastFocus);
  paintSheet();
  localizeSubtree(document.body);
  sheet.classList.add('open');
  sheet.setAttribute('aria-hidden', 'false');
  syncModalBackground();
  const first = envPick.querySelector('button');
  if (first) first.focus({ preventScroll: true });
}
function closeSheet() {
  sheet.classList.remove('open');
  sheet.setAttribute('aria-hidden', 'true');
  syncModalBackground();
  if (lastFocus && lastFocus.isConnected && lastFocus.focus) lastFocus.focus({ preventScroll: true });
}
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
document.getElementById('sheet-cancel').onclick = closeSheet;

/* iOS 手感：下拉关闭 */
const sheetPanel = sheet.querySelector('.sheet-panel');
let dragStartY = null, dragDy = 0;
if (sheetPanel) {
  sheetPanel.addEventListener('touchstart', e => {
    if (e.target && e.target.closest && e.target.closest('input,button')) return;
    dragStartY = e.touches[0].clientY; dragDy = 0;
    sheetPanel.style.transition = 'none';
  }, { passive: true });
  sheetPanel.addEventListener('touchmove', e => {
    if (dragStartY == null) return;
    dragDy = Math.max(0, e.touches[0].clientY - dragStartY);
    sheetPanel.style.transform = `translateY(${dragDy}px)`;
  }, { passive: true });
  sheetPanel.addEventListener('touchend', () => {
    if (dragStartY == null) return;
    sheetPanel.style.transition = '';
    sheetPanel.style.transform = '';
    const shouldClose = dragDy > 110;
    dragStartY = null;
    if (shouldClose) closeSheet();
  });
}

/* 核对汇率：每 3 天提醒一次，手动确认 */
function openRateSheet() {
  const old = document.getElementById('rate-sheet');
  if (old) old.remove();

  const box = document.createElement('div');
  box.id = 'rate-sheet';
  box.className = 'sheet';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `<div class="sheet-panel" role="dialog" aria-modal="true" aria-label="核对汇率">
    <div class="grabber"></div>
    <h3 style="margin:0 0 4px;font-size:1.125rem">核对汇率</h3>
    <p class="hint" style="text-align:left;margin:0 0 16px">我连不了外网查实时汇率。手机上看一眼，改这两个数就行；没变就点下面。</p>
    <div class="row"><label>1 人民币 =</label><span class="pair"><input id="rs-cny" data-rate="CNY" type="number" inputmode="decimal" step="0.0001" value="${round4(S.settings.rates.CNY / S.settings.rates[SP()])}" aria-label="汇率"><em>${CURS[SP()].name}</em></span></div>
    <div class="row"><label>1 美元 =</label><span class="pair"><input id="rs-usd" data-rate="USD" type="number" inputmode="decimal" step="0.0001" value="${round4(S.settings.rates.USD / S.settings.rates[SP()])}" aria-label="汇率"><em>${CURS[SP()].name}</em></span></div>
    <button class="primary" id="rs-save" style="margin-top:16px">保存并标记已核对</button>
    <button class="ghost" id="rs-auto" style="margin-top:8px">自动获取最新汇率</button>
    <button class="ghost" id="rs-same" style="margin-top:8px">没变，只标记已核对</button>
  </div>`;
  document.body.appendChild(box);

  const close = () => closeDynamicSheet(box);
  box.addEventListener('click', e => { if (e.target === box) close(); });

  document.getElementById('rs-save').onclick = () => {
    readRateInputs(S.settings.rates, SP(), box);
    S.settings.ratesUpdated = iso(new Date());
    save(); close(); toast('汇率已核对'); render(false);
  };
  document.getElementById('rs-same').onclick = () => {
    S.settings.ratesUpdated = iso(new Date());
    save(); close(); toast('已标记核对'); render(false);
  };
  document.getElementById('rs-auto').onclick = () => {
    toast('正在获取…');
    fetchRates().then(r => {
      const a = document.getElementById('rs-cny'), b = document.getElementById('rs-usd');
      if (r.ok && a && b) {
        a.value = round4(S.settings.rates.CNY / S.settings.rates[SP()]);
        b.value = round4(S.settings.rates.USD / S.settings.rates[SP()]);
        toast('已获取：' + r.source);
      } else {
        toast('获取失败，手动填吧');
      }
    });
  };

  showDynamicSheet(box, '#rs-cny');
}
window.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return;
  const box = activeSheetBox();
  if (!box) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (box === sheet) closeSheet(); else closeDynamicSheet(box);
  } else if (e.key === 'Tab') {
    trapSheetFocus(e, box);
  }
});

function paintSheet() {
  const prev = openerElement();
  const keepCur = prev && prev.dataset ? prev.dataset.cur : undefined;
  const keepEnv = prev && prev.dataset ? prev.dataset.env : undefined;
  const keepQ = prev && prev.dataset ? prev.dataset.q : undefined;
  curPick.innerHTML = Object.keys(CURS).map(k =>
    `<button data-cur="${k}" aria-pressed="${draft.cur === k}" class="${draft.cur === k ? 'on' : ''}">${CURS[k].sym}</button>`).join('');
  curPick.querySelectorAll('button').forEach(b => b.onclick = () => { draft.cur = b.dataset.cur; paintSheet(); });

  envPick.innerHTML = spends().map(e =>
    `<button data-env="${e.id}" aria-pressed="${draft.env === e.id}" class="${draft.env === e.id ? 'on' : ''}">${escapeHtml(e.name)}</button>`).join('');
  envPick.querySelectorAll('button').forEach(b => b.onclick = () => { draft.env = b.dataset.env; paintSheet(); });

  sheetCur.textContent = CURS[draft.cur].sym;
  sheetAmount.textContent = draft.raw;

  const v = parseFloat(draft.raw) || 0;
  const base = toBase(v, draft.cur);
  saveBtn.disabled = !(v > 0 && draft.env);

  const againBtn = document.getElementById('save-again');
  const delBtn = document.getElementById('del-tx');
  if (againBtn) againBtn.style.display = draft.id ? 'none' : '';
  if (delBtn) delBtn.style.display = draft.id ? '' : 'none';

  const quick = document.getElementById('quick-amt');
  if (quick) {
    const last = [...S.txs].reverse().find(t => t.type === 'exp');
    let html = [20, 50, 100].map(n => `<button data-q="${n}">${n}</button>`).join('');
    if (last && last.amount) html += `<button data-q="${last.amount}">上次 ${last.amount}</button>`;
    quick.innerHTML = html;
    quick.querySelectorAll('button').forEach(b => b.onclick = () => {
      draft.raw = String(b.dataset.q);
      paintSheet();
    });
  }
  if (keepCur !== undefined || keepEnv !== undefined || keepQ !== undefined) {
    const restore = (root, key, value) => {
      if (value === undefined) return false;
      const target = Array.from(root.querySelectorAll('button')).find(b => b.dataset[key] === value);
      if (!target) return false;
      target.focus({ preventScroll: true });
      return true;
    };
    restore(curPick, 'cur', keepCur) || restore(envPick, 'env', keepEnv) || restore(quick, 'q', keepQ);
  }

  const cy = currentCycle(), sum = summary(cy);
  const env = sum.envs.find(e => e.id === draft.env);
  if (!env) { sheetHint.textContent = '先在设置里加一个信封'; localizeSubtree(sheet); return; }
  let leftBase = env.remaining - base;
  if (draft.id) {
    const orig = S.txs.find(x => x.id === draft.id);
    if (orig) leftBase += orig.base;
  }
  leftBase = Math.max(0, leftBase);
  const conv = draft.cur !== SP() ? `（≈ ${M(base)}）· ` : '';
  sheetHint.textContent = `${conv}${draft.id ? '改完之后' : '这笔之后'}，${env.name}剩 ${M(leftBase)}`;
  localizeSubtree(sheet);
}

/* ---------------- 截图记账（本机 OCR → 核对 → 入账） ---------------- */
let tesseractLoader = null;
let activeScanWorker = null;
let scanRun = 0;
/* v44：一次识别成功后把 worker 留一会儿（120s），下一次截图不用重新初始化/编译 WASM。
   取消 / 失败 / 闲置到期都会 terminate，不长期占手机内存。 */
let cachedScanWorker = null;
let scanWorkerIdleTimer = null;
const SCAN_WORKER_IDLE_MS = 120000;

function bindScanEntry() {
  const b = document.getElementById('scan-open');
  if (b) b.onclick = chooseScanMode;
}
function chooseScanFiles() {
  if (document.querySelector('#scan-sheet.open')) return;
  const f = document.getElementById('scan-file');
  if (!f) return;
  f.value = '';
  f.click();
}
/* v45：点「截图记账」先选识别方式：本机 OCR，或粘贴 iPhone 快捷指令（实况文本）提取的文字。 */
function chooseScanMode() {
  if (document.querySelector('#scan-sheet.open, #scan-choose-sheet.open, #scan-paste-sheet.open')) return;
  const old = document.getElementById('scan-choose-sheet');
  if (old) old.remove();
  const box = document.createElement('div');
  box.id = 'scan-choose-sheet';
  box.className = 'sheet';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `<div class="sheet-panel scan-panel" role="dialog" aria-modal="true" aria-label="截图记账">
    <div class="grabber"></div>
    <div class="scan-head">
      <button type="button" class="scan-cancel" id="scan-choose-cancel">取消</button>
      <h2 class="scan-title">截图记账</h2>
    </div>
    <div class="scan-body">
      <button type="button" class="primary" id="scan-choose-files">选择截图 · 本机识别</button>
      <p class="footnote">在本机识别，首次需下载约 8MB 识别引擎。</p>
      <button type="button" class="ghost" id="scan-choose-paste">粘贴苹果识别文字</button>
      <p class="footnote">用 iPhone「快捷指令」的实况文本从截图提取文字，不下载 OCR 引擎；需先运行一次快捷指令。</p>
    </div>
  </div>`;
  document.body.appendChild(box);
  box.querySelector('#scan-choose-cancel').onclick = () => closeDynamicSheet(box);
  box.querySelector('#scan-choose-files').onclick = () => { closeDynamicSheet(box); chooseScanFiles(); };
  box.querySelector('#scan-choose-paste').onclick = () => {
    const opener = modalOpeners.get(box);
    closeDynamicSheet(box);
    openPasteSheet(opener);
  };
  showDynamicSheet(box, '#scan-choose-files');
}
function openPasteSheet(openerRecord) {
  const old = document.getElementById('scan-paste-sheet');
  if (old) old.remove();
  const box = document.createElement('div');
  box.id = 'scan-paste-sheet';
  box.className = 'sheet';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `<div class="sheet-panel scan-panel" role="dialog" aria-modal="true" aria-label="粘贴苹果识别文字">
    <div class="grabber"></div>
    <div class="scan-head">
      <button type="button" class="scan-cancel" id="scan-paste-cancel">取消</button>
      <h2 class="scan-title">粘贴苹果识别文字</h2>
    </div>
    <div class="scan-body" id="scan-paste-body">
      <p class="footnote">在 iPhone 上用「快捷指令」的「从图像中提取文本」读截图，复制文字后粘贴到这里。一次可以粘贴多张截图的文字。</p>
      <textarea id="scan-paste-text" class="scan-paste-input" rows="7" aria-label="在这里粘贴识别出的文字…" placeholder="在这里粘贴识别出的文字…"></textarea>
      <button type="button" class="ghost" id="scan-paste-clip">读取剪贴板</button>
      <p class="hint" id="scan-paste-msg" role="status"></p>
      <button type="button" class="primary" id="scan-paste-go">识别这些文字</button>
      <details class="scan-guide">
        <summary>怎么用 Siri / 快捷指令提取文字？</summary>
        <ol>
          <li>打开「快捷指令」→ 新建快捷指令，命名「Jar 识别」。</li>
          <li>添加「从图像中提取文本」；先选一张截图（或用「截屏」动作拍下当前屏幕）。</li>
          <li>添加「拷贝到剪贴板」，保存。</li>
          <li>对 Siri 说「运行 Jar 识别」，回到 Jar 点「读取剪贴板」。</li>
        </ol>
      </details>
    </div>
  </div>`;
  document.body.appendChild(box);
  const ta = box.querySelector('#scan-paste-text');
  const msg = box.querySelector('#scan-paste-msg');
  box.querySelector('#scan-paste-cancel').onclick = () => closeDynamicSheet(box);
  box.querySelector('#scan-paste-clip').onclick = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t && t.trim()) { ta.value = t; msg.textContent = ''; }
      else msg.textContent = I18n.t('剪贴板里没有文字');
    } catch (e) {
      msg.textContent = I18n.t('请长按输入框粘贴文字');
      ta.focus();
    }
  };
  box.querySelector('#scan-paste-go').onclick = () => {
    const text = ta.value || '';
    if (!text.trim()) { msg.textContent = I18n.t('请先粘贴识别出的文字'); ta.focus(); return; }
    let results = [];
    try { results = window.JarScan.parseWechatText(text, new Date()); } catch (e) { results = []; }
    const n = results.reduce((s, r) => s + (r.candidates ? r.candidates.length : 0), 0);
    if (!n) { msg.textContent = I18n.t('没有识别到完整的付款。请确认粘贴的是微信支付截图里的文字。'); return; }
    const opener = modalOpeners.get(box) || openerRecord;
    closeDynamicSheet(box);
    const review = createScanBox(opener);
    review.box.dataset.scanSource = 'paste';
    buildScanReview(review.box, results);
  };
  showDynamicSheet(box, '#scan-paste-clip');
  if (openerRecord) modalOpeners.set(box, openerRecord);
}
function loadTesseractScript() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tesseractLoader) {
    const load = src => new Promise((resolve, reject) => {
      const s = document.createElement('script');
      let settled = false;
      /* 以前只有 onerror、没有超时：脚本请求一直挂着就永远到不了后面的超时/重试。 */
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true; s.remove(); reject(new Error('引擎加载失败'));
      }, 20000);
      s.src = src;
      s.onload = () => { if (settled) return; settled = true; clearTimeout(timer); resolve(window.Tesseract); };
      s.onerror = () => { if (settled) return; settled = true; clearTimeout(timer); s.remove(); reject(new Error('引擎加载失败')); };
      document.head.appendChild(s);
    });
    let p = load('vendor/tesseract/tesseract.min.js');
    if (OCR_ALLOW_REMOTE) p = p.catch(() => load('https://unpkg.com/tesseract.js@7.0.0/dist/tesseract.min.js'));
    tesseractLoader = p.catch(err => { tesseractLoader = null; throw err; });
  }
  return tesseractLoader;
}
function setScanStatus(box, msg, value) {
  const s = box.querySelector('#scan-status');
  const p = box.querySelector('#scan-progress');
  if (s) s.textContent = msg;
  if (p) p.value = Math.max(0, Math.min(1, Number(value) || 0));
}
function startOcrAttempt(T, cfg, logger, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false, timer = null;
    const p = T.createWorker('chi_sim+eng', 1, {
      workerPath: cfg.workerPath, corePath: cfg.corePath, langPath: cfg.langPath,
      workerBlobURL: cfg.workerBlobURL !== false, logger,
    });
    timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('OCR_TIMEOUT')); } }, timeoutMs);
    p.then(w => {
      if (settled) { try { w.terminate(); } catch (e) {} return; }
      settled = true; clearTimeout(timer); resolve(w);
    }).catch(err => { if (!settled) { settled = true; clearTimeout(timer); reject(err); } });
  });
}
/* v44：同源与备用 CDN 不再「先苦等 45s 再试下一个」。先试同源；6s 还没好就同时开始备用源，
   哪个先成功用哪个；晚到的那个 worker 立刻 terminate。所有尝试都失败才 reject。 */
function raceOcrWorkers(T, configs, logger, staggerMs) {
  return new Promise((resolve, reject) => {
    let pending = 0, launched = 0, done = false, firstErr = null;
    const launch = cfg => {
      launched++; pending++;
      startOcrAttempt(T, cfg, logger, cfg.timeout).then(w => {
        pending--;
        if (done) { try { w.terminate(); } catch (e) {} return; }
        done = true; resolve(w);
      }).catch(err => {
        pending--; firstErr = firstErr || err;
        if (!done && pending === 0 && launched === configs.length) reject(firstErr);
      });
    };
    configs.forEach((cfg, i) => {
      if (i === 0) launch(cfg);
      else setTimeout(() => { if (!done) launch(cfg); }, i * (staggerMs || 6000));
    });
  });
}
function recognizeWithTimeout(worker, canvas, ms) {
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; reject(new Error('RECOGNIZE_TIMEOUT')); } }, ms);
    worker.recognize(canvas, {}, { blocks: true, text: true }).then(r => {
      if (done) return;
      done = true; clearTimeout(timer); resolve(r);
    }, err => {
      if (done) return;
      done = true; clearTimeout(timer); reject(err);
    });
  });
}
function loadScanImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读取失败')); };
    img.src = url;
  });
}
async function prepareScanImage(file) {
  const img = await loadScanImage(file);
  const scale = Math.min(1, 1600 / img.naturalWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = pixels.data;
  let sum = 0, n = 0;
  for (let p = 0; p < d.length; p += 4 * 23) { sum += d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114; n++; }
  const invert = sum / Math.max(1, n) < 128;
  for (let p = 0; p < d.length; p += 4) {
    let v = d[p] * 0.299 + d[p + 1] * 0.587 + d[p + 2] * 0.114;
    if (invert) v = 255 - v;
    v = v < 190 ? 0 : 255;
    d[p] = d[p + 1] = d[p + 2] = v;
    d[p + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}
function flattenOcrLines(data) {
  const out = [];
  (data.blocks || []).forEach(b => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(l => out.push({
    text: l.text || '', x: l.bbox.x0, y: l.bbox.y0, confidence: l.confidence || 0,
  }))));
  return out;
}
function createScanBox(openerRecord) {
  const old = document.getElementById('scan-sheet');
  if (old) old.remove();
  const box = document.createElement('div');
  const run = ++scanRun;
  box.id = 'scan-sheet';
  box.className = 'sheet';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `<div class="sheet-panel scan-panel" role="dialog" aria-modal="true" aria-label="截图记账">
    <div class="grabber"></div>
    <div class="scan-head">
      <button type="button" class="scan-cancel" id="scan-cancel">取消</button>
      <h2 class="scan-title">截图记账</h2>
    </div>
    <div class="scan-body" id="scan-body">
      <p class="scan-status" id="scan-status" role="status" aria-live="polite">准备识别…</p>
      <progress class="scan-progress" id="scan-progress" max="1" value="0"></progress>
      <p class="footnote">图片只在本机识别，不会上传；识别后还需要你点确认才会入账。</p>
      <p class="footnote">首次使用需下载识别引擎（约 8MB），之后会缓存，可离线使用。</p>
    </div>
  </div>`;
  document.body.appendChild(box);
  box.__onClose = () => {
    scanRun++;
    const w = activeScanWorker;
    activeScanWorker = null;
    if (w) { try { const p = w.terminate(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
  };
  box.querySelector('#scan-cancel').onclick = () => closeDynamicSheet(box);
  showDynamicSheet(box, '#scan-cancel');
  if (openerRecord) modalOpeners.set(box, openerRecord);
  return { box, run };
}
function scanDefaultEnv(note) {
  const list = spends();
  if (!list.length) return '';
  const text = String(note || '');
  const rules = [
    [/打车|滴滴|高德|地铁|公交|交通|车费|铁路|机票|加油/, 'transit'],
    [/饭|餐|咖啡|奶茶|外卖|食品|瑞幸|星巴克|麦当劳|肯德基|食堂/, 'food'],
    [/超市|便利店|买菜|菜场|日用|盒马|山姆|7-11|全家|罗森/, 'grocery'],
  ];
  for (const [re, id] of rules) {
    if (re.test(text) && list.some(e => e.id === id)) return id;
  }
  const counts = {};
  S.txs.forEach(t => { if (t.type === 'exp' && list.some(e => e.id === t.env)) counts[t.env] = (counts[t.env] || 0) + 1; });
  let best = list[0].id, bestN = -1;
  list.forEach(e => { const n = counts[e.id] || 0; if (n > bestN) { bestN = n; best = e.id; } });
  return best;
}
function scanDateTimeValue(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function bindScanRetry(box) {
  const retry = box.querySelector('#scan-retry');
  if (retry) retry.onclick = () => { closeDynamicSheet(box); chooseScanFiles(); };
}
function showScanProblem(box, message, retryFiles) {
  const T = s => (typeof I18n !== 'undefined' ? I18n.t(s) : s);
  const body = box.querySelector('#scan-body');
  body.innerHTML = `<div class="scan-problem"><h3>${T('识别没有完成')}</h3><p>${escapeHtml(message)}</p>
    ${retryFiles && retryFiles.length ? `<button type="button" class="primary" id="scan-retry-same">${T('重试')}</button>` : ''}
    <button type="button" class="ghost" id="scan-retry">${T('重新选择')}</button></div>`;
  const same = body.querySelector('#scan-retry-same');
  if (same) same.onclick = () => startScreenshotScan(retryFiles, modalOpeners.get(box));
  bindScanRetry(box);
}
function updateScanSaveLabel(box) {
  const T = s => (typeof I18n !== 'undefined' ? I18n.t(s) : s);
  const n = Array.from(box.querySelectorAll('[data-scan-use]')).filter(c => c.checked).length;
  const btn = box.querySelector('#scan-save');
  if (btn) { btn.textContent = `${T('入账所选')} (${n})`; btn.disabled = n === 0; }
}
function buildScanReview(box, results) {
  const T = s => (typeof I18n !== 'undefined' ? I18n.t(s) : s);
  const now = new Date();
  const refundSet = new Set();
  let withdrawals = 0, refunds = 0, incomplete = 0, merged = 0;
  results.forEach(r => {
    withdrawals += r.ignored.withdrawals || 0;
    refunds += r.ignored.refunds || 0;
    incomplete += r.incomplete || 0;
    merged += r.duplicatesMerged || 0;
    (r.refundAmounts || []).forEach(a => refundSet.add(Math.round(a * 100)));
  });
  const candidates = [];
  const seen = new Set();
  results.forEach(r => r.candidates.forEach(c => {
    if (c.timeKnown) {
      const k = Math.round(c.amount * 100) + '|' + Math.floor(c.at.getTime() / 60000);
      if (seen.has(k)) { merged++; return; }
      seen.add(k);
    }
    candidates.push({ ...c });
  }));
  const drafts = candidates.map(c => {
    const at = c.timeKnown ? new Date(c.at) : new Date(now);
    const same = S.txs.some(t => t.type === 'exp' && (t.currency || SP()) === 'CNY'
      && Math.abs(Number(t.amount) - c.amount) < 0.005
      && Math.abs(new Date(t.at).getTime() - at.getTime()) < (c.timeKnown ? 90000 : 86400000));
    const refundMatch = refundSet.has(Math.round(c.amount * 100));
    return { ...c, at, timeKnown: c.timeKnown, note: c.note === '微信支付' ? T('微信支付') : c.note,
      env: scanDefaultEnv(c.note), duplicate: same, refundMatch, use: !same && !refundMatch,
      rateShow: round4(rateOf('CNY') / rateOf(SP())) };
  });
  const body = box.querySelector('#scan-body');
  if (!drafts.length) {
    body.innerHTML = `<div class="scan-problem"><h3>${T('没有识别到完整的付款')}</h3>
      <p>${T('请换一张清晰的微信支付截图，或者手动记一笔。')}</p>
      ${withdrawals + refunds ? `<p class="scan-ignored">${I18n.probe(`已忽略：${withdrawals} 条提现通知、${refunds} 条退款通知。`)}</p>` : ''}
      <button type="button" class="ghost" id="scan-retry">${T('重新选择')}</button></div>`;
    localizeSubtree(box);
    bindScanRetry(box);
    return;
  }
  const total = drafts.reduce((s, d) => s + d.amount, 0);
  const low = drafts.filter(d => d.lowConfidence).length;
  const totalText = fmt(total, 'CNY');
  let head = [`识别到 ${drafts.length} 笔付款，共 ${totalText}。`];
  if (withdrawals || refunds) head.push(`已忽略：${withdrawals} 条提现通知、${refunds} 条退款通知。`);
  if (refunds) head.push('本批有退款通知：如果原付款也在截图里，请取消勾选那一笔。');
  if (incomplete) head.push(`有 ${incomplete} 笔付款通知被截断或金额没读清，未列入。`);
  if (low) head.push(`其中 ${low} 笔金额把握较低，请重点核对。`);
  if (merged) head.push(`已合并 ${merged} 条重复通知。`);
  const rateHint = SP() === 'CNY' ? '' : `<p class="hint" style="margin:6px 0 2px">${T('汇率可改，只影响这一笔，不改设置。')}</p>`;
  const envOpts = spends().map(e => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`).join('');
  const cards = drafts.map((d, i) => `<div class="scan-card" data-scan-card="${i}">
    <label class="scan-include"><input type="checkbox" id="scan-use-${i}" data-scan-use ${d.use ? 'checked' : ''}><span>计入</span></label>
    <label class="scan-field"><span>金额（人民币）</span><input type="number" inputmode="decimal" step="0.01" min="0.01" data-scan-amount value="${d.amount.toFixed(2)}"></label>
    ${SP() === 'CNY' ? '' : `<label class="scan-field"><span>汇率（1 人民币 =）</span><span class="scan-rate"><input type="number" inputmode="decimal" step="0.0001" min="0.0001" data-scan-rate data-scan-rate-default="${d.rateShow}" value="${d.rateShow}" aria-label="${T('汇率（1 人民币 =）')}"><em>${escapeHtml(CURS[SP()].name)}</em></span></label>
    <p class="scan-note" data-scan-base>${T('折合')} ≈ ${escapeHtml(fmt(round2(d.amount * d.rateShow), SP()))}</p>`}
    <label class="scan-field"><span>商户 / 备注</span><input type="text" maxlength="40" data-scan-note value="${escapeHtml(d.note)}"></label>
    <label class="scan-field"><span>时间</span><input type="datetime-local" data-scan-at value="${scanDateTimeValue(d.at)}"></label>
    <label class="scan-field"><span>信封</span><select data-scan-env>${envOpts}</select></label>
    ${!d.timeKnown ? '<p class="scan-note">截图没带这笔的时间，先按现在，可改。</p>' : ''}
    ${d.refundMatch ? '<p class="scan-note scan-note-warn">本批有同额退款，可能已退回；先未勾选，请确认。</p>' : ''}
    ${d.duplicate ? '<p class="scan-note">可能已记过：已先取消勾选。</p>' : ''}
    ${d.lowConfidence ? '<p class="scan-note">这笔金额识别把握较低，请核对。</p>' : ''}
  </div>`).join('');
  body.innerHTML = `<div class="scan-summary">${head.map(x => `<p>${escapeHtml(x)}</p>`).join('')}</div>
    ${rateHint}
    <div class="scan-list">${cards}</div>
    <div class="scan-actions">
      <button type="button" class="primary" id="scan-save" disabled></button>
      <button type="button" class="ghost" id="scan-retry">重新选择</button>
    </div>`;
  Array.from(body.querySelectorAll('[data-scan-card]')).forEach((card, i) => {
    const sel = card.querySelector('[data-scan-env]');
    if (sel) sel.value = drafts[i].env;
    card.querySelectorAll('[data-scan-amount], [data-scan-rate]').forEach(inp =>
      inp.addEventListener('input', () => updateScanBase(card)));
  });
  localizeSubtree(box);
  updateScanSaveLabel(box);
  body.querySelectorAll('[data-scan-use]').forEach(c => c.addEventListener('change', () => updateScanSaveLabel(box)));
  const save = box.querySelector('#scan-save');
  if (save) save.onclick = () => saveScanDrafts(box);
  bindScanRetry(box);
  const first = box.querySelector('[data-scan-use]');
  if (first) first.focus({ preventScroll: true });
}
function updateScanBase(card) {
  const p = card.querySelector('[data-scan-base]');
  if (!p) return;
  const a = Number((card.querySelector('[data-scan-amount]') || {}).value) || 0;
  const r = Number((card.querySelector('[data-scan-rate]') || {}).value) || 0;
  p.textContent = `${I18n.t('折合')} ≈ ${fmt(round2(a * r), SP())}`;
}
function saveScanDrafts(box) {
  const cards = Array.from(box.querySelectorAll('[data-scan-card]'));
  const rows = [];
  for (const card of cards) {
    if (!card.querySelector('[data-scan-use]').checked) continue;
    const amountEl = card.querySelector('[data-scan-amount]');
    const envEl = card.querySelector('[data-scan-env]');
    const atEl = card.querySelector('[data-scan-at]');
    const noteEl = card.querySelector('[data-scan-note]');
    const amount = round2(Number(amountEl.value));
    if (!(isFinite(amount) && amount > 0)) { toast(I18n.probe('金额要大于 0')); amountEl.focus(); return; }
    const rateEl = card.querySelector('[data-scan-rate]');
    let rateBase = rateOf('CNY');
    if (rateEl) {
      const shownRate = Number(rateEl.value);
      if (!(isFinite(shownRate) && shownRate > 0)) { toast(I18n.probe('汇率要大于 0')); rateEl.focus(); return; }
      /* 没改过就用设置里的原值（避免 4 位小数显示舍入带来 0.01 偏差）；改了只覆盖这一笔。 */
      rateBase = Number(rateEl.dataset.scanRateDefault) === shownRate ? rateOf('CNY') : round4(shownRate * rateOf(SP()));
    }
    const base = round2(amount * rateBase);
    const env = envEl.value;
    if (!spends().some(e => e.id === env)) { toast(I18n.probe('请选择信封')); envEl.focus(); return; }
    const at = atEl.value ? new Date(atEl.value) : new Date();
    if (isNaN(at.getTime())) { toast(I18n.probe('时间格式不对')); atEl.focus(); return; }
    const cy = cycleOf(at.toISOString());
    rows.push({
      id: uid(), cycle: cy.id, env, type: 'exp', amount, currency: 'CNY',
      rate: rateBase, base, note: (noteEl.value || '').trim(), at: at.toISOString(),
    });
  }
  if (!rows.length) { toast(I18n.probe('还没有勾选要入账的截图')); return; }
  const snapshot = JSON.stringify(S);
  S.txs.push(...rows);
  if (!save()) { S = JSON.parse(snapshot); return; }
  closeDynamicSheet(box);
  render(false);
  toast(I18n.probe(`已从截图记了 ${rows.length} 笔`));
}
async function startScreenshotScan(files, openerRecord) {
  files = Array.from(files || []);
  if (!files.length) return;
  const { box, run } = createScanBox(openerRecord);
  let idx = 0;
  try {
    if (typeof window.JarScan === 'undefined') throw new Error('识别模块没有加载');
    const base = new URL('vendor/tesseract/', location.href).href;
    const logger = m => {
      if (run !== scanRun) return;
      const pct = Number(m.progress) || 0;
      if (m.status === 'recognizing text') setScanStatus(box, I18n.probe(`正在识别第 ${idx + 1} / ${files.length} 张…`), pct);
      else if (/language|initializ|loading/i.test(m.status || '')) setScanStatus(box, I18n.t('正在加载中文识别模型…'), pct);
    };
    let w = null;
    if (cachedScanWorker) {
      w = cachedScanWorker;
      cachedScanWorker = null;
      if (scanWorkerIdleTimer) { clearTimeout(scanWorkerIdleTimer); scanWorkerIdleTimer = null; }
    } else {
      const T = await loadTesseractScript();
      if (run !== scanRun) return;
      // 默认只用同源本地资源；只有明确打开 OCR_ALLOW_REMOTE 才恢复旧的 CDN 兜底。
      const configs = [
        { workerPath: base + 'worker.min.js', corePath: base + 'core/', langPath: base + 'lang/', timeout: 100000 },
      ];
      if (OCR_ALLOW_REMOTE) configs.push({
          workerPath: 'https://unpkg.com/tesseract.js@7.0.0/dist/worker.min.js',
          corePath: 'https://unpkg.com/tesseract.js-core@7.0.0/',
          langPath: 'https://tessdata.projectnaptha.com/4.0.0_fast/', timeout: 60000, workerBlobURL: true },
      );
      w = await raceOcrWorkers(T, configs, logger, 6000);
      if (run !== scanRun) { try { await w.terminate(); } catch (e) {} return; }
    }
    activeScanWorker = w;
    const results = [];
    for (idx = 0; idx < files.length; idx++) {
      setScanStatus(box, I18n.probe(`正在准备第 ${idx + 1} / ${files.length} 张截图…`), 0);
      const canvas = await prepareScanImage(files[idx]);
      if (run !== scanRun) return;
      const res = await recognizeWithTimeout(w, canvas, 30000);
      if (run !== scanRun) return;
      results.push(window.JarScan.parseWechatLines(flattenOcrLines(res.data), new Date()));
    }
    if (run !== scanRun || !box.isConnected) { activeScanWorker = null; try { await w.terminate(); } catch (e) {} return; }
    activeScanWorker = null;
    cachedScanWorker = w;
    if (scanWorkerIdleTimer) clearTimeout(scanWorkerIdleTimer);
    scanWorkerIdleTimer = setTimeout(() => {
      if (cachedScanWorker === w) {
        cachedScanWorker = null;
        try { const p = w.terminate(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
      }
    }, SCAN_WORKER_IDLE_MS);
    buildScanReview(box, results);
  } catch (err) {
    if (run !== scanRun) return;
    let msg = '请检查网络后重试，或者手动记一笔。';
    if (err && err.message === 'RECOGNIZE_TIMEOUT') msg = '识别超时了，请重试；如果还是不行，可以先手动记一笔。';
    else if (err && err.message === '图片读取失败') msg = '图片读取失败';
    showScanProblem(box, I18n.probe(msg), files);
  } finally {
    if (activeScanWorker && run === scanRun) {
      const w = activeScanWorker; activeScanWorker = null;
      try { w.terminate(); } catch (e) {}
    }
  }
}

const keypad = document.getElementById('keypad');
['1','2','3','4','5','6','7','8','9','.','0','⌫'].forEach(k => {
  const b = document.createElement('button');
  b.textContent = k;
  b.onclick = () => press(k);
  keypad.appendChild(b);
});

function press(k) {
  if (k === '⌫') draft.raw = draft.raw.length > 1 ? draft.raw.slice(0, -1) : '0';
  else if (k === '.') { if (!draft.raw.includes('.')) draft.raw += '.'; }
  else {
    if (draft.raw === '0') draft.raw = k;
    else if (!(draft.raw.includes('.') && draft.raw.split('.')[1].length >= 2)) draft.raw += k;
  }
  if (draft.raw.replace('.', '').length > 9) draft.raw = draft.raw.slice(0, -1);
  paintSheet();
}

saveBtn.onclick = () => commitTx(false);

function commitTx(keepOpen) {
  const v = round2(parseFloat(draft.raw) || 0);
  if (!(v > 0) || !draft.env) return;
  const note = noteInput.value.trim();
  let before = null, newId = null;

  if (draft.id) {
    const t = S.txs.find(x => x.id === draft.id);
    if (t) {
      before = { ...t };
      t.env = draft.env;
      t.amount = v;
      t.currency = draft.cur;
      t.rate = rateOf(draft.cur);
      t.base = toBase(v, draft.cur);
      t.note = note;
      track('tx-edited');
    }
  } else {
    const at = new Date().toISOString();
    const cy = cycleOf(at);
    newId = uid();
    S.txs.push({
      id: newId, cycle: cy.id, env: draft.env, type: 'exp',
      amount: v, currency: draft.cur, rate: rateOf(draft.cur), base: toBase(v, draft.cur),
      note, at,
    });
    const isFirst = S.txs.filter(t => t.type === 'exp').length === 1;
    track(isFirst ? 'first-tx' : 'tx-saved');
  }

  if (!save()) {
    if (before) {
      const t = S.txs.find(x => x.id === draft.id);
      if (t) Object.assign(t, before);
    } else if (newId) {
      const i = S.txs.findIndex(x => x.id === newId);
      if (i !== -1) S.txs.splice(i, 1);
    }
    return;
  }
  haptic();
  const msg = `✓ ${draft.id ? '已保存' : '记好了'} · ${fmt(v, draft.cur)}`;
  if (keepOpen) {
    draft.raw = '0';
    draft.id = null;
    noteInput.value = '';
    paintSheet();
    toast('✓ 记好了，继续');
    render(false);
  } else {
    closeSheet();
    toast(msg);
    render(false);
    focusAfterViewChange(lastFocusKey);
  }
}

document.getElementById('save-again').onclick = () => commitTx(true);

document.getElementById('del-tx').onclick = () => {
  if (!draft.id) return;
  const id = draft.id;
  closeSheet();
  deleteTx(id);
  focusAfterViewChange(lastFocusKey);
};

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function haptic() {
  if (navigator.vibrate && !reduceMotion()) { try { navigator.vibrate(8); } catch (e) {} }
}
function reduceMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/* ---------------- 首次设置 ---------------- */
function renderSetup() {
  showTabbar(false);
  const tmp = {
    userId: '', appName: 'Jar', startDay: 5, income: 8000,
    incomeCurrency: 'CNY', spendCurrency: 'HKD',
    cycleMode: 'monthly', intervalDays: 7,
    mode: 'budget',
    rates: { ...DEFAULT_RATES },
    envs: DEFAULT_ENVS.map(e => ({ ...e })),
  };
  const draw = () => {
    const incBase0 = round2(tmp.income * tmp.rates[tmp.incomeCurrency]);
    const per = (incBase0 / tmp.rates[tmp.spendCurrency]);

    /* 默认分配：存款 35%，剩下的均分给消费信封，最后一格收余数（保证合计正好 100%） */
    const spendList = tmp.envs.filter(e => e.kind === 'spend');
    const allocDefault = {};
    const savingAmt = Math.round(per * 0.35);
    const restAmt = Math.max(0, Math.round(per) - savingAmt);
    const each = spendList.length ? Math.floor(restAmt / spendList.length) : 0;
    let given = 0;
    tmp.envs.forEach(e => {
      if (e.kind === 'saving') { allocDefault[e.id] = savingAmt; return; }
      const idx = spendList.indexOf(e);
      const v = idx === spendList.length - 1 ? restAmt - given : each;
      allocDefault[e.id] = v;
      given += v;
    });
    app.innerHTML = `
      <div class="setup">
        <h1>先定个预算</h1>
        <p>把这个月的钱分进几个信封。设一次就好，之后每期到账只需确认金额。</p>

        <div class="card">
          <div class="seg" id="mode-seg">
            <button data-mode="budget" class="${tmp.mode !== 'track' ? 'on' : ''}">预算</button>
            <button data-mode="track" class="${tmp.mode === 'track' ? 'on' : ''}">纯记账</button>
          </div>
          <p class="footnote">预算模式帮你看「今天还能花多少」；纯记账只记花了多少，不设上限。</p>
        </div>

        <div class="card">
          <div class="row"><label>你的名字 / ID</label><input id="uid" type="text" maxlength="12" value="${escapeHtml(tmp.userId)}" placeholder="怎么称呼你" aria-label="你的名字 / ID"></div>
        </div>

        <div class="card">
          <div class="row"><label>到账方式</label>
            <select id="cycle-mode" aria-label="到账方式">
              <option value="monthly">每月固定日</option>
              <option value="interval">每隔 N 天</option>
            </select>
          </div>
          <div class="row" id="row-startday"><label>每月到账日</label><input id="sd" type="number" inputmode="numeric" min="1" max="31" value="5" aria-label="每月到账日"></div>
          <div class="row" id="row-interval" style="display:none"><label>间隔天数</label><input id="iv" type="number" inputmode="numeric" min="1" max="60" value="7" aria-label="间隔天数"></div>
          <div class="row"><label>生活费</label><input id="inc" type="number" inputmode="decimal" min="0" step="100" value="8000" aria-label="生活费"></div>
          <div class="row" style="border-bottom:0;padding-bottom:0"><label>生活费货币</label></div>
          <div class="seg" id="s-inc-seg">
            ${Object.keys(CURS).map(k => `<button data-c="${k}" class="${k === tmp.incomeCurrency ? 'on' : ''}">${CURS[k].name}</button>`).join('')}
          </div>
          <div class="row" style="border-bottom:0;padding:14px 0 0"><label>花销货币</label></div>
          <div class="seg" id="s-sp-seg">
            ${Object.keys(CURS).map(k => `<button data-c="${k}" class="${k === tmp.spendCurrency ? 'on' : ''}">${CURS[k].name}</button>`).join('')}
          </div>
          ${tmp.incomeCurrency === tmp.spendCurrency ? '' : `<div class="sum-line"><span>折合</span><b id="conv">—</b></div>`}
        </div>

        ${tmp.incomeCurrency === tmp.spendCurrency ? '' : `
        <div class="card">
          <div class="section-title" style="margin:0 0 8px">汇率（手动）</div>
          ${rateRowsHtml(tmp.rates, tmp.spendCurrency)}
        </div>`}

        <div class="card">
          <div class="section-title" style="margin:0 0 8px">${tmp.mode === 'track' ? '分类（可改名，之后能增删）' : '信封（可改名，之后能增删）'}</div>
          ${tmp.mode === 'track' ? '' : `<div class="sum-line" style="margin:0 0 4px"><span>剩余可分配</span><b id="sum-left">—</b></div>`}
          ${tmp.envs.map(e => `
            <div class="env-row">
              <span class="dot" style="background:${e.color}"></span>
              <input class="en" data-name="${e.id}" value="${escapeHtml(e.name)}" maxlength="8" aria-label="信封名称">
              <input class="ea" data-alloc="${e.id}" type="number" inputmode="decimal" min="0" step="50" value="${allocDefault[e.id] || 0}" aria-label="信封分配额度" ${tmp.mode === 'track' ? 'style="display:none"' : ''}>
              ${tmp.mode === 'track' ? '' : `<button class="chip" data-fill="${e.id}" aria-label="补足剩余">补</button>`}
            </div>`).join('')}
          ${tmp.mode === 'track' ? '' : `<div class="sum"><span>已分配</span><b id="sum-alloc">0</b></div>`}
        </div>

        <div class="setup-actions"><button class="primary" id="start">开始</button></div>
      </div>`;

    const el = id => document.getElementById(id);

    const read = () => {
      tmp.userId = el('uid').value.trim();
      tmp.startDay = Math.min(31, Math.max(1, Number(el('sd').value) || 1));
      tmp.income = Number(el('inc').value) || 0;
      tmp.cycleMode = el('cycle-mode').value === 'interval' ? 'interval' : 'monthly';
      tmp.intervalDays = Math.max(1, Number(el('iv').value) || 7);
      tmp.envs.forEach(e => {
        const n = document.querySelector(`[data-name="${e.id}"]`);
        if (n) e.name = n.value.trim() || e.name;
      });
      el('row-startday').style.display = tmp.cycleMode === 'interval' ? 'none' : '';
      el('row-interval').style.display = tmp.cycleMode === 'interval' ? '' : 'none';
    };

    const recalc = () => {
      read();
      const inBase = round2(tmp.income * tmp.rates[tmp.incomeCurrency]);
      const per2 = inBase / tmp.rates[tmp.spendCurrency];
      const convEl = el('conv');
      if (convEl) convEl.textContent = fmt(per2, tmp.spendCurrency);

      if (tmp.mode === 'track') {
        const st = el('start');
        if (st) st.disabled = false;
        return;
      }

      let used = 0;
      document.querySelectorAll('[data-alloc]').forEach(i => { used += Number(i.value) || 0; });
      const allocEl = el('sum-alloc'), leftEl = el('sum-left');
      if (allocEl) allocEl.textContent = fmt(used, tmp.spendCurrency);
      const left = round2(per2 - used);
      if (leftEl) {
        leftEl.textContent = fmt(Math.abs(left), tmp.spendCurrency);
        leftEl.classList.toggle('bad', left < -0.005);
      }
      const st = el('start');
      if (st) st.disabled = tmp.income <= 0 || left < -0.005;
    };

    ['uid','sd','inc','cycle-mode','iv'].forEach(id => {
      el(id).oninput = recalc;
      el(id).onchange = recalc;
    });
    document.querySelectorAll('#s-inc-seg button').forEach(b => {
      b.onclick = () => { tmp.incomeCurrency = b.dataset.c; draw(); };
    });
    document.querySelectorAll('#s-sp-seg button').forEach(b => {
      b.onclick = () => { tmp.spendCurrency = b.dataset.c; draw(); };
    });
    document.querySelectorAll('[data-rate]').forEach(i => {
      i.oninput = () => readRateInputs(tmp.rates, tmp.spendCurrency);
    });
    document.querySelectorAll('[data-alloc]').forEach(i => i.oninput = recalc);
    document.querySelectorAll('#mode-seg button').forEach(b => {
      b.onclick = () => { tmp.mode = b.dataset.mode === 'track' ? 'track' : 'budget'; draw(); };
    });
    document.querySelectorAll('[data-fill]').forEach(b => {
      b.onclick = () => {
        read();
        const inBase = round2(tmp.income * tmp.rates[tmp.incomeCurrency]);
        const per2 = inBase / tmp.rates[tmp.spendCurrency];
        let others = 0;
        document.querySelectorAll('[data-alloc]').forEach(i => {
          if (i.dataset.alloc !== b.dataset.fill) others += Number(i.value) || 0;
        });
        const rest = Math.max(0, round2(per2 - others));
        const target = document.querySelector(`[data-alloc="${b.dataset.fill}"]`);
        if (target) target.value = rest;
        recalc();
        haptic();
      };
    });
    recalc();

    el('start').onclick = () => {
      read();
      const allocBase = {};
      if (tmp.mode === 'track') {
        tmp.envs.forEach(e => { allocBase[e.id] = 0; });
      } else {
        document.querySelectorAll('[data-alloc]').forEach(i => {
          allocBase[i.dataset.alloc] = round2((Number(i.value) || 0) * tmp.rates[tmp.spendCurrency]);
        });
      }
      S = {
        settings: {
          appName: tmp.appName, userId: tmp.userId,
          lang: (typeof I18n !== 'undefined' ? I18n.lang : 'zh-Hans'),
          textScale: 1,
          mode: tmp.mode,
          startDay: tmp.startDay, income: tmp.income,
          incomeCurrency: tmp.incomeCurrency, spendCurrency: tmp.spendCurrency,
          cycleMode: tmp.cycleMode, intervalDays: tmp.intervalDays,
          rates: { ...tmp.rates }, ratesUpdated: iso(new Date()),
          envelopes: tmp.envs.map(e => ({ ...e })),
          lastAllocBase: allocBase,
        },
        cycles: {}, txs: [], tombstones: {}, currentCycleId: null,
      };
      const cy = buildCycle(new Date(), true);
      cy.confirmed = true;
      save();
      route = 'home'; currentView = '';
      render(true);
      track('setup-done');
      celebrate('setup');
    };
  };
  draw();
  if (typeof I18n !== 'undefined') {
    I18n.set(I18n.detect());
    I18n.apply(document.body);
  }
}

/* ---------------- 流水 ---------------- */
function renderTxs() {
  const list = [...S.txs].sort((a, b) => b.at.localeCompare(a.at));
  const groups = {};
  list.forEach(t => {
    const k = iso(new Date(t.at));
    if (!groups[k]) groups[k] = [];
    groups[k].push(t);
  });
  const days = Object.keys(groups).sort().reverse();
  const cy = currentCycle();
  const sum = summary(cy);

  const head = `<div class="top">
    <div>
      <div class="brand">流水</div>
      <div class="greet">本期已用 ${M(sum.spentTotal)}</div>
    </div>
    <button type="button" class="chip scan-open" id="scan-open" aria-label="截图记账">截图记账</button>
  </div>`;

  if (!days.length) {
    app.innerHTML = `${head}
      <div class="empty">还没有记录。<br>点下面的按钮记第一笔。</div>
      <button class="fab" id="open-sheet">＋ 记一笔</button>`;
    document.getElementById('open-sheet').onclick = () => openSheet();
    bindScanEntry();
    return;
  }

  const blocks = days.map(d => {
    const items = groups[d];
    const dayTotal = items.filter(t => t.type === 'exp').reduce((s, t) => s + t.base, 0);
    const dt = new Date(d + 'T00:00:00');
    const label = `${dt.getMonth() + 1} 月 ${dt.getDate()} 日`;
    const rows = items.map(t => {
      const env = envs().find(e => e.id === (t.type === 'xfer' ? t.to : t.env));
      const time = new Date(t.at);
      const foreign = t.type === 'exp' && t.currency && t.currency !== SP();
      return `<div class="tx-wrap" data-env="${t.type === 'xfer' ? '' : (t.env || '')}" data-search="${escapeHtml([t.note || '', env ? env.name : '', String(t.amount)].join(' ').toLowerCase())}">
        <button class="tx" data-tx="${t.id}">
          <div class="tx-main">
            <div class="tx-note">${t.note ? escapeHtml(t.note) : escapeHtml(env ? env.name : '记录')}</div>
            <div class="meta">${escapeHtml(env ? env.name : '')}${foreign ? ` · ≈ ${M(t.base)}` : ''} · ${pad(time.getHours())}:${pad(time.getMinutes())}</div>
          </div>
          <div class="amt ${t.type === 'xfer' ? 'xfer' : ''}">${t.type === 'xfer' ? '→' : '-'}${fmt(t.amount, t.currency || SP())}</div>
        </button>
        <button class="tx-del" data-del="${t.id}">删除</button>
      </div>`;
    }).join('');
    return `<div class="day-group">
      <div class="section-title">${label}${dayTotal > 0 ? ` · ${M(dayTotal)}` : ''}</div>
      <div class="card">${rows}</div>
    </div>`;
  }).join('');

  const chipHtml = [`<button class="fchip" data-f="all">全部</button>`]
    .concat(spends().map(e => `<button class="fchip" data-f="${e.id}">${escapeHtml(e.name)}</button>`))
    .join('');

  app.innerHTML = `${head}
    <div class="tx-tools">
      <input id="tx-q" class="tx-search" type="search" placeholder="搜索备注或金额" autocomplete="off" aria-label="搜索备注或金额" />
      <div class="chips" id="tx-chips">${chipHtml}</div>
    </div>
    ${blocks}
    <div class="empty" id="tx-none" style="display:none">没有匹配的记录</div>
    <button class="fab" id="open-sheet">＋ 记一笔</button>`;
  document.getElementById('open-sheet').onclick = () => openSheet();
  bindScanEntry();

  const qEl = document.getElementById('tx-q');
  const chipsEl = document.getElementById('tx-chips');
  const applyFilters = () => {
    const q = (qEl.value || '').trim().toLowerCase();
    let any = false;
    app.querySelectorAll('.day-group').forEach(g => {
      let visible = 0;
      g.querySelectorAll('.tx-wrap').forEach(w => {
        const okQ = !q || (w.dataset.search || '').indexOf(q) !== -1;
        const okF = txFilter === 'all' || w.dataset.env === txFilter;
        const show = okQ && okF;
        w.style.display = show ? '' : 'none';
        if (show) visible++;
      });
      g.style.display = visible ? '' : 'none';
      if (visible) any = true;
    });
    const none = document.getElementById('tx-none');
    if (none) none.style.display = any ? 'none' : '';
  };
  chipsEl.querySelectorAll('button').forEach(b => {
    b.classList.toggle('on', b.dataset.f === txFilter);
    b.onclick = () => {
      txFilter = b.dataset.f;
      chipsEl.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      applyFilters();
    };
  });
  qEl.oninput = applyFilters;
  applyFilters();

  app.querySelectorAll('.tx-wrap').forEach(wrap => {
    const body = wrap.querySelector('[data-tx]');
    const del = wrap.querySelector('[data-del]');
    let sx = null, dx = 0, dragged = false;

    wrap.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      sx = e.clientX; dx = 0; dragged = false;
      body.style.transition = 'none';
    });

    wrap.addEventListener('pointermove', e => {
      if (sx == null) return;
      dx = e.clientX - sx;
      if (Math.abs(dx) > 8) dragged = true;
      const shift = Math.max(-88, Math.min(0, dx));
      body.style.transform = `translateX(${shift}px)`;
    });

    const settle = () => {
      if (sx == null) return;
      body.style.transition = '';
      body.style.transform = '';
      if (dx < -44) {
        app.querySelectorAll('.tx-wrap.open').forEach(w => { if (w !== wrap) w.classList.remove('open'); });
        wrap.classList.add('open');
      } else if (dx > 24) {
        wrap.classList.remove('open');
      }
      sx = null;
    };
    wrap.addEventListener('pointerup', settle);
    wrap.addEventListener('pointercancel', settle);
    wrap.addEventListener('pointerleave', settle);

    body.onclick = e => {
      if (dragged) { e.preventDefault(); dragged = false; return; }
      if (wrap.classList.contains('open')) { wrap.classList.remove('open'); return; }
      const t = S.txs.find(x => x.id === body.dataset.tx);
      if (t) openSheet(t);
    };
    del.onclick = () => deleteTx(del.dataset.del);
  });
}

function deleteTx(id) {
  const i = S.txs.findIndex(x => x.id === id);
  if (i < 0) return;
  const removed = S.txs.splice(i, 1)[0];
  S.tombstones = S.tombstones || {};
  S.tombstones[removed.id] = removed;
  save();
  render(false);
  toast(I18n.t('已删除'), {
    label: I18n.t('撤销'),
    fn: () => {
      if (S.tombstones) delete S.tombstones[removed.id];
      S.txs.push(removed); save(); render(false);
    },
  });
}

/* ---------------- 上期复盘 ---------------- */
function prevCycleOf(cy) {
  const list = Object.values(S.cycles).filter(c => c.end < cy.start);
  if (!list.length) return null;
  return list.sort((a, b) => a.end.localeCompare(b.end)).pop();
}

function cycleTotals(cy) {
  const list = envTotals(cy).filter(e => e.kind === 'spend');
  const budget = list.reduce((s, e) => s + e.budget, 0);
  const spent = list.reduce((s, e) => s + e.spent, 0);
  const start = new Date(cy.start + 'T00:00:00');
  const end = new Date(cy.end + 'T00:00:00');
  const days = Math.max(1, diffDays(start, end) + 1);

  const per = {};
  S.txs.filter(t => t.type === 'exp' && t.cycle === cy.id).forEach(t => {
    const k = iso(new Date(t.at));
    per[k] = (per[k] || 0) + t.base;
  });
  const keys = Object.keys(per);
  const peakKey = keys.sort((a, b) => per[b] - per[a])[0] || null;

  const saving = envTotals(cy).find(e => e.kind === 'saving');
  return {
    list, budget, spent, days,
    activeDays: keys.length,
    peakKey, peakAmt: peakKey ? per[peakKey] : 0,
    left: budget - spent,
    saved: saving ? saving.budget : 0,
  };
}

function renderReview() {
  const cur = currentCycle();
  const cy = prevCycleOf(cur);
  if (!cy) { route = 'home'; return render(false); }

  const prev = prevCycleOf(cy);
  const t = cycleTotals(cy);
  const p = prev ? cycleTotals(prev) : null;
  const diff = p && p.spent > 0 ? Math.round(((t.spent - p.spent) / p.spent) * 100) : null;
  const track = isTrack();
  const over = !track && t.left < 0;

  const rows = t.list.map(e => {
    if (track) {
      const share = t.spent > 0 ? Math.round((e.spent / t.spent) * 100) : 0;
      return `<div class="env">
        <div class="env-head">
          <div class="env-name"><span class="dot" style="background:${e.color}"></span>${escapeHtml(e.name)}</div>
          <div class="env-left">${M(e.spent)}<small>${share}%</small></div>
        </div>
        <div class="env-bar"><i style="width:${share}%;background:${e.color}"></i></div>
      </div>`;
    }
    const pct = e.budget > 0 ? Math.min(100, (e.spent / e.budget) * 100) : 0;
    const isOver = e.remaining < 0;
    return `<div class="env">
      <div class="env-head">
        <div class="env-name"><span class="dot" style="background:${e.color}"></span>${escapeHtml(e.name)}</div>
        <div class="env-left" style="${isOver ? 'color:var(--red)' : ''}">${M(e.spent)}<small>/ ${M(e.budget)}</small></div>
      </div>
      <div class="env-bar"><i style="width:${pct}%;background:${isOver ? 'var(--red)' : e.color}"></i></div>
    </div>`;
  }).join('');

  const peakText = t.peakKey
    ? `${Number(t.peakKey.slice(5, 7))}/${Number(t.peakKey.slice(8, 10))} · ${M(t.peakAmt)}`
    : '—';

  const heroBig = track ? t.spent : Math.abs(t.left);

  app.innerHTML = `
    <div class="top">
      <div class="brand">上期复盘</div>
      <button class="text-btn" id="rv-back">返回</button>
    </div>

    <div class="hero">
      <div class="hero-label">${track ? '总花费' : (over ? '超支' : '结余')}</div>
      <div class="hero-amount" style="${over ? 'color:var(--red)' : ''}">
        <span class="cur">${CURS[SP()].sym}</span>${Math.abs(fromBase(heroBig, SP())).toLocaleString('en-HK', { maximumFractionDigits: 0 })}
      </div>
      <div class="hero-sub">${cy.start.slice(5)} → ${cy.end.slice(5)} · ${track ? `共 ${t.list.reduce((s, e) => s + (e.spent > 0 ? 1 : 0), 0)} 个分类` : `花了 ${M(t.spent)} / ${M(t.budget)}`}</div>
      ${track
        ? `<div class="banner" style="margin-top:12px"><div>平均每天 ${M(t.spent / t.days)}，记账 ${t.activeDays} 天。</div></div>`
        : (over
          ? `<div class="banner" style="margin-top:12px"><div>超过了 ${M(Math.abs(t.left))}，下期从超支最多的信封里挪一点。</div></div>`
          : `<div class="banner" style="margin-top:12px"><div>没超支，存下了 ${M(Math.max(0, t.saved))}。</div></div>`)}
    </div>

    <div class="section-title">${track ? '分类占比' : '信封完成情况'}</div>
    <div class="card">${rows}</div>

    <div class="section-title">数字</div>
    <div class="card">
      <div class="row"><label>记账天数</label><b>${t.activeDays} / ${t.days} 天</b></div>
      <div class="row"><label>日均花费</label><b>${M(t.spent / t.days)}</b></div>
      <div class="row"><label>最贵的一天</label><b>${peakText}</b></div>
      ${diff !== null ? `<div class="row"><label>比上期</label><b style="color:${diff > 0 ? 'var(--red)' : 'var(--green)'}">${diff > 0 ? '+' : ''}${diff}%（${M(Math.abs(t.spent - p.spent))}）</b></div>` : ''}
    </div>

    <button class="primary" id="rv-back2" style="margin-top:4px">回到今日</button>
  `;

  document.getElementById('rv-back').onclick = () => { route = 'home'; render(true); };
  document.getElementById('rv-back2').onclick = () => { route = 'home'; render(true); };
  if (typeof I18n !== 'undefined') I18n.apply(document.documentElement);
}

/* ---------------- 固定支出 ---------------- */
const recurringList = () => S.settings.recurring || [];

function recDue(cy) {
  return recurringList().filter(r => !S.txs.some(t => t.rec === r.id && t.cycle === cy.id));
}

function confirmRecurring(ids) {
  const cy = currentCycle();
  let n = 0;
  recurringList().forEach(r => {
    if (ids.indexOf(r.id) === -1) return;
    if (S.txs.some(t => t.rec === r.id && t.cycle === cy.id)) return;
    const day = Math.min(Math.max(1, Number(r.day) || 1), 28);
    let d = addDays(new Date(cy.start + 'T00:00:00'), day - 1);
    const end = new Date(cy.end + 'T00:00:00');
    if (d > end) d = end;
    const at = new Date(d); at.setHours(9, 0, 0, 0);
    const cur = r.currency || SP();
    S.txs.push({
      id: uid(), cycle: cy.id, env: r.env, type: 'exp',
      amount: round2(r.amount), currency: cur, rate: rateOf(cur),
      base: toBase(r.amount, cur), note: r.name, at: at.toISOString(), rec: r.id,
    });
    n++;
  });
  save();
  render(false);
  if (n) { haptic(); toast(`已记 ${n} 笔`); }
}

function openRecConfirm() {
  if (!document.body) return;
  const cy = currentCycle();
  const due = recDue(cy);
  if (!due.length) { toast('本期固定支出都确认过了'); return; }

  const selected = new Set(due.map(r => r.id));
  const old = document.getElementById('rec-sheet');
  if (old) old.remove();

  const box = document.createElement('div');
  box.id = 'rec-sheet';
  box.className = 'sheet';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `<div class="sheet-panel" role="dialog" aria-modal="true" aria-label="固定支出">
    <div class="grabber"></div>
    <h3 style="margin:0 0 4px;font-size:1.125rem">本期固定支出</h3>
    <p class="hint" style="text-align:left;margin:0 0 12px">点一下取消勾选，确认后会按设定日期记进账里。</p>
    <div class="rec-list" id="rec-list"></div>
    <button class="primary" id="rec-ok" style="margin-top:8px">确认入账</button>
    <button class="ghost" id="rec-cancel">取消</button>
  </div>`;
  document.body.appendChild(box);

  const close = () => closeDynamicSheet(box);
  box.addEventListener('click', e => { if (e.target === box) close(); });
  document.getElementById('rec-cancel').onclick = close;

  const paint = () => {
    const prev = openerElement();
    const keepId = prev && prev.dataset ? prev.dataset.r : undefined;
    document.getElementById('rec-list').innerHTML = due.map(r => {
      const env = envs().find(e => e.id === r.env);
      const on = selected.has(r.id);
      return `<button class="rec-item ${on ? 'on' : ''}" data-r="${r.id}" aria-pressed="${on}">
        <span class="rec-check">${on ? '✓' : ''}</span>
        <span class="rec-main">
          <span class="rec-name">${escapeHtml(r.name)}</span>
          <span class="rec-meta">${escapeHtml(env ? env.name : '')} · <span>每月 ${r.day} 号</span></span>
        </span>
        <span class="rec-amt">${fmt(r.amount, r.currency || SP())}</span>
      </button>`;
    }).join('');
    document.querySelectorAll('[data-r]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.r;
        if (selected.has(id)) selected.delete(id); else selected.add(id);
        paint();
      };
    });
    if (keepId !== undefined) {
      const again = Array.from(document.querySelectorAll('#rec-list [data-r]')).find(b => b.dataset.r === keepId);
      if (again) again.focus({ preventScroll: true });
    }
    const ok = document.getElementById('rec-ok');
    ok.disabled = selected.size === 0;
    ok.textContent = `确认入账（${selected.size}）`;
    localizeSubtree(box);
  };
  paint();

  document.getElementById('rec-ok').onclick = () => {
    const ids = [...selected];
    close();
    confirmRecurring(ids);
  };
  showDynamicSheet(box, '[data-r]');
}

function openRecEditor(rec) {
  if (!document.body) return;
  const isNew = !rec;
  const r = rec ? { ...rec } : { id: '', name: '', amount: 0, env: (spends()[0] || {}).id || '', day: 1, currency: SP() };
  const old = document.getElementById('rec-edit');
  if (old) old.remove();

  const box = document.createElement('div');
  box.id = 'rec-edit';
  box.className = 'sheet';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `<div class="sheet-panel" role="dialog" aria-modal="true" aria-label="固定支出">
    <div class="grabber"></div>
    <h3 style="margin:0 0 12px;font-size:1.125rem">${isNew ? '添加固定支出' : '编辑固定支出'}</h3>
    <div class="row"><label>名称</label><input id="rc-name" type="text" maxlength="12" value="${escapeHtml(r.name)}" placeholder="AI 订阅" aria-label="名称"></div>
    <div class="row"><label>金额</label><input id="rc-amount" type="number" inputmode="decimal" min="0" step="1" value="${r.amount || ''}" aria-label="金额"></div>
    <div class="row"><label>信封</label>
      <select id="rc-env" aria-label="信封">${spends().map(e => `<option value="${e.id}" ${e.id === r.env ? 'selected' : ''}>${escapeHtml(e.name)}</option>`).join('')}</select>
    </div>
    <div class="row"><label>每月几号</label><input id="rc-day" type="number" inputmode="numeric" min="1" max="28" value="${r.day || 1}" aria-label="每月几号"></div>
    <div class="row"><label>币种</label>
      <select id="rc-cur" aria-label="币种">${Object.keys(CURS).map(k => `<option value="${k}" ${k === (r.currency || SP()) ? 'selected' : ''}>${CURS[k].sym}</option>`).join('')}</select>
    </div>
    <button class="primary" id="rc-save" style="margin-top:14px">保存</button>
    ${isNew ? '' : '<button class="ghost danger" id="rc-del">删除这条固定支出</button>'}
    <button class="ghost" id="rc-cancel">取消</button>
  </div>`;
  document.body.appendChild(box);

  const close = () => closeDynamicSheet(box);
  box.addEventListener('click', e => { if (e.target === box) close(); });
  document.getElementById('rc-cancel').onclick = close;

  document.getElementById('rc-save').onclick = () => {
    const name = document.getElementById('rc-name').value.trim() || '固定支出';
    const amount = round2(Number(document.getElementById('rc-amount').value) || 0);
    const env = document.getElementById('rc-env').value;
    const day = Math.min(28, Math.max(1, Number(document.getElementById('rc-day').value) || 1));
    const currency = document.getElementById('rc-cur').value;
    if (!(amount > 0) || !env) { toast('金额和信封都要填'); return; }
    if (!Array.isArray(S.settings.recurring)) S.settings.recurring = [];
    if (isNew) {
      S.settings.recurring.push({ id: uid(), name, amount, env, day, currency });
    } else {
      const t = S.settings.recurring.find(x => x.id === r.id);
      if (t) { t.name = name; t.amount = amount; t.env = env; t.day = day; t.currency = currency; }
    }
    save(); close(); render(false); toast('已保存');
  };

  if (!isNew) {
    document.getElementById('rc-del').onclick = () => {
      S.settings.recurring = recurringList().filter(x => x.id !== r.id);
      save(); close(); render(false); toast('已删除');
    };
  }
  showDynamicSheet(box, '#rc-name');
}

function pad2(n) { return String(n).padStart(2, '0'); }

/* 导出 .ics：日历每天到点提醒，弥补网页无法定时推送 */
function exportICS() {
  if (!document.body) return;
  const t = S.settings.reminderTime || '21:30';
  const parts = t.split(':');
  const hh = Math.min(23, Math.max(0, parseInt(parts[0], 10) || 21));
  const mm = Math.min(59, Math.max(0, parseInt(parts[1], 10) || 30));

  const start = new Date();
  start.setHours(hh, mm, 0, 0);
  if (start.getTime() < Date.now()) start.setDate(start.getDate() + 1);
  const end = new Date(start.getTime() + 10 * 60000);

  const dt = x => `${x.getFullYear()}${pad2(x.getMonth() + 1)}${pad2(x.getDate())}T${pad2(x.getHours())}${pad2(x.getMinutes())}00`;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  const T = s => (typeof I18n !== 'undefined' ? I18n.t(s) : s);
  const title = T('记一笔 · Jar');
  const desc = T('今天花了多少？打开 Jar 记一笔，看一眼今天还能花多少。');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Jar//Reminder//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:jar-reminder-${stamp}@local`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${dt(start)}`,
    `DTEND:${dt(end)}`,
    'RRULE:FREQ=DAILY',
    `SUMMARY:${title.replace(/,/g, '\\,')}`,
    `DESCRIPTION:${desc.replace(/,/g, '\\,')}`,
    'BEGIN:VALARM',
    'TRIGGER:PT0M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${title.replace(/,/g, '\\,')}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const enc = new TextEncoder();
  const folded = lines.map(line => {
    let out = '', cur = '';
    for (const ch of line) {
      if (enc.encode(cur + ch).length > 73) { out += cur + '\r\n '; cur = ch; }
      else cur += ch;
    }
    return out + cur;
  }).join('\r\n');

  const blob = new Blob([folded], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'jar-reminder.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(T('已导出，用日历打开'));
}

/* ---------------- 设置 ---------------- */
function syncCardHtml() {
  const probe = '<p class="footnote"><a href="selftest.html" style="color:var(--blue)">连接自检</a>（登录不上时点这里）</p>';
  if (typeof JarSync === 'undefined') {
    return '<p class="footnote" style="margin:14px 0">同步模块未加载。</p>' + probe;
  }
  if (JarSync.isLoggedIn()) {
    return `<div class="row"><label>已登录</label><b>${escapeHtml(JarSync.email())}</b></div>
      <button class="ghost" id="sync-now">立即同步</button>
      <button class="ghost" id="sync-out">退出登录</button>
      <p class="footnote">账目会同步到云端；换设备登录同一个邮箱即可取回。</p>` + probe;
  }
  return `<div class="row"><label>邮箱</label><input id="sync-email" type="email" placeholder="you@example.com" autocomplete="username" aria-label="邮箱"></div>
    <div class="row"><label>密码</label><input id="sync-pass" type="password" placeholder="至少 6 位" autocomplete="current-password" aria-label="密码"></div>
    <button class="ghost" id="sync-pass-in">登录</button>
    <button class="ghost" id="sync-pass-up">注册新账号</button>
    <p class="footnote">不用收邮件，直接进。忘了密码就在 Supabase 后台重置。</p>
    <p class="footnote" style="opacity:.7">或者用邮件链接（免费版每小时限几封）：</p>
    <button class="ghost" id="sync-in">发送登录链接</button>
    <div class="row" style="margin-top:10px"><label>登录链接</label><input id="sync-link" type="url" placeholder="邮件里的链接" aria-label="登录链接"></div>
    <button class="ghost" id="sync-link-in">用链接登录</button>` + probe;
}

const SETTINGS_PANES = {
  budget: '预算与信封',
  appearance: '外观与语言',
  reminder: '提醒',
  currency: '货币与汇率',
  sync: '同步与数据',
};
let settingsPane = 'root';
let lastSettingsPane = 'budget';

function openSettingsPane(pane) {
  if (!SETTINGS_PANES[pane]) return;
  lastSettingsPane = pane;
  settingsPane = pane;
  render(true);
  window.scrollTo(0, 0);
  const heading = document.getElementById('settings-title');
  if (heading) heading.focus({ preventScroll: true });
}

function renderSettingsHome() {
  const T = s => (typeof I18n !== 'undefined' ? I18n.t(s) : s);
  const st = S.settings;
  const scaleLabel = textScaleValue() === 2 ? '特大' : textScaleValue() === 1.5 ? '大' : '标准';
  const modeLabel = isTrack() ? '纯记账' : '预算';
  const signedIn = typeof JarSync !== 'undefined' && JarSync.isLoggedIn && JarSync.isLoggedIn();
  const rows = [
    ['budget', '预算与信封', `${T(modeLabel)} · ${envs().length} ${T('个信封')}`],
    ['appearance', '外观与语言', `${T('语言')} · ${T(scaleLabel)}`],
    ['reminder', '提醒', st.reminderTime || '21:30'],
    ['currency', '货币与汇率', `${st.incomeCurrency} → ${st.spendCurrency}`],
    ['sync', '同步与数据', signedIn ? T('已登录') : T('未登录')],
  ];
  app.innerHTML = `
    <div class="top"><div class="brand">${T('设置')}</div></div>
    <div class="card settings-index">
      ${rows.map(([id, label, summary]) => `<button type="button" class="settings-link" data-settings-pane="${id}">
        <span class="settings-link-main"><b>${T(label)}</b><small>${summary}</small></span>
        <span class="settings-chev" aria-hidden="true">›</span>
      </button>`).join('')}
    </div>
  `;
  document.querySelectorAll('[data-settings-pane]').forEach(b => {
    b.onclick = () => openSettingsPane(b.dataset.settingsPane);
  });
}

function renderSettings() {
  if (settingsPane === 'root' || !SETTINGS_PANES[settingsPane]) return renderSettingsHome();
  const cy = currentCycle();
  const st = S.settings;
  const T = s => (typeof I18n !== 'undefined' ? I18n.t(s) : s);
  const hiddenFor = pane => settingsPane === pane ? '' : ' hidden';

  app.innerHTML = `
    <div class="settings-head">
      <button type="button" class="settings-back" id="settings-back" aria-label="${T('返回设置')}">‹ <span>${T('设置')}</span></button>
      <h1 class="settings-heading" id="settings-title" tabindex="-1">${T(SETTINGS_PANES[settingsPane])}</h1>
    </div>

    <section class="settings-pane"${hiddenFor('appearance')}>
      <div class="section-title">你</div>
      <div class="card">
        <div class="row"><label>名字 / ID</label><input id="uid" type="text" maxlength="12" value="${escapeHtml(st.userId)}" aria-label="名字 / ID"></div>
        <div class="row"><label>应用名</label><input id="appname" type="text" maxlength="12" value="${escapeHtml(st.appName)}" aria-label="应用名"></div>
      </div>

      <div class="section-title">语言</div>
      <div class="card">
        <div class="seg" id="lang-seg">
          ${((typeof I18n !== 'undefined') ? I18n.LANGS : [{ id: 'zh-Hans', label: '简' }]).map(l => `<button data-lang="${l.id}" class="${st.lang === l.id ? 'on' : ''}">${l.label}</button>`).join('')}
        </div>
      </div>

      <div class="section-title">文字大小</div>
      <div class="card">
        <div class="seg" id="text-scale-seg" role="group" aria-label="文字大小">
          ${[[1, '标准'], [1.5, '大'], [2, '特大']].map(([v, label]) =>
            `<button type="button" data-text-scale="${v}" class="${textScaleValue() === v ? 'on' : ''}" aria-pressed="${textScaleValue() === v}">${label}</button>`).join('')}
        </div>
      </div>

      <div class="section-title">庆祝</div>
      <div class="card">
        <div class="row"><label>彩带与音效</label>
          <select id="celebrate" aria-label="彩带与音效">
            <option value="1" ${st.celebrate !== false ? 'selected' : ''}>开</option>
            <option value="0" ${st.celebrate === false ? 'selected' : ''}>关</option>
          </select>
        </div>
      </div>
    </section>

    <section class="settings-pane"${hiddenFor('reminder')}>
      <div class="section-title">提醒</div>
      <div class="card">
        <div class="row"><label>每天提醒时间</label><input id="rem-time" type="time" value="${st.reminderTime}" aria-label="每天提醒时间"></div>
        <button class="ghost" id="ics">导出日历提醒（.ics）</button>
        <p class="footnote">网页不能在后台推送。导出后导入手机日历，每天到点提醒你记一笔。</p>
      </div>
    </section>

    <section class="settings-pane"${hiddenFor('budget')}>
      <div class="section-title">模式</div>
      <div class="card">
        <div class="seg" id="mode-seg">
          <button data-mode="budget" class="${st.mode !== 'track' ? 'on' : ''}">预算</button>
          <button data-mode="track" class="${st.mode === 'track' ? 'on' : ''}">纯记账</button>
        </div>
        <p class="footnote">预算模式会算「今天还能花」；纯记账只统计花了多少，不设上限。切换不丢数据。</p>
      </div>

      <div class="section-title">${isTrack() ? '分类' : '信封'}</div>
      <div class="card">
        ${envs().map(e => `
          <div class="env-row">
            <button class="swatch" data-color="${e.id}" aria-label="换颜色"><span style="background:${e.color}"></span></button>
            <input class="en" data-rename="${e.id}" value="${escapeHtml(e.name)}" maxlength="8" aria-label="信封名称" ${e.kind === 'saving' ? 'disabled' : ''}>
            ${isTrack() ? '' : `<input class="ea" data-budget="${e.id}" type="number" inputmode="decimal" min="0" step="50" value="${round2(fromBase(cy.alloc[e.id] || 0, SP()))}" aria-label="本期信封预算">
            <button class="chip" data-fillbudget="${e.id}" aria-label="补足剩余">补</button>`}
            ${e.kind === 'saving' ? '<span class="lock">固定</span>' : `<button class="del" data-del="${e.id}" aria-label="删除">✕</button>`}
          </div>`).join('')}
        <button class="link-row" id="add-env">${isTrack() ? '添加分类' : '添加信封'}</button>
      </div>
      ${isTrack() ? '' : `<div class="card-foot"><span>合计</span><b id="set-total"></b></div>
      <div class="card-foot"><span>剩余</span><b id="set-left"></b></div>`}

      <div class="section-title">固定支出</div>
      <div class="card">
        ${recurringList().map(r => {
          const env = envs().find(e => e.id === r.env) || {};
          return `<button class="rec-row" data-rec="${r.id}">
            <span class="dot" style="background:${env.color || '#8A8F98'}"></span>
            <span class="rec-main">
              <span class="rec-name">${escapeHtml(r.name)}</span>
              <span class="rec-meta"><span>每月 ${r.day} 号</span> · <span>${escapeHtml(env.name || '')}</span></span>
            </span>
            <span class="rec-amt">${fmt(r.amount, r.currency || SP())}</span>
          </button>`;
        }).join('')}
        <button class="link-row" id="add-rec">添加固定支出</button>
      </div>

      <div class="section-title">周期</div>
      <div class="card">
        <div class="row"><label>到账方式</label>
          <select id="cycle-mode" aria-label="到账方式">
            <option value="monthly" ${st.cycleMode !== 'interval' ? 'selected' : ''}>每月固定日</option>
            <option value="interval" ${st.cycleMode === 'interval' ? 'selected' : ''}>每隔 N 天</option>
          </select>
        </div>
        <div class="row" id="row-startday" style="${st.cycleMode === 'interval' ? 'display:none' : ''}"><label>每月到账日</label><input id="set-day" type="number" min="1" max="31" value="${st.startDay}" aria-label="每月到账日"></div>
        <div class="row" id="row-interval" style="${st.cycleMode === 'interval' ? '' : 'display:none'}"><label>间隔天数</label><input id="set-interval" type="number" min="1" max="60" value="${st.intervalDays}" aria-label="间隔天数"></div>
      </div>
      <div class="card-foot"><span>当前一期</span><b>${cy.start} → ${cy.end}</b></div>
      <button class="ghost" id="new-cycle">现在开始新一期</button>

      <div class="section-title">本期生活费</div>
      <div class="card">
        <div class="row"><label>${T('本期生活费')} (${CURS[cy.incomeCurrency].sym})</label><input id="set-income" type="number" min="0" step="100" value="${cy.income}" aria-label="本期生活费"></div>
        <div class="sum"><span>折合</span><b>${M(cy.incomeBase)}</b></div>
      </div>
    </section>

    <section class="settings-pane"${hiddenFor('currency')}>
      <div class="section-title">货币</div>
      <div class="card">
        <div class="row" style="border-bottom:0;padding-bottom:0"><label>生活费货币</label></div>
        <div class="seg" id="inc-seg">
          ${Object.keys(CURS).map(k => `<button data-c="${k}" class="${k === st.incomeCurrency ? 'on' : ''}">${CURS[k].name}</button>`).join('')}
        </div>
        <div class="row" style="border-bottom:0;padding:14px 0 0"><label>花销货币</label></div>
        <div class="seg" id="sp-seg">
          ${Object.keys(CURS).map(k => `<button data-c="${k}" class="${k === st.spendCurrency ? 'on' : ''}">${CURS[k].name}</button>`).join('')}
        </div>
        ${st.incomeCurrency === st.spendCurrency ? '' : rateRowsHtml(st.rates, st.spendCurrency)}
        <p class="footnote" style="margin:12px 0 14px">两个可以选一样的；不一样时按汇率换算显示。</p>
      </div>
      <div class="card-foot"><span>上次核对</span><b>${st.ratesUpdated}（${staleDays()} 天前）</b></div>
      <button class="ghost" id="rate-today">现在核对</button>

      <div class="section-title">自动汇率</div>
      <div class="card">
        <div class="row"><label>自动获取</label>
          <select id="auto-rate" aria-label="自动获取最新汇率">
            <option value="1" ${st.autoRate ? 'selected' : ''}>开 · 每 12 小时</option>
            <option value="0" ${!st.autoRate ? 'selected' : ''}>关 · 只手动</option>
          </select>
        </div>
      </div>
      <div class="card-foot"><span>上次获取</span><b>${escapeHtml(rateMetaText())}</b></div>
      ${st.rateError ? `<div class="card-foot"><span>上次失败</span><b class="bad" style="font-size:0.6875rem;max-width:60%;text-align:right">${escapeHtml(st.rateError)}</b></div>` : ''}
      <p class="footnote">公开汇率接口（中国货币网，备用 open.er-api.com、jsDelivr），不需要 key，不上传你的数据。取不到就沿用上次；每 ${RATE_CHECK_DAYS} 天提醒核对一次。</p>
      <button class="ghost" id="fetch-rate">立即获取最新汇率</button>
    </section>

    <section class="settings-pane"${hiddenFor('sync')}>
      <div class="section-title">同步</div>
      <div class="card">
        ${syncCardHtml()}
      </div>

      <div class="section-title">数据</div>
      <div class="card">
        <a class="ghost" href="admin.html" target="_blank" rel="noopener"
           style="display:block;text-align:center;text-decoration:none;color:var(--blue)">打开后台看数据</a>
        <button class="ghost" id="do-copy">复制备份（换站时用）</button>
        <button class="ghost" id="do-paste">从剪贴板恢复</button>
        <button class="ghost" id="do-export">导出数据（JSON）</button>
        <button class="ghost" id="do-import">导入数据</button>
        <input type="file" id="file-input" accept="application/json" hidden>
        <button class="ghost danger" id="do-clear">清空全部数据</button>
      </div>

      <p class="hint">数据只存在这台设备的浏览器里。换设备或清缓存会丢，建议每周导出一次。</p>
      <p class="hint">换域名先导出数据，再到新域名导入；云同步则登录同一账号后点「立即同步」。</p>
      <p class="hint" style="text-align:center;margin-top:18px;opacity:.6">${T('版本')} ${BUILD}</p>
      <p class="hint">不收集任何账目数据。匿名统计默认关闭；即使开启，也只记录页面访问次数和「完成设置 / 记一笔」两个动作，不含金额、备注、分类。开启「请勿追踪」时不发任何统计。</p>
    </section>
  `;

  const el = id => document.getElementById(id);
  el('settings-back').onclick = () => {
    settingsPane = 'root';
    render(true);
    window.scrollTo(0, 0);
    const trigger = document.querySelector(`[data-settings-pane="${lastSettingsPane}"]`);
    if (trigger) trigger.focus({ preventScroll: true });
  };

  const refreshTotal = () => {
    const totalEl = el('set-total');
    if (!totalEl) return;
    let t = 0;
    document.querySelectorAll('[data-budget]').forEach(i => t += round2((Number(i.value) || 0) * rateOf(SP())));
    el('set-total').textContent = M(t);
    el('set-total').classList.toggle('bad', t > cy.incomeBase);
    const rest = round2(fromBase(cy.incomeBase, SP()) - fromBase(t, SP()));
    const leftEl = el('set-left');
    if (leftEl) {
      leftEl.textContent = M(Math.abs(cy.incomeBase - t));
      leftEl.classList.toggle('bad', rest < -0.005);
    }
  };
  refreshTotal();

  document.querySelectorAll('[data-fillbudget]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.fillbudget;
      const total = fromBase(cy.incomeBase, SP());
      let others = 0;
      document.querySelectorAll('[data-budget]').forEach(i => {
        if (i.dataset.budget !== id) others += Number(i.value) || 0;
      });
      const rest = Math.max(0, round2(total - others));
      const inp = document.querySelector(`[data-budget="${id}"]`);
      if (inp) {
        inp.value = rest;
        cy.alloc[id] = round2(rest * rateOf(SP()));
        save(); refreshTotal(); haptic();
      }
    };
  });

  document.querySelectorAll('[data-budget]').forEach(i => {
    i.oninput = () => { cy.alloc[i.dataset.budget] = round2((Number(i.value) || 0) * rateOf(SP())); save(); refreshTotal(); };
  });
  document.querySelectorAll('[data-rec]').forEach(b => {
    b.onclick = () => {
      const r = recurringList().find(x => x.id === b.dataset.rec);
      if (r) openRecEditor(r);
    };
  });
  const addRec = el('add-rec');
  if (addRec) addRec.onclick = () => openRecEditor();
  document.querySelectorAll('[data-rename]').forEach(i => {
    i.onchange = () => {
      const e = envs().find(x => x.id === i.dataset.rename);
      if (e) { e.name = i.value.trim() || e.name; save(); toast('改名了'); }
    };
  });
  document.querySelectorAll('[data-color]').forEach(b => {
    b.onclick = () => {
      const e = envs().find(x => x.id === b.dataset.color);
      if (!e) return;
      const i = PALETTE.indexOf(e.color);
      e.color = PALETTE[(i + 1) % PALETTE.length];
      save();
      const sw = b.querySelector('span');
      if (sw) sw.style.background = e.color;
    };
  });
  document.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = () => {
      const id = b.dataset.del;
      const used = S.txs.some(t => t.env === id || t.from === id || t.to === id);
      if (used) { toast('这个信封已经有记录了，删不了'); return; }
      S.settings.envelopes = envs().filter(e => e.id !== id);
      save(); toast('删掉了'); render(false);
    };
  });
  el('add-env').onclick = () => {
      S.settings.envelopes.push(newEnv('新信封'));
    save(); render(false);
      toast('加了一个，改名吧');
  };

  el('uid').onchange = e => { st.userId = e.target.value.trim(); save(); };
  el('appname').onchange = e => { st.appName = e.target.value.trim() || 'Jar'; save(); };
  document.querySelectorAll('#lang-seg button').forEach(b => {
    b.onclick = () => { st.lang = b.dataset.lang; save(); render(true); };
  });
  document.querySelectorAll('#text-scale-seg button').forEach(b => {
    b.onclick = () => {
      st.textScale = Number(b.dataset.textScale);
      save();
      render(true);
      const active = document.querySelector(`#text-scale-seg [data-text-scale="${st.textScale}"]`);
      if (active) active.focus({ preventScroll: true });
    };
  });
  document.querySelectorAll('#mode-seg button').forEach(b => {
    b.onclick = () => {
      st.mode = b.dataset.mode === 'track' ? 'track' : 'budget';
      save();
      render(true);
      toast(st.mode === 'track' ? '已切到纯记账' : '已切到预算模式');
    };
  });
  el('celebrate').onchange = e => {
    st.celebrate = e.target.value === '1';
    save();
    toast(st.celebrate ? '已开启' : '已关闭');
  };
  el('rem-time').onchange = e => { st.reminderTime = e.target.value || '21:30'; save(); };
  el('ics').onclick = exportICS;

  const si = el('sync-in');
  if (si) si.onclick = async () => {
    const email = (el('sync-email').value || '').trim();
    if (!email) { toast('先填邮箱'); return; }
    si.disabled = true;
    const r = await JarSync.login(email);
    si.disabled = false;
    toast(r.ok ? '登录链接已发送，去邮箱点开' : ('发送失败：' + r.error));
  };

  const pwIn = el('sync-pass-in');
  if (pwIn) pwIn.onclick = async () => {
    const email = (el('sync-email').value || '').trim();
    const pass = el('sync-pass').value || '';
    if (!email || !pass) { toast('邮箱和密码都要填'); return; }
    pwIn.disabled = true;
    const r = await JarSync.signIn(email, pass);
    pwIn.disabled = false;
    if (r.ok) { render(true); toast('已登录'); }
    else toast('登录失败：' + r.error);
  };

  const pwUp = el('sync-pass-up');
  if (pwUp) pwUp.onclick = async () => {
    const email = (el('sync-email').value || '').trim();
    const pass = el('sync-pass').value || '';
    if (!email || pass.length < 6) { toast('邮箱要填，密码至少 6 位'); return; }
    pwUp.disabled = true;
    const r = await JarSync.signUp(email, pass);
    pwUp.disabled = false;
    if (r.ok) { render(true); toast('账号已创建，已登录'); }
    else toast(r.error);
  };
  const sl = el('sync-link-in');
  if (sl) sl.onclick = async () => {
    const link = (el('sync-link').value || '').trim();
    if (!link) { toast('先把邮件里的链接粘进来'); return; }
    sl.disabled = true;
    const r = await JarSync.loginWithLink(link);
    sl.disabled = false;
    if (r.ok) { render(true); toast('已登录'); }
    else toast('登录失败：' + r.error);
  };
  const so = el('sync-out');
  if (so) so.onclick = async () => { await JarSync.logout(); render(true); toast('已退出'); };
  const sn = el('sync-now');
  if (sn) sn.onclick = async () => {
    toast('同步中…');
    const r = await JarSync.sync(S);
    if (r && r.ok) persistLocal();
    render(false);
    toast(r.ok ? '同步完成' : ('同步失败：' + r.error));
  };
  document.querySelectorAll('#inc-seg button').forEach(b => {
    b.onclick = () => { st.incomeCurrency = b.dataset.c; save(); render(false); };
  });
  document.querySelectorAll('#sp-seg button').forEach(b => {
    b.onclick = () => { st.spendCurrency = b.dataset.c; save(); render(false); };
  });
  document.querySelectorAll('[data-rate]').forEach(i => {
    i.onchange = () => { readRateInputs(st.rates, SP()); save(); toast('汇率已更新'); };
  });
  el('rate-today').onclick = openRateSheet;

  const doFetch = () => {
    toast('正在获取…');
    fetchRates().then(r => {
      render(false);
        toast(r.ok ? '已更新：' + r.source : '获取失败，沿用上次');
    });
  };
  el('fetch-rate').onclick = doFetch;
  el('auto-rate').onchange = e => {
    st.autoRate = e.target.value === '1';
    save();
      toast(st.autoRate ? '已开启自动汇率' : '已关闭，改为手动');
    if (st.autoRate) doFetch();
  };

  el('set-day').onchange = e => {
    st.startDay = Math.min(31, Math.max(1, Number(e.target.value) || 1));
    save(); toast('到账日已更新'); render(false);
  };
  el('set-interval').onchange = e => {
    st.intervalDays = Math.max(1, Number(e.target.value) || 7);
    save(); toast('间隔已更新，下一期起生效');
  };
  el('cycle-mode').onchange = e => {
    st.cycleMode = e.target.value === 'interval' ? 'interval' : 'monthly';
    save(); toast('到账方式已更新'); render(false);
  };
  el('new-cycle').onclick = () => { startNewCycleNow(); };
  el('set-income').onchange = e => {
    const v = Number(e.target.value) || 0;
    cy.income = v;
    cy.incomeRate = rateOf(cy.incomeCurrency);
    cy.incomeBase = round2(v * cy.incomeRate);
    st.income = v;
    save(); toast('生活费已更新'); render(false);
  };

  el('back') && (el('back').onclick = () => { route = 'home'; render(true); });

  el('do-copy').onclick = async () => {
    const text = JSON.stringify(S);
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制，去新站点粘贴');
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); toast('已复制，去新站点粘贴'); }
      catch (e2) { toast('复制失败，用「导出数据」吧'); }
      ta.remove();
    }
  };
  el('do-paste').onclick = async () => {
    try {
      const txt = await navigator.clipboard.readText();
      const data = JSON.parse(txt);
      if (!data.settings || !Array.isArray(data.txs)) throw new Error('bad');
      if (!confirm('导入会覆盖本机当前账本，建议先导出备份。继续？')) return;
      if (!applyImportedBackup(data)) return;
      render(true); toast('导入成功');
    } catch (e) {
      toast('剪贴板里没有有效的备份');
    }
  };

  el('do-export').onclick = () => {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(S.settings.appName || 'jar').toLowerCase()}-${iso(new Date())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  el('do-import').onclick = () => el('file-input').click();
  el('file-input').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = JSON.parse(r.result);
        if (!data.settings || !Array.isArray(data.txs)) throw new Error('格式不对');
        if (!confirm('导入会覆盖本机当前账本，建议先导出备份。继续？')) return;
        if (!applyImportedBackup(data)) return;
        route = 'home'; render(true); toast('导入成功');
      } catch (err) { toast('导入失败：不是有效的备份文件'); }
      finally { e.target.value = ''; }
    };
    r.onerror = () => { toast('导入失败：不是有效的备份文件'); e.target.value = ''; };
    r.readAsText(f);
  };
  el('do-clear').onclick = async () => {
    const loggedIn = typeof JarSync !== 'undefined' && JarSync.isLoggedIn();
    const msg = loggedIn
      ? '清空这台设备上的所有账目和设置，并退出同步登录？云端已有的备份不会被删除。'
      : '清空所有账目和设置？这个操作不能撤销。';
    if (!confirm(msg)) return;
    /* 清完如果还带着登录态，下一次同步会把云端的旧账再拉回来 → 这里连同登录态一起退出 */
    if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
    localStorage.removeItem(KEY);
    S = null; route = 'home'; render(true);
    if (loggedIn) { try { await JarSync.logout(); } catch (e) {} }
  };
}

/* ---------------- 动效 ---------------- */
/* 只从上一个值滚到新值；首次从 0。减动效时直接写值。 */
function animateNumber(el, target) {
  if (!el) return;
  const txt = v => {
    const n = Math.abs(v);
    const digits = Math.abs(n - Math.round(n)) < 0.005 ? 0 : 2;
    return n.toLocaleString('en-HK', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  };
  if (reduceMotion()) { el.textContent = txt(target); lastAllow = target; return; }
  const from = lastAllow == null ? 0 : lastAllow;
  lastAllow = target;
  if (Math.abs(target - from) < 0.01) { el.textContent = txt(target); return; }
  const dur = 420, t0 = performance.now();
  const step = t => {
    const p = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = txt(from + (target - from) * e);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------------- 工具 ---------------- */
let toastTimer;
function toast(msg, action) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  if (action && action.label) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.style.cssText = 'margin-left:12px;color:var(--tint);font-weight:600;padding:2px 4px';
    b.onclick = () => {
      clearTimeout(toastTimer);
      t.classList.remove('show', 'has-action');
      action.fn();
    };
    t.appendChild(b);
  }
  t.classList.toggle('has-action', !!(action && action.label));
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show', 'has-action'), action ? 4200 : 2000);
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------------- 埋点 ---------------- */
/* 只上报动作名，不带金额、备注、分类。没配 ID 或用户开了 DNT 就什么都不发。 */
function analyticsEnabled() {
  return ANALYTICS_ENABLED && UMAMI_ID && UMAMI_ID !== 'YOUR_UMAMI_ID' && navigator.doNotTrack !== '1';
}
function initAnalytics() {
  if (!analyticsEnabled() || !document.head) return;
  const s = document.createElement('script');
  s.defer = true;
  s.src = 'https://cloud.umami.is/script.js';
  s.setAttribute('data-website-id', UMAMI_ID);
  s.onerror = () => s.remove();
  document.head.appendChild(s);
}
function track(event) {
  try {
    if (analyticsEnabled() && window.umami && typeof window.umami.track === 'function') {
      window.umami.track(event);
    }
  } catch (e) {}
}

/* ---------------- 庆祝 ---------------- */
function confetti() {
  if (reduceMotion() || !document.body) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  document.body.appendChild(c);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = window.innerWidth * dpr;
  c.height = window.innerHeight * dpr;
  const ctx = c.getContext('2d');
  if (!ctx) { c.remove(); return; }
  ctx.scale(dpr, dpr);

  const colors = ['#FF9500', '#FF3B30', '#34C759', '#007AFF', '#FFCC00', '#AF52DE'];
  const W = window.innerWidth, H = window.innerHeight;
  const parts = [];
  for (let i = 0; i < 90; i++) {
    parts.push({
      x: W / 2 + (Math.random() - 0.5) * 140,
      y: H * 0.34,
      vx: (Math.random() - 0.5) * 11,
      vy: -Math.random() * 13 - 4,
      s: 4 + Math.random() * 6,
      a: Math.random() * Math.PI,
      va: (Math.random() - 0.5) * 0.35,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 0,
    });
  }

  const t0 = performance.now();
  const frame = t => {
    ctx.clearRect(0, 0, W, H);
    parts.forEach(p => {
      p.vy += 0.36; p.x += p.vx; p.y += p.vy; p.a += p.va; p.life += 1 / 60;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.a);
      ctx.globalAlpha = Math.max(0, 1 - p.life / 1.7);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.62);
      ctx.restore();
    });
    if (t - t0 < 1800) requestAnimationFrame(frame);
    else c.remove();
  };
  requestAnimationFrame(frame);
}

let audioCtx = null;
function chime() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    const play = () => {
      const now = audioCtx.currentTime;
      [880, 1318].forEach((f, i) => {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'sine';
        o.frequency.value = f;
        const at = now + i * 0.13;
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(0.16, at + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0008, at + 0.55);
        o.connect(g); g.connect(audioCtx.destination);
        o.start(at); o.stop(at + 0.6);
      });
    };
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().then(play).catch(() => {
        const once = () => { audioCtx.resume().then(play).catch(() => {}); window.removeEventListener('pointerdown', once); };
        window.addEventListener('pointerdown', once, { once: true });
      });
    } else {
      play();
    }
  } catch (e) {}
}

function celebrate(kind) {
  if (S && S.settings && S.settings.celebrate === false) return;
  confetti();
  chime();
  haptic();
  const msg = kind === 'cycle' ? '上期没超支，继续保持 🎉' : '预算设好了 🎉';
  toast(typeof I18n !== 'undefined' ? I18n.t(msg) : msg);
}

/* 新一期开始、上一期没超支 → 庆祝一次 */
function maybeCelebrateNewCycle() {
  if (!S || !S.settings) return;
  const today = iso(new Date());
  const done = Object.values(S.cycles)
    .filter(c => c.end < today)
    .sort((a, b) => a.end.localeCompare(b.end))
    .pop();
  if (!done || S.settings.celebratedCycle === done.id) return;

  S.settings.celebratedCycle = done.id;
  save();

  const list = envTotals(done).filter(e => e.kind === 'spend');
  const spent = list.reduce((s, e) => s + e.spent, 0);
  const budget = list.reduce((s, e) => s + e.budget, 0);
  if (budget > 0 && spent <= budget) setTimeout(() => celebrate('cycle'), 420);
}

/* ---------------- 启动 ---------------- */
/* 启动动画：640ms，点击可跳过，减弱动效时直接消失。不阻塞任何操作。 */
function hideSplash() {
  const s = document.getElementById('splash');
  if (!s) return;
  const word = s.querySelector('.splash-word');
  if (word && S && S.settings && S.settings.appName) word.textContent = S.settings.appName;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    s.classList.add('done');
    setTimeout(() => { if (s.parentNode) s.remove(); }, 300);
  };
  s.addEventListener('click', finish);
  setTimeout(finish, reduceMotion() ? 180 : 640);
}

function fatal(err) {
  const sp = document.getElementById('splash');
  if (sp) sp.remove();
  const msg = String((err && err.message) || err || '未知错误');
  app.innerHTML = `<div class="err">
    <h3>页面出错了</h3>
    <pre>${escapeHtml(msg)}</pre>
    <p class="hint" style="text-align:left">把这段文字发给我就能定位。也可以清空数据重来。</p>
    <button class="ghost danger" id="fatal-clear">清空数据并重试</button>
  </div>`;
  const b = document.getElementById('fatal-clear');
  if (b) b.onclick = () => { localStorage.removeItem(KEY); location.reload(); };
}
function safeRender() {
  try { render(true); } catch (e) { console.error(e); fatal(e); }
}
window.addEventListener('error', e => fatal(e.error || e.message));
window.addEventListener('unhandledrejection', e => fatal(e.reason));

safeRender();
hideSplash();
initAnalytics();
maybeAutoFetch();
maybeCelebrateNewCycle();
if (typeof JarSync !== 'undefined') {
  JarSync.init().then(ok => {
    if (ok && JarSync.isLoggedIn() && S) {
      JarSync.sync(S).then(r => { if (r && r.ok) { persistLocal(); render(false); } }).catch(() => {});
    }
  }).catch(() => {});
}
/* iOS 风格：滚动时给吸顶标题加分隔线 */
window.addEventListener('scroll', () => {
  const t = document.querySelector && document.querySelector('.top');
  if (!t) return;
  const y = window.scrollY || 0;
  t.classList.toggle('scrolled', y > 4);
  t.classList.toggle('compact', y > 44);
}, { passive: true });

/* 底部标签切换：iOS 的 tab 是瞬时切换，不做转场 */
const tabbarEl = document.getElementById('tabbar');
if (tabbarEl) {
  tabbarEl.addEventListener('click', e => {
    const btn = e.target.closest && e.target.closest('button[data-tab]');
    if (!btn) return;
    const t = btn.dataset.tab;
    if (t === route) {
      if (t === 'settings' && settingsPane !== 'root') {
        settingsPane = 'root';
        window.scrollTo(0, 0);
        render(false);
      }
      return;
    }
    if (t === 'settings') settingsPane = 'root';
    route = t;
    window.scrollTo(0, 0);
    render(false);
  });
}
const scanFileEl = document.getElementById('scan-file');
if (scanFileEl) {
  scanFileEl.onchange = () => {
    const files = Array.from(scanFileEl.files || []);
    scanFileEl.value = '';
    if (files.length) startScreenshotScan(files);
  };
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
