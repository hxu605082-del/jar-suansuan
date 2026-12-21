/* Jar 同步层：Supabase 邮箱魔法链接登录 + 账目双向同步
   设计原则：
   1. 本地仍是唯一写入源，网络只在后台搬运；没登录/断网时 App 完全照常。
   2. 推送用 upsert，拉取只补本地缺的（不做互相覆盖，避免冲突逻辑出错）。
   3. 远端 id 统一加 "<uid>:" 前缀，避免不同用户的 'c2026-11-05' 撞主键。 */

(function (global) {
  const SUPA_URL = 'https://oyjrfqbqpyjuqiavkxez.supabase.co';
  const SUPA_KEY = 'sb_publishable_DRVBTuCnhywBB-rrnUQqrA_-Swwj8_u';
  const CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';

  let client = null;
  let user = null;
  let loading = null;
  let lastError = '';
  const subs = [];

  const emit = () => subs.forEach(fn => { try { fn(); } catch (e) {} });

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('CDN 加载失败'));
      document.head.appendChild(s);
    });
  }

  async function init() {
    if (client) return true;
    if (loading) return loading;
    loading = (async () => {
      try {
        if (!global.supabase) await loadScript(CDN);
        if (!global.supabase) throw new Error('supabase-js 不可用');
        client = global.supabase.createClient(SUPA_URL, SUPA_KEY, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
        });
        const { data } = await client.auth.getSession();
        user = data && data.session ? data.session.user : null;
        client.auth.onAuthStateChange((_e, session) => {
          user = session ? session.user : null;
          emit();
        });
        return true;
      } catch (e) {
        lastError = e.message || String(e);
        return false;
      } finally { loading = null; }
    })();
    return loading;
  }

  const emailOf = () => (user ? user.email : '');
  const isLoggedIn = () => !!user;

  async function login(email) {
    if (!(await init())) return { ok: false, error: lastError || '无法连接' };
    const redirect = location.origin + location.pathname;
    const { error } = await client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: redirect, shouldCreateUser: true },
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  async function logout() {
    if (!client) return;
    await client.auth.signOut();
    user = null;
    emit();
  }

  /* 密码登录：不依赖邮件发送，适合免费版邮件限流的情况 */
  async function signIn(email, password) {
    if (!(await init())) return { ok: false, error: lastError || '无法连接' };
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) return { ok: false, error: error.message };
    user = data.session ? data.session.user : null;
    emit();
    return { ok: true };
  }

  async function signUp(email, password) {
    if (!(await init())) return { ok: false, error: lastError || '无法连接' };
    const { data, error } = await client.auth.signUp({ email, password });
    if (error) return { ok: false, error: error.message };
    if (!data.session) {
      return { ok: false, error: '这个项目要求邮箱验证。去 Supabase → Authentication → Sign In / Providers → Email，把 Confirm email 关掉再试。' };
    }
    user = data.session.user;
    emit();
    return { ok: true, created: true };
  }

  /* 兜底：邮件里的链接跳错域名时，把链接粘回来解析令牌 */
  async function loginWithLink(link) {
    if (!(await init())) return { ok: false, error: lastError || '无法连接' };
    let url;
    try { url = new URL(link); } catch (e) { return { ok: false, error: '不是有效链接' }; }
    const hash = url.hash && url.hash.startsWith('#') ? url.hash.slice(1) : '';
    const hp = new URLSearchParams(hash);
    const access = hp.get('access_token');
    const refresh = hp.get('refresh_token');
    const code = url.searchParams.get('code');
    const errDesc = hp.get('error_description') || url.searchParams.get('error_description');
    if (errDesc) return { ok: false, error: decodeURIComponent(errDesc.replace(/\+/g, ' ')) };

    if (access && refresh) {
      const { error } = await client.auth.setSession({ access_token: access, refresh_token: refresh });
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    }
    if (code) {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (error) return { ok: false, error: '链接已在别的浏览器用过或已过期（' + error.message + '）' };
      return { ok: true };
    }
    return { ok: false, error: '链接里没有登录令牌，确认复制的是邮件里的按钮链接' };
  }

  async function push(S) {
    if (!client || !user) return { ok: false, error: '未登录' };
    const uid = user.id;
    const st = S.settings || {};
    const ledgerId = 'u_' + uid;

    const { error: e1 } = await client.from('ledgers').upsert({
      id: ledgerId, owner: uid, name: st.appName || 'Jar',
      income_currency: st.incomeCurrency || 'HKD',
      spend_currency: st.spendCurrency || 'HKD',
    });
    if (e1) return { ok: false, error: e1.message };

    const cycles = Object.values(S.cycles || {}).map(c => ({
      id: uid + ':' + c.id, ledger_id: ledgerId, owner: uid,
      start_date: c.start, end_date: c.end,
      income: Number(c.income) || 0,
      income_currency: c.incomeCurrency || 'HKD',
      income_base: Number(c.incomeBase) || 0,
      alloc: c.alloc || {}, confirmed: !!c.confirmed,
      updated_at: new Date().toISOString(),
    }));
    if (cycles.length) {
      const { error } = await client.from('cycles').upsert(cycles);
      if (error) return { ok: false, error: error.message };
    }

    const tomb = Object.values(S.tombstones || {});
    const toRemote = (t, deleted) => ({
      id: uid + ':' + t.id, ledger_id: ledgerId, owner: uid,
      cycle_id: t.cycle ? uid + ':' + t.cycle : null,
      env: t.env || null, kind: t.type || 'exp',
      amount: Number(t.amount) || 0,
      currency: t.currency || 'HKD',
      rate: Number(t.rate) || 1,
      base: Number(t.base) || Number(t.amount) || 0,
      note: t.note || null,
      occurred_at: t.at,
      deleted,
      updated_at: new Date().toISOString(),
    });
    /* txs 里是正常记录；tombstones 是已删除的流水，推 deleted:true 而不是硬删。
       这样离线删除也不会被下一次 pull 复活。 */
    const txs = (S.txs || []).map(t => toRemote(t, false)).concat(tomb.map(t => toRemote(t, true)));
    if (txs.length) {
      const { error } = await client.from('txs').upsert(txs);
      if (error) return { ok: false, error: error.message };
    }
    if (tomb.length && S.tombstones) tomb.forEach(t => { delete S.tombstones[t.id]; });
    return { ok: true };
  }

  async function pull(S) {
    if (!client || !user) return { ok: false, error: '未登录' };
    const uid = user.id;
    const strip = id => (typeof id === 'string' && id.startsWith(uid + ':') ? id.slice(uid.length + 1) : id);

    const { data: cs, error: e1 } = await client.from('cycles').select('*').eq('owner', uid);
    if (e1) return { ok: false, error: e1.message };
    const { data: ts, error: e2 } = await client.from('txs').select('*').eq('owner', uid);
    if (e2) return { ok: false, error: e2.message };

    let added = 0;
    S.cycles = S.cycles || {};
    (cs || []).forEach(c => {
      const id = strip(c.id);
      if (!S.cycles[id]) {
        S.cycles[id] = {
          id, start: c.start_date, end: c.end_date,
          income: Number(c.income) || 0,
          incomeCurrency: c.income_currency || 'HKD',
          incomeBase: Number(c.income_base) || 0,
          alloc: c.alloc || {}, confirmed: !!c.confirmed,
        };
        added++;
      }
    });

    S.txs = S.txs || [];
    const have = new Set(S.txs.map(t => t.id));
    (ts || []).forEach(t => {
      const id = strip(t.id);
      if (have.has(id) || t.deleted) return;
      S.txs.push({
        id, cycle: strip(t.cycle_id), env: t.env, type: t.kind || 'exp',
        amount: Number(t.amount) || 0, currency: t.currency || 'HKD',
        rate: Number(t.rate) || 1, base: Number(t.base) || 0,
        note: t.note || '', at: t.occurred_at,
      });
      added++;
    });
    return { ok: true, added };
  }

  async function removeTx(remoteId) {
    if (!client || !user) return;
    await client.from('txs').delete().eq('id', user.id + ':' + remoteId).eq('owner', user.id);
  }

  /* 只上报「今天记了几笔」，不含金额/备注/分类 */
  async function trackUsage(S) {
    if (!client || !user) return;
    const today = new Date();
    const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const count = (S.txs || []).filter(t => {
      const d = new Date(t.at);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === day;
    }).length;
    await client.from('usage_daily').upsert({ day, owner: user.id, tx_count: count });
  }

  async function sync(S) {
    const ok = await init();
    if (!ok) return { ok: false, error: lastError || '未初始化' };
    if (!user) return { ok: false, error: '未登录' };
    const p = await push(S);
    if (!p.ok) return p;
    const r = await pull(S);
    await trackUsage(S);
    return r;
  }

  global.JarSync = {
    init, login, logout, push, pull, sync, removeTx, trackUsage, loginWithLink, signIn, signUp,
    email: emailOf, isLoggedIn,
    onChange(fn) { subs.push(fn); },
    get error() { return lastError; },
  };
})(window);
