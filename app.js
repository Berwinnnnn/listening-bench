/* 听力练习工作台 · 单页应用（二加五加五加二十）
 * 数据存 localStorage：listeningbench.v1（带版本号），Gist 同步 listening.json
 * 与旧 study-bench（单词打卡）数据互不干扰，旧页通过 legacy/ iframe 嵌入
 */
(function () {
  'use strict';

  var K_DATA = 'listeningbench.v1';
  var K_SYNC = 'listeningbench.sync';
  var OLD_SYNC = 'studybench.sync';
  var GIST_FILE = 'listening.json';
  var API = 'https://api.github.com';
  var WD_S = ['日', '一', '二', '三', '四', '五', '六'];
  var APP_VERSION = 'v1.6.1 · 2027-01-02 21:03:47';
  var DB = null;

  /* ---------------- 工具 ---------------- */
  function $(id) { return document.getElementById(id); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function ds(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayStr() { return ds(new Date()); }
  function addDays(s, n) { var d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return ds(d); }
  function diffDays(a, b) { return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000); }
  function uid(p) { return (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function hhmm(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtDurShort(sec) { var m = Math.round((sec || 0) / 60); return (m <= 0 && sec > 0 ? 1 : m) + ' 分钟'; }
  function fmtDur(sec) {
    var m = Math.round((sec || 0) / 60);
    if (m < 60) return m + ' 分钟';
    var h = Math.floor(m / 60), r = m % 60;
    return h + ' 小时 ' + (r ? r + ' 分钟' : '');
  }
  function fmtClock(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var m = Math.floor(s / 60); s = s % 60;
    return pad(m) + ':' + pad(s);
  }
  function linkHtml(u) {
    u = String(u || '').trim();
    if (!u) return '';
    var href = '';
    if (/^https?:\/\//i.test(u)) href = u;
    else if (/^[\w-]+(\.[\w-]+)+([\/?#].*)?$/.test(u)) href = 'https://' + u;
    if (!href) return esc(u);
    return '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + esc(u) + '</a>';
  }
  function mmdd(s) { return s ? s.slice(5).replace('-', '/') : ''; }
  function clamp(n, a, b) { n = num(n, a); return Math.max(a, Math.min(b, n)); }

  /* ---------------- 数据模型 ---------------- */
  function blank() {
    return {
      v: 1, u: 0,
      config: { rounds: 4, perRound: 5, read: 5, retell: 5, theme: 's01', cfgU: 0, themeU: 0 },
      items: [], checkins: {}, checkinSig: {}, timer: null
    };
  }
  function validTheme(id) {
    var L = (window.SB_THEMES && window.SB_THEMES.list) || [];
    for (var i = 0; i < L.length; i++) if (L[i].id === id) return id;
    return (L[0] && L[0].id) || 's01';
  }
  function normConfig(c) {
    c = c || {};
    return {
      rounds: clamp(Math.round(num(c.rounds, 4)), 1, 10),
      perRound: clamp(Math.round(num(c.perRound, 5)), 1, 20),
      read: clamp(Math.round(num(c.read, 5)), 1, 20),
      retell: clamp(Math.round(num(c.retell, 5)), 1, 20),
      theme: validTheme(c.theme),
      cfgU: num(c.cfgU, 0), themeU: num(c.themeU, 0)
    };
  }
  function normItem(it) {
    it = it || {};
    var pl = it.plan || {};
    var plan = {
      rounds: clamp(Math.round(num(pl.rounds, 4)), 1, 20),
      perRound: clamp(Math.round(num(pl.perRound, 5)), 1, 50),
      read: clamp(Math.round(num(pl.read, 5)), 1, 50),
      retell: clamp(Math.round(num(pl.retell, 5)), 1, 50)
    };
    var rounds = Array.isArray(it.rounds) ? it.rounds.slice(0) : [];
    while (rounds.length < plan.rounds) rounds.push(0);
    rounds = rounds.slice(0, plan.rounds).map(function (n) {
      return clamp(Math.round(num(n, 0)), 0, plan.perRound);
    });
    var recs = (Array.isArray(it.records) ? it.records : []).map(function (r) {
      return {
        id: r.id || uid('r'), date: r.date || todayStr(),
        startTs: num(r.startTs, 0), endTs: num(r.endTs, 0),
        sec: Math.max(0, Math.round(num(r.sec, 0))), manual: !!r.manual, round: num(r.round, -1)
      };
    });
    /* 数据修正：v1.5.0 及之前「当天完成某轮后，计时/补记被记成下一轮」的记录，改回当天那一轮（只改这一种） */
    var _lrd = String(it.lastRoundDate || ''), _lr = num(it.lastRound, -1);
    if (_lrd && _lr >= 0) {
      recs.forEach(function (r) { if (r.date === _lrd && r.round > _lr) r.round = _lr; });
    }
    return {
      id: it.id || uid('i'),
      title: String(it.title || ''),
      link: String(it.link || ''),
      note: String(it.note || ''),
      start: /^\d{4}-\d{2}-\d{2}$/.test(it.start || '') ? it.start : todayStr(),
      createdAt: num(it.createdAt, Date.now()),
      u: num(it.u, 0),
      plan: plan,
      read: clamp(Math.round(num(it.read, 0)), 0, plan.read),
      retell: clamp(Math.round(num(it.retell, 0)), 0, plan.retell),
      rounds: rounds,
      records: recs,
      deleted: !!it.deleted,
      lastAct: String(it.lastAct || ''),
      lastRoundDate: String(it.lastRoundDate || ''),
      lastRound: num(it.lastRound, -1)
    };
  }
  function normTimer(t) {
    if (!t || !t.itemId) return null;
    return {
      itemId: String(t.itemId), firstStart: num(t.firstStart, Date.now()),
      startTs: num(t.startTs, 0), accum: Math.max(0, num(t.accum, 0)), paused: !!t.paused,
      round: (typeof t.round === 'number') ? t.round : null
    };
  }
  function norm(o) {
    if (!o || typeof o !== 'object') return blank();
    var b = blank();
    b.v = 1;
    b.u = num(o.u, 0);
    b.config = normConfig(o.config);
    b.items = (Array.isArray(o.items) ? o.items : []).map(normItem);
    var ck = o.checkins || {};
    Object.keys(ck).forEach(function (k) { if (/^\d{4}-\d{2}-\d{2}$/.test(k)) b.checkins[k] = num(ck[k], 1); });
    var cs = o.checkinSig || {};
    Object.keys(cs).forEach(function (k) { if (/^\d{4}-\d{2}-\d{2}$/.test(k)) b.checkinSig[k] = String(cs[k] || ''); });
    b.timer = normTimer(o.timer);
    return b;
  }
  function payloadDoc(db) {
    return { v: 1, u: db.u, config: db.config, items: db.items, checkins: db.checkins, checkinSig: db.checkinSig || {} };
  }
  function loadDB() {
    try {
      var raw = localStorage.getItem(K_DATA);
      if (raw) return norm(JSON.parse(raw));
    } catch (e) { }
    return blank();
  }
  function rawSave() {
    try { localStorage.setItem(K_DATA, JSON.stringify(DB)); } catch (e) { }
  }
  function save() { rawSave(); scheduleSync(); }

  /* ---------------- 派生计算 ---------------- */
  function liveItems() { return DB.items.filter(function (it) { return !it.deleted; }); }
  function getItem(id) {
    for (var i = 0; i < DB.items.length; i++) if (DB.items[i].id === id && !DB.items[i].deleted) return DB.items[i];
    return null;
  }
  function day0Done(it) {
    var p = it.plan;
    return it.read >= p.read && it.retell >= p.retell && (it.rounds[0] || 0) >= p.perRound;
  }
  function itemDone(it) {
    if (it.deleted) return true;
    if (!day0Done(it)) return false;
    for (var r = 1; r < it.plan.rounds; r++) if ((it.rounds[r] || 0) < it.plan.perRound) return false;
    return true;
  }
  function curRound(it) {
    if (!day0Done(it)) return -1;
    for (var r = 1; r < it.plan.rounds; r++) if ((it.rounds[r] || 0) < it.plan.perRound) return r;
    return -1;
  }
  /* 今天实际在做 / 刚做完的那一轮：今天已推进过一轮 → 就是那一轮（下一轮明天才轮到）；否则是第一个没做满的轮 */
  function todayRound(it) {
    if (!it || !day0Done(it)) return -1;
    if (it.lastRoundDate === todayStr() && it.lastRound >= 0) return it.lastRound;
    return curRound(it);
  }
  /* 补记/编辑时默认的轮次：选今天 → 今天的轮次；选别的日期 → 按原规则（第一个没做满的轮） */
  function roundForDate(it, date) {
    if (!it) return -1;
    if (date === todayStr()) return todayRound(it);
    return day0Done(it) ? curRound(it) : -1;
  }
  /* 已完成单位数：新学（第 1 轮）算 1 轮；新学没做完算 0 */
  function doneUnits(it) {
    if (!day0Done(it)) return 0;
    var p = it.plan, n = 1;
    for (var r = 1; r < p.rounds; r++) if ((it.rounds[r] || 0) >= p.perRound) n++;
    return n;
  }
  /* 逾期 = 还欠几轮：计划内截至今天该完成的轮数（封顶总轮数）− 已完成轮数 */
  function overdueDays(it, t) {
    var due = Math.min(it.plan.rounds, Math.max(0, diffDays(it.start, t)));
    return Math.max(0, due - doneUnits(it));
  }
  /* 今天该做：未完成的当前任务；应做日 = 开始日 + 已完成轮数（滚动） */
  function dueInfo(it, t) {
    if (it.deleted || itemDone(it)) return null;
    if (it.lastRoundDate === t) return null;
    if (it.start > t) return null;
    if (!day0Done(it)) return { stage: 'new', round: 0, overdue: overdueDays(it, t) };
    var r = curRound(it);
    if (r < 0) return null;
    var sd = addDays(it.start, r);
    if (sd > t) return null;
    return { stage: 'round', round: r, overdue: overdueDays(it, t) };
  }
  function pendingItems(t) {
    return liveItems().filter(function (it) { return !!dueInfo(it, t); });
  }
  function sumSec(it) {
    var s = 0; (it.records || []).forEach(function (r) { s += r.sec || 0; }); return s;
  }
  function todaySec() {
    var t = todayStr(), s = 0;
    liveItems().forEach(function (it) {
      (it.records || []).forEach(function (r) { if (r.date === t) s += r.sec || 0; });
    });
    return s;
  }
  function totalSec() {
    var s = 0; liveItems().forEach(function (it) { s += sumSec(it); }); return s;
  }
  function streak() {
    var n = 0, d = new Date();
    if (!DB.checkins[ds(d)]) d.setDate(d.getDate() - 1);
    while (DB.checkins[ds(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function hasActivityToday() {
    var t = todayStr();
    return liveItems().some(function (it) {
      if (it.start === t || it.lastAct === t) return true;
      return (it.records || []).some(function (r) { return r.date === t; });
    });
  }
  /* 今天任务状态指纹：进度 / 内容增删变了 → 已打卡也要可以再打一次 */
  function todaySig() {
    return liveItems().slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; })
      .map(function (it) { return it.id + ':' + it.read + ':' + it.retell + ':' + (it.rounds || []).join(','); }).join('|');
  }
  function checkinState() {
    var t = todayStr();
    var n = pendingItems(t).length;
    if (n > 0) return { k: 'pending', n: n };
    if (!hasActivityToday()) return { k: 'none' };
    if (DB.checkins[t]) {
      var sig = DB.checkinSig && DB.checkinSig[t];
      if (!sig || sig === todaySig()) return { k: 'done' };
      return { k: 'ready', again: true };
    }
    return { k: 'ready' };
  }

  /* 可编辑性（顺序硬锁 / 只有当前这一轮可改） */
  function canEditRead(it) { return !itemDone(it) && it.start <= todayStr(); }
  function canEditRetell(it) { return canEditRead(it) && it.read >= it.plan.read; }
  function roundState(it, r) {
    var p = it.plan, t = todayStr();
    if (itemDone(it)) return 'hist';
    if (r === 0) {
      if (it.read >= p.read && it.retell >= p.retell) {
        if ((it.rounds[0] || 0) >= p.perRound) return 'hist';
        return it.start <= t ? 'cur' : 'fut';
      }
      return 'fut';
    }
    if (!day0Done(it)) return 'fut';
    /* 今天已推进过一轮：今天不再推进，后面的轮次明天才轮到 */
    if (it.lastRoundDate === t && it.lastRound >= 0) return r <= it.lastRound ? 'hist' : 'fut';
    var cr = curRound(it);
    if (cr < 0) return 'hist';
    if (r < cr) return 'hist';
    if (r === cr) return addDays(it.start, r) <= t ? 'cur' : 'fut';
    return 'fut';
  }
  function canEditRound(it, r) {
    if (itemDone(it) || it.start > todayStr()) return false;
    if (r < 0 || r >= it.plan.rounds) return false;
    return roundState(it, r) === 'cur';
  }

  /* ---------------- 主题 ---------------- */
  /* 颜色工具：把 #RRGGBB 转 rgb / 取色相 / 两色混合 / 提亮压深，用来从主题色派生出“加分色 / 减分色” */
  function hex2rgb(h) {
    h = String(h || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (isNaN(n)) return [0, 0, 0];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgb2hex(r, g, b) {
    var f = function (v) { v = clamp(Math.round(v), 0, 255); return (v < 16 ? '0' : '') + v.toString(16); };
    return '#' + f(r) + f(g) + f(b);
  }
  function hueOf(hex) {
    var p = hex2rgb(hex), r = p[0] / 255, g = p[1] / 255, b = p[2] / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (d < 0.01) return -1;
    var h;
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
    return h;
  }
  function lumOf(hex) { var p = hex2rgb(hex); return (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / 255; }
  function mixHex(a, b, t) {
    var x = hex2rgb(a), y = hex2rgb(b);
    return rgb2hex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
  }
  /* 轮次 = 亮色；状态 = 深色实心。两层配色互不撞色 */
  var ROUND_LIGHT = ['#C62828', '#FB8C00', '#1E88E5', '#8E24AA', '#F2B807'];
  var ROUND_TX_LIGHT = ['#C62828', '#D06A00', '#1565C0', '#7B1FA2', '#8D6E00'];
  var ROUND_DARK = ['#F26D6D', '#FFA733', '#5AA9F0', '#B77BE0', '#FFD24D'];
  /* 皮肤动效语言 → 四种进度反馈节奏 */
  var MV_FAMILY = {
    stamp: 'stamp', slice: 'stamp', sticker: 'stamp',
    dream: 'float', ribbon: 'float', watercolor: 'float', petal: 'float', wind: 'float', cloud: 'float', vine: 'float', zodiac: 'float',
    doodle: 'bounce', marker: 'bounce', icons: 'bounce', chibi: 'bounce', cat: 'bounce',
    sweep: 'slide', skyline: 'slide', page: 'slide', ink: 'slide', diary: 'slide'
  };
  /* 加分色：主题里的绿/青系正向色；没有就取绿锚色并掺 15% 主题色。减分色：主题里的暖红/警示色；没有就取暖红锚色掺主题色 */
  function posNegOf(c, dark) {
    var plus = '', minus = '';
    [c.ac, c.alt, c.acd].forEach(function (h) {
      if (!h) return;
      var hu = hueOf(h);
      if (hu < 0) return;
      if (!plus && hu >= 65 && hu <= 205) plus = h;
      if (!minus && (hu >= 320 || hu <= 25)) minus = h;
    });
    if (!plus) plus = mixHex('#21A366', c.ac || '#21A366', 0.15);
    if (!minus) minus = mixHex('#D93025', c.ac || '#D93025', 0.15);
    if (dark) { plus = mixHex(plus, '#FFFFFF', 0.26); minus = mixHex(minus, '#FFFFFF', 0.24); }
    return { plus: plus, minus: minus };
  }
  function applyTheme(id) {
    id = validTheme(id);
    var t = window.SB_THEME_BY_ID ? window.SB_THEME_BY_ID(id) : null;
    if (!t) return;
    var c = t.c || {}, f = t.f || {};
    var el = document.body;
    el.dataset.s = id;
    var map = { bg: c.bg, sur: c.sur, ink: c.ink, ink2: c.ink2, mut: c.mut, line: c.line, ac: c.ac, acd: c.acd, acl: c.acl, alt: c.alt, onac: c.onac };
    Object.keys(map).forEach(function (k) { if (map[k]) el.style.setProperty('--' + k, map[k]); });
    /* 轮次颜色：亮色层；深底皮肤用提亮的同色系，保证可读 */
    var dark = lumOf(c.bg || '#ffffff') < 0.45;
    var fills = dark ? ROUND_DARK : ROUND_LIGHT;
    var txs = dark ? ROUND_DARK : ROUND_TX_LIGHT;
    fills.forEach(function (v, i) {
      el.style.setProperty('--round-' + (i + 1), v);
      el.style.setProperty('--round-' + (i + 1) + '-tx', txs[i]);
    });
    /* 加分 / 减分两支颜色，从皮肤取色派生 */
    var pn = posNegOf(c, dark);
    el.style.setProperty('--plus', pn.plus);
    el.style.setProperty('--minus', pn.minus);
    el.dataset.mv = MV_FAMILY[(t.mv && t.mv.k) || ''] || 'slide';
    el.style.setProperty('--fam', f.fam || '-apple-system,"PingFang SC","Microsoft YaHei",Helvetica,Arial,sans-serif');
    el.style.setProperty('--num', f.num || 'inherit');
  }

  /* ---------------- Gist 同步 ---------------- */
  var syncCfg = loadSync();
  var syncState = { kind: 'idle', text: '' };
  var syncing = false, syncTimer = null;

  function loadSync() {
    try {
      var raw = localStorage.getItem(K_SYNC);
      if (raw) { var o = JSON.parse(raw) || {}; return { gistId: o.gistId || '', token: o.token || '' }; }
    } catch (e) { }
    try {
      var old = localStorage.getItem(OLD_SYNC);
      if (old) { var p = JSON.parse(old) || {}; if (p.gistId) return { gistId: p.gistId || '', token: p.token || '' }; }
    } catch (e) { }
    return { gistId: '', token: '' };
  }
  function saveSyncCfg() { try { localStorage.setItem(K_SYNC, JSON.stringify(syncCfg)); } catch (e) { } }
  function hdrs(json) {
    var h = { 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + syncCfg.token };
    if (json) h['Content-Type'] = 'application/json';
    return h;
  }
  function samePayload(a, b) {
    return JSON.stringify(payloadDoc(a)) === JSON.stringify(payloadDoc(b));
  }
  function mergeItem(x, y) {
    var base = (y.u > x.u) ? y : x;
    var out = normItem(JSON.parse(JSON.stringify(base)));
    var m = {}, order = [];
    x.records.concat(y.records).forEach(function (r) {
      if (!m[r.id]) { m[r.id] = r; order.push(r.id); }
      else if ((r.sec || 0) > (m[r.id].sec || 0)) m[r.id] = r;
    });
    out.records = order.map(function (id) { return m[id]; });
    return normItem(out);
  }
  function mergeDB(a, b) {
    var A = norm(a), B = norm(b), out = blank();
    out.u = Math.max(A.u, B.u);
    out.config = A.config;
    if (B.config.themeU > A.config.themeU) { out.config.theme = B.config.theme; }
    out.config.themeU = Math.max(A.config.themeU, B.config.themeU);
    if (B.config.cfgU > A.config.cfgU) {
      out.config.rounds = B.config.rounds; out.config.perRound = B.config.perRound;
      out.config.read = B.config.read; out.config.retell = B.config.retell;
    }
    out.config.cfgU = Math.max(A.config.cfgU, B.config.cfgU);
    var map = {}, order = [];
    A.items.forEach(function (it) { map[it.id] = it; order.push(it.id); });
    B.items.forEach(function (it) {
      if (!map[it.id]) { map[it.id] = it; order.push(it.id); }
      else map[it.id] = mergeItem(map[it.id], it);
    });
    out.items = order.map(function (id) { return map[id]; });
    Object.keys(A.checkins).concat(Object.keys(B.checkins)).forEach(function (k) {
      var ta = A.checkins[k] || 0, tb = B.checkins[k] || 0;
      out.checkins[k] = Math.max(ta, tb);
      var src = tb > ta ? B : A;
      out.checkinSig[k] = (src.checkinSig && src.checkinSig[k]) || '';
    });
    out.timer = A.timer;
    return out;
  }
  function fetchRemoteGist() {
    var url = API + '/gists/' + encodeURIComponent(syncCfg.gistId);
    return fetch(url, { headers: hdrs() }).then(function (res) {
      if (res.status === 401) throw new Error('TOKEN');
      if (res.status === 404) throw new Error('GIST');
      if (!res.ok) throw new Error('HTTP' + res.status);
      return res.json();
    }).then(function (gist) {
      var file = gist.files && gist.files[GIST_FILE];
      if (!file) return '';
      if (file.truncated && file.raw_url) return fetch(file.raw_url, { cache: 'no-store' }).then(function (r) { return r.text(); });
      return file.content || '';
    });
  }
  function pushGist() {
    var body = { files: {} };
    body.files[GIST_FILE] = { content: JSON.stringify(payloadDoc(DB)) };
    return fetch(API + '/gists/' + encodeURIComponent(syncCfg.gistId), {
      method: 'PATCH', headers: hdrs(true), body: JSON.stringify(body)
    }).then(function (res) {
      if (res.status === 401) throw new Error('TOKEN');
      if (res.status === 404) throw new Error('GIST');
      if (!res.ok) throw new Error('HTTP' + res.status);
      return res.json();
    });
  }
  function setSync(kind, text) { syncState = { kind: kind, text: text }; renderSyncMini(); }
  function syncNow(manual) {
    if (!syncCfg.gistId || !syncCfg.token) { setSync('idle', '未连接'); return Promise.resolve(false); }
    if (syncing) return Promise.resolve(false);
    syncing = true;
    setSync('busy', '同步中…');
    return fetchRemoteGist().then(function (raw) {
      var remote = blank();
      if (raw) { try { remote = norm(JSON.parse(raw)); } catch (e) { remote = blank(); } }
      var merged = mergeDB(DB, remote);
      var needPush = !samePayload(merged, remote);
      DB = merged; rawSave();
      if (needPush) {
        return pushGist().then(function () {
          setSync('ok', '已同步 ' + hhmm(Date.now())); renderAll(); return true;
        });
      }
      setSync('ok', '已同步 ' + hhmm(Date.now())); renderAll(); return false;
    }).catch(function (err) {
      var msg = err && err.message;
      if (msg === 'TOKEN') setSync('err', 'Token 无效或已过期');
      else if (msg === 'GIST') setSync('err', 'Gist 不存在 / 没权限');
      else setSync('warn', '离线待同步');
      return false;
    }).then(function (r) { syncing = false; renderSyncMini(); return r; });
  }
  function scheduleSync() {
    if (!syncCfg.gistId || !syncCfg.token) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { syncNow(false); }, 1500);
  }
  function renderSyncMini() {
    var el = $('syncMini'); if (el) el.textContent = syncState.text || '';
    var s = $('syncState'); if (s) s.textContent = syncState.text || (syncCfg.gistId ? '' : '未连接');
    var ft = $('sideFt');
    if (ft) ft.textContent = syncCfg.gistId ? (syncState.text || '已配置 Gist') : '本地保存';
  }

  /* ---------------- 计时器 ---------------- */
  function timerElapsed(tm, now) { return tm.accum + (tm.paused ? 0 : (now - tm.startTs)); }
  function startTimer(id) {
    if (DB.timer) {
      if (DB.timer.itemId === id) { if (DB.timer.paused) resumeTimer(); return; }
      settleTimer();
    }
    /* 开始计时这一刻就把「这一趟记第几轮」定下来，结束时直接抄，不再现算 */
    DB.timer = { itemId: id, firstStart: Date.now(), startTs: Date.now(), accum: 0, paused: false, round: todayRound(getItem(id)) };
    save(); refresh();
  }
  function pauseTimer() {
    var tm = DB.timer; if (!tm || tm.paused) return;
    tm.accum += Date.now() - tm.startTs; tm.startTs = 0; tm.paused = true;
    save(); refresh();
  }
  function resumeTimer() {
    var tm = DB.timer; if (!tm || !tm.paused) return;
    tm.startTs = Date.now(); tm.paused = false;
    save(); refresh();
  }
  function settleTimer() {
    var tm = DB.timer; if (!tm) return 0;
    var el = timerElapsed(tm, Date.now());
    var itemId = tm.itemId, first = tm.firstStart, now = Date.now();
    var timedItem = getItem(itemId);
    var timedRound = (tm.round === null || tm.round === undefined) ? todayRound(timedItem) : tm.round;
    DB.timer = null;
    var it = getItem(itemId);
    if (it && el >= 1000) {
      it.records.push({ id: uid('r'), date: todayStr(), startTs: first, endTs: now, sec: Math.round(el / 1000), manual: false, round: timedRound });
      it.u = now; DB.u = now;
    }
    rawSave();
    return el;
  }
  function tick() {
    var tm = DB.timer; if (!tm || tm.paused) return;
    var els = document.querySelectorAll('.js-tt');
    for (var i = 0; i < els.length; i++) {
      if (els[i].dataset.id === tm.itemId) els[i].textContent = fmtClock(timerElapsed(tm, Date.now()));
    }
  }
  function checkTimerRecovery() {
    var tm = DB.timer; if (!tm || tm.paused) return;
    var el = timerElapsed(tm, Date.now());
    if (el < 5000) return;
    openRecover();
  }

  /* ---------------- 渲染：通用 ---------------- */
  function dotsHtml(count, target) {
    var s = '';
    for (var i = 0; i < target; i++) s += '<i' + (i < count ? ' class="on"' : '') + ' data-i="' + i + '"></i>';
    return '<span class="dots">' + s + '</span>';
  }
  function understandHtml(it) {
    return '<span class="step' + (it.read > 0 ? ' done' : '') + '"><b>理解</b>' +
      (it.read > 0 ? '<span class="tick">✓</span><span class="cnt">2/2</span>' : '<span class="cnt">2 遍（自己完成）</span>') + '</span>';
  }
  function roundColorClass(r) { return r >= 0 ? ' round-' + ((r % 5) + 1) : ''; }
  function stepHtml(it, kind, round, locked, label) {
    var p = it.plan;
    var target = kind === 'read' ? p.read : (kind === 'retell' ? p.retell : p.perRound);
    var count = kind === 'read' ? it.read : (kind === 'retell' ? it.retell : (it.rounds[round] || 0));
    var name = label || (kind === 'read' ? '跟读' : (kind === 'retell' ? '复述' : '熏听'));
    var done = count >= target;
    var cls = 'step' + (locked ? ' lock' : '') + (done ? ' done' : '') + (kind === 'listen' ? roundColorClass(round) : '');
    return '<div class="' + cls + '" data-act="step" data-id="' + it.id + '" data-kind="' + kind + '" data-round="' + round + '" data-target="' + target + '" data-count="' + count + '">' +
      '<b>' + name + '</b>' + dotsHtml(count, target) +
      (done ? '<span class="tick">✓</span>' : '') +
      '<span class="cnt"><b class="num">' + count + '</b>/' + target + '</span><span class="step-fx" aria-live="polite"></span></div>';
  }
  function timerBox(it) {
    var tm = DB.timer;
    if (tm && tm.itemId === it.id) {
      var clk = fmtClock(timerElapsed(tm, Date.now()));
      if (tm.paused) {
        return '<span class="tbox"><span class="ttime js-tt" data-id="' + it.id + '">' + clk + '</span>' +
          '<button class="btn slim" data-act="resume">▶ 继续计时</button>' +
          '<button class="btn acc slim" data-act="finish">结束并记录</button></span>';
      }
      return '<span class="tbox"><span class="ttime js-tt" data-id="' + it.id + '">' + clk + '</span>' +
        '<button class="btn slim" data-act="pause">∥ 暂停</button>' +
        '<button class="btn acc slim" data-act="finish">结束并记录</button></span>';
    }
    return '<button class="btn slim" data-act="start" data-id="' + it.id + '">▶ 开始计时</button>';
  }
  /* 完成态里的只读进度：全亮圆点 + ✓（不可点，点它只会打开详情） */
  function doneStepHtml(name, count, target, round) {
    var cls = 'step done ro' + (round >= 0 ? roundColorClass(round) : '');
    return '<span class="' + cls + '"><b>' + name + '</b>' + dotsHtml(count, target) +
      '<span class="tick">✓</span><span class="cnt"><b class="num">' + count + '</b>/' + target + '</span><span class="step-fx" aria-live="polite"></span></span>';
  }
  /* 今天的熏听轮已经做完（没有待办，且今天点过）→ 仍留在「今日熏听」里，显示完成态 */
  function listenDoneToday(it, t) {
    var doneDate = it.lastRoundDate || it.lastAct;
    if (it.start >= t || doneDate !== t || !day0Done(it)) return -1;
    var r = num(it.lastRound, -1);
    if (r < 0) { var fallback = curRound(it); r = fallback >= 0 ? fallback - 1 : it.plan.rounds - 1; }
    return r >= 0 && (it.rounds[r] || 0) >= it.plan.perRound ? r : -1;
  }
  function cardHtml(it, mode) {
    var t = todayStr(), di = dueInfo(it, t), done = itemDone(it);
    var dk = '', dRound = -1;   /* dk: 'new' = 新学四项完成；'listen' = 今天这一轮熏听完成 */
    if (mode === 'new') { if (day0Done(it)) dk = 'new'; }
    else if (!di) { dRound = listenDoneToday(it, t); if (dRound >= 0) dk = 'listen'; }
    var okTag = '<span class="mc-tag ok">今日已完成</span>';
    var roundTag = function (r) { return '<span class="mc-tag round-' + ((r % 5) + 1) + '">第 ' + (r + 1) + ' 轮</span>'; };
    var tag = '', warn = '';
    if (dk === 'listen') tag = roundTag(dRound >= 0 ? dRound : 0) + okTag;
    else if (dk === 'new') tag = '<span class="mc-tag">第 1 天</span>' + okTag;
    else if (mode === 'new') tag = '<span class="mc-tag">第 1 天</span>';
    else {
      if (!day0Done(it)) tag = '<span class="mc-tag">第 1 天</span>';
      else {
        var rNow = (di ? di.round : curRound(it));
        if (rNow < 0) rNow = 0;
        tag = roundTag(rNow);
      }
      if (di && di.overdue > 0) warn = '<span class="mc-tag warn">逾期 ' + di.overdue + ' 天</span>';
    }
    var steps;
    if (dk === 'new') {
      steps = '<div class="steps">' + understandHtml(it) +
        doneStepHtml('跟读', it.read, it.plan.read, -1) + doneStepHtml('复述', it.retell, it.plan.retell, -1) +
        doneStepHtml('熏听 第1轮', it.plan.perRound, it.plan.perRound, 0) + '</div>';
    } else if (dk === 'listen') {
      steps = '<div class="steps">' + doneStepHtml('熏听 第 ' + (dRound + 1) + ' 轮', it.plan.perRound, it.plan.perRound, dRound) + '</div>';
    } else if (!day0Done(it)) {
      steps = '<div class="steps">' + understandHtml(it) +
        stepHtml(it, 'read', 0, !canEditRead(it)) +
        stepHtml(it, 'retell', 0, !canEditRetell(it)) +
        stepHtml(it, 'listen', 0, !canEditRound(it, 0), '熏听 第1轮') + '</div>';
    } else {
      var r = di && di.stage === 'round' ? di.round : curRound(it);
      if (r < 0) r = it.plan.rounds - 1;
      steps = '<div class="steps">' + stepHtml(it, 'listen', r, !canEditRound(it, r), '熏听 第 ' + (r + 1) + ' 轮') + '</div>';
    }
    var urlLine = it.link ? '<div class="mc-url">' + esc(it.link) + '</div>' : '';
    var noteLine = it.note ? '<div class="mc-note"><b>备注</b>' + esc(it.note) + '</div>' : '';
    return '<div class="mcard' + (dk ? ' done-today' : '') + (done && !dk ? ' done' : '') + '" data-act="openDetail" data-id="' + it.id + '">' +
      '<div class="mc-h">' + (dk ? '<span class="mc-ok">✓</span>' : '') +
      '<span class="mc-title" data-act="openDetail" data-id="' + it.id + '">' + esc(it.title) + '</span>' + tag + warn +
      '<span class="mc-detail">详情 ›</span></div>' +
      urlLine + noteLine + steps +
      '<div class="mc-f"><span class="mc-time">本篇 ' + fmtDurShort(sumSec(it)) + '</span>' + timerBox(it) + '</div></div>';
  }

  /* ---------------- 渲染：今日 ---------------- */
  function checkinHtml() {
    var st = checkinState();
    if (st.k === 'done') return '<button class="status status-btn" data-act="checkin" title="再点一下重播打卡动效">已打卡 ✓ · 连续 ' + streak() + ' 天</button>';
    if (st.k === 'ready') return '<button class="btn acc" data-act="checkin">' + (st.again ? '再次打卡' : '立即打卡') + '</button>';
    if (st.k === 'pending') return '<span class="status" title="还差 ' + st.n + ' 篇">今日打卡 · 未达成</span>';
    return '<span class="status">今日打卡 · 暂无任务</span>';
  }
  function renderToday() {
    var t = todayStr(), d = new Date();
    var todayNew = liveItems().filter(function (it) { return it.start === t; });
    var dueList = liveItems().filter(function (it) { return it.start < t && !!dueInfo(it, t); });
    dueList.sort(function (a, b) { return a.start < b.start ? -1 : (a.start > b.start ? 1 : 0); });
    var older = dueList.concat(liveItems().filter(function (it) { return it.start < t && !dueInfo(it, t) && listenDoneToday(it, t) >= 0; }));
    var html = '<div class="top"><div><h1>今天 · ' + (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + WD_S[d.getDay()] + '</h1>' +
      '<div class="ov-row">' +
      '<div class="ovc"><b>' + todayNew.length + '</b><span>篇 · 今日新学</span></div>' +
      '<div class="ovc"><b>' + dueList.length + '</b><span>篇 · 到期熏听</span></div>' +
      '</div></div>' +
      '<div class="top-r"><span class="chip">今日 ' + fmtDurShort(todaySec()) + ' · 累计 ' + fmtDur(totalSec()) + '</span>' + checkinHtml() + '</div></div>';
    html += '<div class="sec-h"><h2>今日新学</h2><span class="sec-n">' + todayNew.length + ' 篇</span>' +
      '<button class="btn acc slim sec-add" data-act="addNew">＋ 新增内容</button></div>';
    if (todayNew.length) html += todayNew.map(function (it) { return cardHtml(it, 'new'); }).join('');
    else html += '<div class="empty">今天还没新增内容；点「＋ 新增内容」开始。</div>';
    if (older.length) {
      html += '<div class="sec-h"><h2>今日熏听</h2><span class="sec-n">' + dueList.length + ' 篇到期</span></div>';
      html += older.map(function (it) { return cardHtml(it, 'listen'); }).join('');
    }
    $('view-today').innerHTML = html;
  }

  /* ---------------- 渲染：在听 ---------------- */
  /* 在听一行：状态 / 第 x 天 / 第 x 轮 / 已完成 各自一个独立胶囊（颜色同今日卡片） */
  function arowHtml(it) {
    var t = todayStr(), p = it.plan, done = itemDone(it);
    var tags = '', line2 = '';
    if (done) {
      tags = '<span class="mc-tag ok">已完成</span>';
    } else if (it.start > t) {
      tags = '<span class="mc-tag">未开始</span>';
      line2 = '<span>开始日期 ' + esc(it.start) + '</span>';
    } else if (!day0Done(it)) {
      var dn0 = diffDays(it.start, t) + 1;
      var od0 = overdueDays(it, t);
      tags = '<span class="rtag-new">新学</span><span class="mc-tag">第 ' + dn0 + ' 天</span>';
      line2 = '<span>新学四项：理解 / 跟读 / 复述 / 熏听第 1 轮</span>' +
        (od0 > 0 ? '<span class="mc-tag warn">逾期 ' + od0 + ' 天</span>' : '');
    } else {
      var r = todayRound(it);
      if (r < 0) {
        tags = '<span class="mc-tag ok">已完成</span>';
      } else {
        var day = diffDays(it.start, t) + 1, n = it.rounds[r] || 0;
        var od = overdueDays(it, t);
        tags = '<span class="rtag-listen">熏听</span>' +
          '<span class="mc-tag">第 ' + day + ' 天</span>' +
          '<span class="mc-tag round-' + ((r % 5) + 1) + '">第 ' + (r + 1) + ' 轮</span>';
        line2 = '<span>已做 ' + n + '/' + p.perRound + '</span>' +
          (od > 0 ? '<span class="mc-tag warn">逾期 ' + od + ' 天</span>' : '');
      }
    }
    return '<div class="arow' + (done ? ' done' : '') + '" data-act="openDetail" data-id="' + it.id + '">' +
      '<div class="arow-l1">' + tags + '<span class="atitle">' + esc(it.title) + '</span>' +
      '<span class="ameta">' + fmtDurShort(sumSec(it)) + '</span><span class="adetail">详情 ›</span></div>' +
      (line2 ? '<div class="arow-l2">' + line2 + '</div>' : '') + '</div>';
  }
  function renderListening() {
    var items = liveItems().slice().sort(function (a, b) {
      var da = itemDone(a) ? 1 : 0, dbb = itemDone(b) ? 1 : 0;
      if (da !== dbb) return da - dbb;
      if (a.start !== b.start) return a.start < b.start ? 1 : -1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    var doneN = items.filter(itemDone).length;
    var html = '<div class="top"><div><h1>在听</h1><div class="subtxt">全部内容 ' + items.length + ' 篇 · 进行中 ' + (items.length - doneN) + ' · 已完成 ' + doneN + '</div></div>' +
      '<div class="top-r"><span class="chip">累计 ' + fmtDur(totalSec()) + '</span></div></div>';
    if (!items.length) {
      html += '<div class="empty">还没有内容。去今日看板点「＋ 新增内容」。</div>';
    } else {
      html += '<div style="margin-top:12px">' + items.map(arowHtml).join('') + '</div>';
    }
    $('view-listening').innerHTML = html;
  }

  /* ---------------- 渲染：回顾 ---------------- */
  var reviewState = null;
  function monthStr(y, m) { return y + '-' + pad(m + 1); }
  function ensureReview() {
    if (!reviewState) { var d = new Date(); reviewState = { y: d.getFullYear(), m: d.getMonth(), sel: todayStr(), mode: 'sel' }; }
    if (!reviewState.sel) reviewState.sel = todayStr();
    if (!reviewState.mode) reviewState.mode = 'sel';
    return reviewState;
  }
  function fixReviewSel(st) {
    var ym = monthStr(st.y, st.m), t = todayStr();
    if (st.sel && st.sel.indexOf(ym) === 0) return;
    st.sel = t.indexOf(ym) === 0 ? t : ym + '-01';
  }
  /* 新学 / 熏听：记录日期 = 该篇开始日期 → 新学；晚于 → 熏听（补记按同一规则） */
  function recStage(it, r) { return (r.date || '') === it.start ? 'new' : 'listen'; }
  function recCounts(list) {
    var n = { 'new': 0, listen: 0 }, seen = { 'new': {}, listen: {} };
    list.forEach(function (x) {
      var s = recStage(x.it, x.r);
      if (!seen[s][x.it.id]) { seen[s][x.it.id] = 1; n[s]++; }
    });
    return n;
  }
  /* 练习记录按内容名称汇总：一行一篇，时长 = 所选范围（当天 / 本月）内这一篇的合计 */
  /* 轮次标签（规则 B）：范围里有记录的轮次取最大那轮；是最后一轮且做满 → 已完成，否则 第 x 轮 */
  function aggRoundTag(a) {
    if (a.maxR < 0) return '';                          /* 无轮次旧记录 / 只有新学记录 → 不标 */
    var p = a.it.plan;
    var full = (a.it.rounds[a.maxR] || 0) >= p.perRound;
    if (a.maxR === p.rounds - 1 && full) return '<span class="mc-tag ok">已完成</span>';
    return '<span class="mc-tag round-' + ((a.maxR % 5) + 1) + '">第 ' + (a.maxR + 1) + ' 轮</span>';
  }
  function aggRowHtml(a) {
    var tags = (a['new'] ? '<span class="rtag-new">新学</span>' : '') + (a.listen ? '<span class="rtag-listen">熏听</span>' : '');
    return '<div class="rrow" data-act="openDetail" data-id="' + a.it.id + '">' +
      '<span class="rtitle">' + esc(a.it.title) + '</span>' + tags + aggRoundTag(a) +
      '<span class="rdur">' + fmtDurShort(a.sec) + '</span><span class="rgo">详情 ›</span></div>';
  }
  /* 本周：周一 00:00 到今天；标签随当前日期变化（同月 12.21–12.27，跨月 12.28–1.3） */
  function weekInfo() {
    var d = new Date(), off = (d.getDay() + 6) % 7;
    var mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - off);
    var sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
    var md = function (x) { return (x.getMonth() + 1) + '.' + x.getDate(); };
    return { from: ds(mon), to: ds(d), label: md(mon) + '–' + md(sun) };
  }
  function renderReview() {
    var st = ensureReview();
    fixReviewSel(st);
    var y = st.y, m = st.m, ym = monthStr(y, m);
    var live = liveItems();
    var mSec = 0, dayMap = {}, newN = 0, recs = [];
    live.forEach(function (it) {
      if (it.start.indexOf(ym) === 0) newN++;
      (it.records || []).forEach(function (r) {
        if ((r.date || '').indexOf(ym) !== 0) return;
        mSec += r.sec || 0;
        var dd = Number(r.date.slice(8, 10));
        dayMap[dd] = (dayMap[dd] || 0) + (r.sec || 0);
        recs.push({ it: it, r: r });
      });
    });
    var ckDays = Object.keys(DB.checkins).filter(function (k) { return k.indexOf(ym) === 0; }).length;
    var curY = new Date().getFullYear(), curM = new Date().getMonth();
    var minY = curY;
    live.forEach(function (it) { var yy = Number(it.start.slice(0, 4)); if (yy < minY) minY = yy; });
    Object.keys(DB.checkins).forEach(function (k) { var yy = Number(k.slice(0, 4)); if (yy < minY) minY = yy; });
    if (y < minY) minY = y;
    if (y > curY) minY = Math.min(minY, y);
    var maxY = Math.max(curY, y);
    var yOpts = '';
    for (var yy2 = maxY; yy2 >= minY; yy2--) yOpts += '<option value="' + yy2 + '"' + (yy2 === y ? ' selected' : '') + '>' + yy2 + ' 年</option>';
    var mOpts = '';
    for (var mi = 0; mi < 12; mi++) mOpts += '<option value="' + mi + '"' + (mi === m ? ' selected' : '') + '>' + (mi + 1) + ' 月</option>';

    /* 日历 */
    var first = new Date(y, m, 1);
    var offset = (first.getDay() + 6) % 7; // 周一为首列
    var daysIn = new Date(y, m + 1, 0).getDate();
    var t = todayStr();
    var cal = '<div class="cal"><div class="wh">一</div><div class="wh">二</div><div class="wh">三</div><div class="wh">四</div><div class="wh">五</div><div class="wh">六</div><div class="wh">日</div>';
    for (var i = 0; i < offset; i++) cal += '<div class="cell out"></div>';
    for (var d2 = 1; d2 <= daysIn; d2++) {
      var dateStr = y + '-' + pad(m + 1) + '-' + pad(d2);
      var sec = dayMap[d2] || 0;
      var mm = Math.round(sec / 60);
      var cls = 'cell';
      if (mm > 0) cls += mm >= 40 ? ' l3' : (mm >= 20 ? ' l2' : ' l1');
      if (dateStr === t) cls += ' today';
      if (dateStr > t) cls += ' mute';
      if (dateStr === st.sel) cls += ' sel';
      cal += '<div class="' + cls + '" data-act="rvSel" data-date="' + dateStr + '"><b>' + d2 + '</b>' +
        (mm > 0 ? '<span class="unit">' + mm + ' 分钟</span>' : '—') + '</div>';
    }
    var totalCells = offset + daysIn;
    var tail = (7 - (totalCells % 7)) % 7;
    for (var k = 0; k < tail; k++) cal += '<div class="cell out"></div>';
    cal += '</div>';


    var tabsHtml = '<span class="rv-tabs">' +
      '<button data-act="rvMode" data-mode="sel"' + (st.mode === 'sel' ? ' class="on"' : '') + '>按选中日期</button>' +
      '<button data-act="rvMode" data-mode="month"' + (st.mode === 'month' ? ' class="on"' : '') + '>按本月</button></span>';
    var scope = st.mode === 'month' ? recs : recs.filter(function (x) { return x.r.date === st.sel; });
    var agg = {}, rows = [];
    scope.forEach(function (x) {
      var a = agg[x.it.id] = agg[x.it.id] || { it: x.it, sec: 0, 'new': false, listen: false, maxR: -1 };
      a.sec += x.r.sec || 0;
      a[recStage(x.it, x.r)] = true;
      var rr = num(x.r.round, -1);
      if (rr > a.maxR) a.maxR = rr;
    });
    Object.keys(agg).forEach(function (k) { rows.push(agg[k]); });
    rows.sort(function (a, b) { return b.sec - a.sec; });
    var cnt = recCounts(scope);
    var body = rows.map(aggRowHtml).join('');
    var recPanel = '<div class="panel"><div class="panel-h">练习记录</div>' +
      '<div class="rv-hd"><span class="rv-count">' + (st.mode === 'month' ? '本月' : '当天') + ' 新学 ' + cnt['new'] + ' 篇 · 熏听 ' + cnt.listen + ' 篇</span>' + tabsHtml + '</div>' +
      (body || '<div class="empty">' + (st.mode === 'month' ? '这个月还没有记录。' : '这天没有记录。') + '</div>') +
      '<div class="hint" style="margin-top:6px">按内容名称汇总，时长是所选范围内的合计；点一行进详情看逐条时间记录。</div></div>';

    var html = '<div class="top"><div><h1>回顾</h1><div class="subtxt">按时间看 · 每天练了多久</div></div>' +
      '<div class="top-r review-top"><span class="ymbar">' +
      '<button data-act="rvPrev" title="上一月">‹</button>' +
      '<select id="rvYear" data-act="rvPick">' + yOpts + '</select>' +
      '<select id="rvMonth" data-act="rvPick">' + mOpts + '</select>' +
      '<button data-act="rvNext" title="下一月">›</button>' +
      '<button class="today-link" data-act="rvNow">回到本月</button></span></div></div>';
    var wk = weekInfo(), wkSec = 0, allSec = 0;
    live.forEach(function (it) {
      (it.records || []).forEach(function (r) {
        var s = r.sec || 0;
        allSec += s;
        if (r.date >= wk.from && r.date <= wk.to) wkSec += s;
      });
    });
    html += '<div class="stats st5">' +
      '<div class="stat"><span>总练习时长</span><b>' + fmtDur(allSec) + '</b></div>' +
      '<div class="stat"><span>本周练习</span><b>' + fmtDur(wkSec) + '</b><em>' + wk.label + '</em></div>' +
      '<div class="stat"><span>本月练习</span><b>' + fmtDur(mSec) + '</b></div>' +
      '<div class="stat"><span>本月打卡成功</span><b>' + ckDays + ' 天</b></div>' +
      '<div class="stat"><span>本月新学</span><b>' + newN + ' 篇</b></div></div>';
    html += '<div class="panel"><div class="panel-h">每日练习时长 · ' + y + ' 年 ' + (m + 1) + ' 月</div>' + cal +
      '<div class="hint" style="margin-top:6px">颜色越深练得越久；点某天选中它，今天描边。</div></div>';
    html += recPanel;
    $('view-review').innerHTML = html;
  }

  /* ---------------- 渲染：设置 ---------------- */
  function stepperRow(key, label, unit) {
    var v = DB.config[key];
    return '<div class="srow"><span class="slabel">' + label + '</span>' +
      '<span class="stepper"><button data-act="cfg" data-k="' + key + '" data-d="-1">−</button><b>' + v + '</b>' +
      '<button data-act="cfg" data-k="' + key + '" data-d="1">+</button></span><span class="sunit">' + unit + '</span></div>';
  }
  function renderSettings() {
    var c = DB.config;
    var html = '<div class="top"><div><h1>设置</h1><div class="subtxt">学习参数 · 默认 4 轮 × 5 遍 = 20 遍熏听</div></div></div>';
    html += '<div class="setcard" style="margin-top:12px">' +
      stepperRow('rounds', '熏听轮数', '轮') + stepperRow('perRound', '每轮遍数', '遍') +
      stepperRow('read', '跟读遍数', '遍') + stepperRow('retell', '复述遍数', '遍') +
      '<div class="ssum">当前换算：熏听共 <b>' + (c.rounds * c.perRound) + ' 遍</b> = ' + c.rounds + ' 轮 × ' + c.perRound + ' 遍</div></div>';
    html += '<div class="sbox"><p class="hint">改完只影响之后新建的内容：已经开始的每一篇按创建时的参数快照走，不倒退也不重算；单篇熏听轮数在内容详情里 ±（只改那一篇）。</p>' +
      '<div style="margin-top:8px"><button class="btn slim" data-act="cfgReset">恢复默认（4×5 / 5 / 5）</button></div></div>';

    html += '<div class="sbox"><h3>云同步（GitHub Gist）</h3>' +
      '<div class="syn-row"><label>Gist ID</label><input class="tin flex" id="syncGist" value="' + esc(syncCfg.gistId) + '" placeholder="gist.github.com/…/ 后面那串"></div>' +
      '<div class="syn-row"><label>Token</label><input class="tin flex" id="syncToken" type="password" value="' + esc(syncCfg.token) + '" placeholder="GitHub Token（只勾 Gists 读写）"></div>' +
      '<div class="syn-row"><button class="btn acc slim" data-act="syncSave">保存并同步</button>' +
      '<button class="btn slim" data-act="syncNow">立即同步</button>' +
      '<span class="hint" id="syncState" style="margin:0">' + esc(syncState.text || (syncCfg.gistId ? '' : '未连接')) + '</span></div>' +
      '<p class="hint">与旧单词打卡共用同一个 Gist 也行：新工作台写 listening.json，旧打卡写 studybench.json，互不覆盖。手机上也能填同一组。</p></div>';

    html += '<div class="sbox"><h3>备份</h3><div class="d-flex">' +
      '<button class="btn slim" data-act="exportDB">导出备份 JSON</button>' +
      '<label class="btn slim" style="display:inline-flex;align-items:center">导入备份<input type="file" id="importFile" accept=".json,application/json" hidden></label>' +
      '</div><p class="hint">导出的是全部数据（内容、进度、时间记录、打卡），导入会覆盖当前数据。</p></div>';
    html += '<div class="sbox"><h3>版本</h3><p class="hint" id="verTxt" style="margin:0;font-size:12px">' + APP_VERSION + '</p></div>';
    $('view-settings').innerHTML = html;
    renderSyncMini();
  }

  /* ---------------- 渲染：换肤 ---------------- */
  function renderTheme() {
    var list = (window.SB_THEMES && window.SB_THEMES.list) || [];
    var cur = DB.config.theme;
    var html = '<div class="top"><div><h1>换肤 · 21 套</h1><div class="subtxt">只换听力工作台的皮肤（今日 / 在听 / 回顾 / 设置 / 弹窗 / 手机端）</div></div></div>';
    html += '<div class="note-strip">这里只换<b>听力工作台</b>的皮肤；单词打卡的皮肤在它自己的页面里换，两边各存各的、互不影响。</div>';
    html += '<div class="tgrid">' + list.map(function (t) {
      var bg = (t.c && t.c.bg) || '#111', ac = (t.c && t.c.ac) || '#f60';
      var nm = String(t.name || '').split(' · ')[0];
      return '<div class="tile' + (t.id === cur ? ' on' : '') + '" data-act="pickTheme" data-id="' + t.id + '">' +
        '<div class="sw" style="background:' + bg + '"><span class="dot2" style="background:' + ac + '"></span></div>' +
        '<span>' + t.no + ' ' + esc(nm) + (t.id === cur ? ' ✓' : '') + '</span></div>';
    }).join('') + '</div>';
    $('view-theme').innerHTML = html;
  }

  /* ---------------- 视图切换 ---------------- */
  var view = 'today';
  var VIEWS = ['today', 'listening', 'review', 'settings', 'theme', 'word'];
  function setView(v) {
    view = v;
    VIEWS.forEach(function (k) { var el = $('view-' + k); if (el) el.hidden = (k !== v); });
    document.querySelectorAll('#sideNav button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === v); });
    document.querySelectorAll('#mtab button').forEach(function (b) { b.classList.toggle('on', b.dataset.view === v); });
    $('main').scrollTop = 0;
    renderView();
  }
  function renderView() {
    if (view === 'today') renderToday();
    else if (view === 'listening') renderListening();
    else if (view === 'review') renderReview();
    else if (view === 'settings') renderSettings();
    else if (view === 'theme') renderTheme();
  }
  function renderSideFt() { renderSyncMini(); }

  function renderAll() { renderView(); renderSideFt(); if (M && M.type === 'detail') paintModal(true); }
  function refresh() { renderView(); if (M && M.type === 'detail') paintModal(true); }

  /* ---------------- 弹窗 ---------------- */
  var M = null;
  function shell(title, body, footer, small) {
    return '<div class="modal' + (small ? ' sm' : '') + '"><div class="modal-h"><b>' + title + '</b>' +
      '<button class="x" data-act="close">✕</button></div><div class="modal-b">' + body + '</div>' +
      (footer ? '<div class="modal-f">' + footer + '</div>' : '') + '</div>';
  }
  function paintModal(keepScroll) {
    var box = $('mslot');
    if (!M) { $('mroot').classList.remove('on'); box.innerHTML = ''; return; }
    var st = keepScroll ? box.scrollTop : 0;
    var html = '';
    if (M.type === 'add' || M.type === 'edit') html = buildAddEdit();
    else if (M.type === 'detail') html = buildDetail();
    else if (M.type === 'del') html = buildDel();
    else if (M.type === 'backfill') html = buildBackfill();
    else if (M.type === 'recover') html = buildRecover();
    else if (M.type === 'more') html = buildMore();
    box.innerHTML = html;
    if (keepScroll) box.scrollTop = st;
    $('mroot').classList.add('on');
  }
  function openModal(m) {
    if (M && M.type === 'detail' && ['edit', 'backfill', 'del'].indexOf(m.type) >= 0 && !m.back) m.back = M.itemId;
    M = m; paintModal();
  }
  function openRecover() { openModal({ type: 'recover' }); }
  function closeModal(noBack) {
    var back = M && M.back;
    M = null; $('mroot').classList.remove('on'); $('mslot').innerHTML = '';
    if (back && !noBack) openModal({ type: 'detail', itemId: back });
  }

  function buildAddEdit() {
    var isEdit = M.type === 'edit';
    var it = isEdit ? getItem(M.itemId) : null;
    if (isEdit && !it) return '';
    var t = isEdit ? it.title : '', l = isEdit ? it.link : '', n = isEdit ? it.note : '', s = isEdit ? it.start : todayStr();
    return shell(isEdit ? '编辑内容' : '新增内容',
      '<div class="form-item"><label class="lb"><span class="req">*</span> 标题</label>' +
      '<input class="tin" id="fTitle" maxlength="80" value="' + esc(t) + '" placeholder="例：BBC 6 Minute English · Why we procrastinate"></div>' +
      '<div class="form-item"><label class="lb">链接（选填）</label>' +
      '<input class="tin" id="fLink" maxlength="600" value="' + esc(l) + '" placeholder="视频链接 / 飞书知识库链接"></div>' +
      '<div class="form-item"><label class="lb">开始日期</label>' +
      '<input class="tin" id="fStart" type="date" value="' + esc(s) + '" style="max-width:200px"></div>' +
      '<div class="form-item"><label class="lb">备注（选填）</label>' +
      '<textarea class="tta" id="fNote" maxlength="600" placeholder="例：合集第 12 集，重点听前 2 分钟">' + esc(n) + '</textarea>' +
      '<div class="hint">今天看板卡片上会显示链接和备注（长了会省略）；详情里完整显示。</div></div>',
      '<button class="btn" data-act="close">取消</button><button class="btn acc" data-act="saveItem">保存</button>');
  }

  function buildDetail() {
    var it = getItem(M.itemId);
    if (!it) { setTimeout(closeModal, 0); return ''; }
    var t = todayStr(), done = itemDone(it);
    var dayTxt = it.start > t ? '还没开始' : ('第 ' + (diffDays(it.start, t) + 1) + ' 天');
    var edR = canEditRead(it), edT = canEditRetell(it);
    var html = '<div class="d-title">' + esc(it.title) + '</div>';
    if (it.link) html += '<div class="d-link">' + linkHtml(it.link) + '</div>';
    if (it.note) html += '<div class="d-note"><b>备注</b> ' + esc(it.note) + '</div>';
    html += '<div class="d-flex" style="margin-top:8px"><span class="chip">开始 ' + esc(it.start) + ' · ' + dayTxt + '</span>' +
      '<span class="chip">累计 ' + fmtDur(sumSec(it)) + '</span>' +
      (done ? '<span class="chip">已完成</span>' : '') + '</div>';

    html += '<div class="d-sec"><div class="d-h"><span>进度</span><span class="hint" style="margin:0">' +
      (done ? '已完成 · 只读' : (it.start > t ? '还没开始 · 只读' : '只有今天这一轮可点')) + '</span></div>';
    html += '<div class="steps" style="margin-top:0">' + understandHtml(it) + stepHtml(it, 'read', 0, !edR) + stepHtml(it, 'retell', 0, !edT) + '</div>';
    for (var r = 0; r < it.plan.rounds; r++) {
      var st = roundState(it, r);
      var n = it.rounds[r] || 0, per = it.plan.perRound, rd = n >= per;
      var cls = (st === 'hist' ? 'hist' : (st === 'cur' ? 'cur' : 'fut')) + roundColorClass(r);
      var tag = st === 'hist' ? (done ? '已完成' : (it.lastRoundDate === t && r === it.lastRound ? '今天已完成' : '历史 · 只读')) : (st === 'cur' ? '今天 · 可点' : '还没到');
      html += '<div class="prow ' + cls + '" data-act="step" data-id="' + it.id + '" data-kind="listen" data-round="' + r + '" data-target="' + per + '" data-count="' + n + '">' +
        '<b>熏听</b>' + dotsHtml(n, per) + (rd ? '<span class="tick">✓</span>' : '') +
        '<span class="cnt">第 ' + (r + 1) + ' 轮 <b class="num">' + n + '</b>/' + per + '</span><span class="tagline">' + tag + '</span>' +
        '<span class="step-fx" aria-live="polite"></span></div>';
    }
    var last = it.plan.rounds - 1;
    var minusDis = (it.plan.rounds <= 1) || ((it.rounds[last] || 0) > 0);
    html += '<div class="d-flex" style="margin-top:8px;margin-bottom:4px">' +
      '<span class="hint" style="margin:0">本篇熏听 <b>' + it.plan.rounds + '</b> 轮（只改这一篇）</span>' +
      '<button class="btn slim' + (minusDis ? ' dis' : '') + '" data-act="roundMinus" data-id="' + it.id + '"' + (minusDis ? ' disabled' : '') + '>− 减少一轮</button>' +
      '<button class="btn slim" data-act="roundPlus" data-id="' + it.id + '">＋ 增加一轮</button></div>' +
      '<div class="hint">点圆点 +1；点亮的最后一个点再点一下 -1；满格打勾后点勾也能退回；历史轮次只读。</div></div>';

    /* 时间记录 */
    var recs = (it.records || []).slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.startTs || 0) - (a.startTs || 0);
    });
    html += '<div class="d-sec"><div class="d-h"><span>时间记录</span>' +
      '<button class="btn slim" data-act="backfillNew" data-id="' + it.id + '">＋ 补记</button></div>';
    if (recs.length) {
      html += recs.map(function (r) {
        var range = r.startTs && r.endTs ? ' ' + hhmm(r.startTs) + '–' + hhmm(r.endTs) : '';
        var rr = r.round >= 0 ? '<span class="tagm round-' + ((r.round % 5) + 1) + '">第 ' + (r.round + 1) + ' 轮</span>' : '';
        return '<div class="rec"><span>' + mmdd(r.date) + range + '</span><span class="dur">' + fmtDurShort(r.sec) + '</span>' + rr +
          '<span class="tagm">' + (r.manual ? '补记' : '自动') + '</span>' +
          '<span class="ops"><button data-act="recEdit" data-id="' + it.id + '" data-rid="' + r.id + '">编辑</button>' +
          '<button data-act="recDel" data-id="' + it.id + '" data-rid="' + r.id + '">删除</button></span></div>';
      }).join('');
      html += '<div class="hint" style="margin-top:4px">多条叠加 = 累计 ' + fmtDur(sumSec(it)) + '</div>';
    } else {
      html += '<div class="hint">还没有时间记录。点「＋ 补记」手动录一段，或在今日看板点「开始计时」。</div>';
    }
    html += '</div>';

    return shell('内容详情', html,
      '<button class="btn dgr" data-act="delItem" data-id="' + it.id + '">删除这条内容</button>' +
      '<span style="flex:1"></span>' +
      '<button class="btn" data-act="editItem" data-id="' + it.id + '">编辑</button>' +
      '<button class="btn acc" data-act="close">关闭</button>');
  }

  function buildDel() {
    var it = getItem(M.itemId); if (!it) return '';
    return shell('删除这条内容？',
      '<div style="font-size:13px;line-height:1.8">《' + esc(it.title) + '》<br>它的进度（跟读 / 复述 / 熏听）和所有计时记录都会一起删掉，<b>不能恢复</b>。</div>',
      '<button class="btn" data-act="close">取消</button><button class="btn acc" data-act="delConfirm" data-id="' + it.id + '">删除</button>', true);
  }

  function buildBackfill() {
    var it = getItem(M.itemId); if (!it) return '';
    var rec = M.recId ? (it.records || []).filter(function (r) { return r.id === M.recId; })[0] : null;
    var mode = M.mode || (rec && rec.startTs && rec.endTs ? 'range' : 'min');
    var dv = rec ? rec.date : todayStr();
    var minVal = rec ? Math.max(1, Math.round(rec.sec / 60)) : (M.prefillMin || '');
    var sVal = rec && rec.startTs ? hhmm(rec.startTs) : '';
    var eVal = rec && rec.endTs ? hhmm(rec.endTs) : '';
    /* 轮次下拉：只列这篇自己的轮数（设 4 轮 4 个、设 8 轮 8 个）；默认这条记录原本的轮次 */
    var curR = rec ? num(rec.round, -1) : (M.round !== undefined && M.round !== null ? M.round : roundForDate(it, dv));
    var rOpts = '<option value="-1"' + (curR < 0 ? ' selected' : '') + '>不标轮次</option>';
    for (var ri = 0; ri < it.plan.rounds; ri++) {
      rOpts += '<option value="' + ri + '"' + (curR === ri ? ' selected' : '') + '>第 ' + (ri + 1) + ' 轮</option>';
    }
    var body = '<div class="hint" style="margin-bottom:8px">' + esc(it.title) + '</div>' +
      '<div class="form-item"><label class="lb">日期</label><input class="tin" type="date" id="bDate" value="' + esc(dv) + '" style="max-width:200px"></div>' +
      '<div class="form-item"><label class="lb">轮次 <span style="color:var(--mut);font-weight:400">（这篇共 ' + it.plan.rounds + ' 轮）</span></label>' +
      '<select class="tin" id="bRound" style="max-width:180px">' + rOpts + '</select>' +
      '<div class="hint">默认是这条记录原本的轮次；记错了或对不上时，在这里选正确的那一轮。</div></div>' +
      '<div class="seg"><button data-act="bfMode" data-m="min" class="' + (mode === 'min' ? 'on' : '') + '">填分钟数</button>' +
      '<button data-act="bfMode" data-m="range" class="' + (mode === 'range' ? 'on' : '') + '">填起止时间</button></div>';
    if (mode === 'min') {
      body += '<div class="form-item"><label class="lb">多少分钟</label><input class="tin" id="bMin" type="number" min="1" step="1" value="' + esc(minVal) + '" placeholder="例：17" style="max-width:160px"></div>' +
        '<div class="hint">只填分钟数；自动加进这一篇，也计入当天。</div>';
    } else {
      body += '<div class="form-item"><label class="lb">开始时间</label><input class="tin" id="bS" type="time" value="' + esc(sVal) + '"></div>' +
        '<div class="form-item"><label class="lb">结束时间</label><input class="tin" id="bE" type="time" value="' + esc(eVal) + '"></div>' +
        '<div class="hint">跨午夜会自动加一天。</div>';
    }
    return shell(rec ? '编辑时间记录' : '补记时长', body,
      '<button class="btn" data-act="close">取消</button><button class="btn acc" data-act="saveBackfill">保存</button>', true);
  }

  function buildRecover() {
    var tm = DB.timer; if (!tm) return '';
    var el = timerElapsed(tm, Date.now());
    var it = getItem(tm.itemId);
    var mn = Math.max(1, Math.round(el / 60000));
    return shell('计时恢复',
      '<div style="font-size:13px;line-height:1.8">上次计时从 <b>' + hhmm(tm.firstStart) + '</b> 开始' +
      (it ? '（' + esc(it.title) + '）' : '') + '，已经 <b>' + fmtDurShort(el) + '</b>。<br>可能中途关过页面或手机杀了后台，这段时间怎么算？</div>',
      '<button class="btn" data-act="recDrop">丢掉</button>' +
      '<span style="flex:1"></span>' +
      '<button class="btn" data-act="recChange">改成别的</button>' +
      '<button class="btn acc" data-act="recKeep">按 ' + mn + ' 分钟记</button>', true);
  }

  function buildMore() {
    return shell('更多',
      '<button class="menu-item" data-act="go" data-view="settings">设置<span class="hint">参数 · 同步 · 备份</span></button>' +
      '<button class="menu-item" data-act="go" data-view="word">单词打卡<span class="hint">旧页面</span></button>' +
      '<button class="menu-item" data-act="go" data-view="theme">换肤 · 21 套<span class="hint">只换工作台</span></button>',
      '', true);
  }

  /* ---------------- 业务动作 ---------------- */
  function toast(msg) {
    var el = $('toast'); if (!el) return;
    el.textContent = msg; el.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('on'); }, 1800);
  }
  function saveItemForm() {
    var title = ($('fTitle') || {}).value || '';
    title = title.trim();
    if (!title) { toast('标题必填'); return; }
    var link = (($('fLink') || {}).value || '').trim();
    var note = (($('fNote') || {}).value || '').trim();
    var start = ($('fStart') || {}).value || todayStr();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) start = todayStr();
    var now = Date.now();
    if (M.type === 'edit') {
      var it = getItem(M.itemId); if (!it) { closeModal(); return; }
      it.title = title; it.link = link; it.note = note; it.start = start; it.u = now; DB.u = now;
      save(); closeModal(); toast('已保存'); refresh();
    } else {
      var c = DB.config;
      var nIt = {
        id: uid('i'), title: title, link: link, note: note, start: start,
        createdAt: now, u: now,
        plan: { rounds: c.rounds, perRound: c.perRound, read: c.read, retell: c.retell },
        read: 0, retell: 0, rounds: new Array(c.rounds).fill(0), records: [], deleted: false, lastAct: ''
      };
      DB.items.push(normItem(nIt)); DB.u = now;
      save(); closeModal(); toast('已添加'); refresh();
    }
  }
  function applyStep(el, tgt) {
    if (!el || el.classList.contains('lock')) return;
    var it = getItem(el.dataset.id); if (!it) return;
    var kind = el.dataset.kind, round = num(el.dataset.round, 0), target = num(el.dataset.target, 0);
    var cur = kind === 'read' ? it.read : (kind === 'retell' ? it.retell : (it.rounds[round] || 0));
    var oldEl = el;
    /* 权限校验：顺序硬锁 / 只改当前这一轮 */
    if (kind === 'read' && !canEditRead(it)) return;
    if (kind === 'retell' && !canEditRetell(it)) return;
    /* 今天刚做完的熏听轮（第 2 轮起）允许点勾撤回（满格可再退）；新学第 1 轮仍只读 */
    var undoToday = kind === 'listen' && round >= 1 && it.lastRoundDate === todayStr() && it.lastRound === round;
    if (kind === 'listen' && !canEditRound(it, round) && !undoToday) return;
    var dot = tgt && tgt.closest ? tgt.closest('i[data-i]') : null;
    var nv;
    if (cur >= target) {
      /* 满格后：点勾 / 圆点 / 计数都算撤回 1 遍，可连续退 */
      nv = target - 1;
    } else if (dot) {
      var i = num(dot.dataset.i, 0);
      nv = (i < cur) ? cur - 1 : cur + 1;
    } else {
      nv = cur + 1;
    }
    nv = clamp(nv, 0, target);
    if (kind === 'read') it.read = nv;
    else if (kind === 'retell') it.retell = nv;
    else it.rounds[round] = nv;
    it.lastAct = todayStr();
    if (kind === 'listen' && nv >= target) { it.lastRoundDate = todayStr(); it.lastRound = round; }
    /* 满格后再撤回：今天的完成标记一起撤销，否则当天这一轮被锁只读、还会从今日页消失 */
    else if (kind === 'listen' && it.lastRoundDate === todayStr() && it.lastRound === round) { it.lastRoundDate = ''; it.lastRound = -1; }
    it.u = Date.now(); DB.u = it.u;
    save(); refresh();
    var sel = '[data-act="step"][data-id="' + it.id + '"][data-kind="' + kind + '"][data-round="' + round + '"]';
    var fresh = document.querySelector('.step' + sel) || document.querySelector('.prow' + sel);
    animateStepChange(fresh, cur, nv);
  }
  function animateStepChange(el, from, to) {
    if (!el || from === to) return;
    var up = to > from;
    /* 1) 加减胶囊：放大、分色，浮在数字右边 */
    var fx = el.querySelector('.step-fx');
    if (fx) {
      fx.textContent = up ? '+1 遍' : '−1 遍';
      fx.classList.remove('play', 'plus', 'minus');
      fx.classList.add(up ? 'plus' : 'minus');
      void fx.offsetWidth; fx.classList.add('play');
      setTimeout(function () { fx.textContent = ''; fx.classList.remove('play', 'plus', 'minus'); }, 900);
    }
    /* 2) 分子（斜线前的数字）滚动 + 回弹，分母不动 */
    var numEl = el.querySelector('.cnt .num');
    if (numEl) {
      numEl.classList.remove('up', 'down');
      void numEl.offsetWidth;
      numEl.classList.add(up ? 'up' : 'down');
      setTimeout(function () { numEl.classList.remove('up', 'down'); }, 900);
    }
  }
  function toggleTheme(id) {
    DB.config.theme = validTheme(id); DB.config.themeU = Date.now(); DB.u = DB.config.themeU;
    applyTheme(DB.config.theme); save(); renderTheme(); toast('已换肤');
  }
  function playCheckinFx() {
    if (!window.SB_FX) return;
    try { window.SB_FX.play(DB.config.theme, { words: Math.round(todaySec() / 60), streak: streak(), pct: 100 }); } catch (e) { }
  }
  function doCheckin() {
    var t = todayStr(), st = checkinState();
    if (st.k === 'done') { playCheckinFx(); return; }   /* 已打卡：再点只重播动效，不改数据 */
    if (st.k !== 'ready') return;
    DB.checkins[t] = Date.now();
    if (!DB.checkinSig) DB.checkinSig = {};
    DB.checkinSig[t] = todaySig();
    DB.u = Date.now();
    save(); renderToday(); renderSideFt();
    playCheckinFx();
    toast(st.again ? '再次打卡成功！' : '打卡成功！');
  }
  function delRecord(itemId, rid) {
    var it = getItem(itemId); if (!it) return;
    it.records = (it.records || []).filter(function (r) { return r.id !== rid; });
    it.u = Date.now(); DB.u = it.u; save(); refresh(); toast('已删除记录');
  }

  /* ---------------- 事件 ---------------- */
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el) {
      if (e.target.id === 'mask' || e.target.classList.contains('mslot')) closeModal();
      return;
    }
    var act = el.dataset.act;
    if (act === 'close') { closeModal(); return; }
    if (act === 'step') { applyStep(e.target.closest('[data-act="step"]'), e.target); return; }
    if (act === 'addNew') { openModal({ type: 'add' }); return; }
    if (act === 'openDetail') { openModal({ type: 'detail', itemId: el.dataset.id }); return; }
    if (act === 'saveItem') { saveItemForm(); return; }
    if (act === 'editItem') { openModal({ type: 'edit', itemId: el.dataset.id }); return; }
    if (act === 'delItem') { openModal({ type: 'del', itemId: el.dataset.id }); return; }
    if (act === 'delConfirm') {
      var it = getItem(el.dataset.id); if (it) { it.deleted = true; it.u = Date.now(); DB.u = it.u; save(); }
      if (DB.timer && DB.timer.itemId === el.dataset.id) DB.timer = null;
      closeModal(true); refresh(); toast('已删除'); return;
    }
    if (act === 'start') { startTimer(el.dataset.id); return; }
    if (act === 'pause') { pauseTimer(); return; }
    if (act === 'resume') { resumeTimer(); return; }
    if (act === 'finish') { settleTimer(); refresh(); return; }
    if (act === 'checkin') { doCheckin(); return; }
    if (act === 'roundPlus') {
      var itp = getItem(el.dataset.id); if (itp) {
        itp.plan.rounds += 1; itp.rounds.push(0); itp.u = Date.now(); DB.u = itp.u; save(); paintModal(true);
      } return;
    }
    if (act === 'roundMinus') {
      var itm = getItem(el.dataset.id);
      if (itm && itm.plan.rounds > 1 && ((itm.rounds[itm.plan.rounds - 1] || 0) === 0)) {
        itm.rounds.pop(); itm.plan.rounds -= 1; itm.u = Date.now(); DB.u = itm.u; save(); paintModal(true);
      } return;
    }
    if (act === 'backfillNew') { openModal({ type: 'backfill', itemId: el.dataset.id }); return; }
    if (act === 'recEdit') { openModal({ type: 'backfill', itemId: el.dataset.id, recId: el.dataset.rid }); return; }
    if (act === 'recDel') { delRecord(el.dataset.id, el.dataset.rid); return; }
    if (act === 'bfMode') {
      if (M && M.type === 'backfill') {
        var dateV = ($('bDate') || {}).value || todayStr();
        var minV = ($('bMin') || {}).value || '';
        var sV = ($('bS') || {}).value || '', eV = ($('bE') || {}).value || '';
        var rV = ($('bRound') || {}).value;
        M.mode = el.dataset.m;
        M.keepDate = dateV; M.keepMin = minV; M.keepS = sV; M.keepE = eV;
        if (rV !== undefined && rV !== '') M.round = num(rV, -1);
        paintModal();
        if ($('bDate') && M.keepDate) $('bDate').value = M.keepDate;
        if ($('bRound') && M.round !== undefined) $('bRound').value = String(M.round);
        if (M.mode === 'min' && $('bMin')) $('bMin').value = M.keepMin || M.prefillMin || '';
        if (M.mode === 'range') { if ($('bS')) $('bS').value = M.keepS || ''; if ($('bE')) $('bE').value = M.keepE || ''; }
      } return;
    }
    if (act === 'saveBackfill') { saveBackfillForm(); return; }
    if (act === 'recKeep') {
      var elap = settleTimer(); closeModal(); refresh();
      if (elap >= 1000) toast('已记录 ' + fmtDurShort(elap / 1000));
      return;
    }
    if (act === 'recChange') {
      var tm = DB.timer; var itemId = tm ? tm.itemId : null;
      var el2 = tm ? timerElapsed(tm, Date.now()) : 0;
      DB.timer = null; rawSave();
      if (itemId) openModal({ type: 'backfill', itemId: itemId, prefillMin: Math.max(1, Math.round(el2 / 60000)) });
      return;
    }
    if (act === 'recDrop') { DB.timer = null; save(); closeModal(); refresh(); toast('已丢掉'); return; }
    if (act === 'go') {
      var v = el.dataset.view; closeModal();
      if (v) setView(v);
      return;
    }
    if (act === 'rvSel') {
      var st0 = ensureReview();
      st0.sel = el.dataset.date || todayStr(); st0.mode = 'sel';
      renderReview(); return;
    }
    if (act === 'rvMode') {
      var st1 = ensureReview();
      st1.mode = el.dataset.mode === 'month' ? 'month' : 'sel';
      renderReview(); return;
    }
    if (act === 'rvPrev' || act === 'rvNext' || act === 'rvNow') {
      var st2 = ensureReview();
      if (act === 'rvNow') { var d1 = new Date(); st2.y = d1.getFullYear(); st2.m = d1.getMonth(); st2.sel = todayStr(); }
      if (act === 'rvPrev') { st2.m--; if (st2.m < 0) { st2.m = 11; st2.y--; } }
      if (act === 'rvNext') { st2.m++; if (st2.m > 11) { st2.m = 0; st2.y++; } }
      fixReviewSel(st2);
      renderReview(); return;
    }
    if (act === 'cfg') {
      var k = el.dataset.k, dlt = num(el.dataset.d, 0);
      var limits = { rounds: [1, 10], perRound: [1, 20], read: [1, 20], retell: [1, 20] };
      var lim = limits[k]; if (!lim) return;
      DB.config[k] = clamp(DB.config[k] + dlt, lim[0], lim[1]);
      DB.config.cfgU = Date.now(); DB.u = DB.config.cfgU; save(); renderSettings(); return;
    }
    if (act === 'cfgReset') {
      var c0 = DB.config;
      c0.rounds = 4; c0.perRound = 5; c0.read = 5; c0.retell = 5; c0.cfgU = Date.now(); DB.u = c0.cfgU;
      save(); renderSettings(); toast('已恢复默认'); return;
    }
    if (act === 'syncSave') {
      syncCfg.gistId = (($('syncGist') || {}).value || '').trim();
      syncCfg.token = (($('syncToken') || {}).value || '').trim();
      saveSyncCfg(); syncNow(true); return;
    }
    if (act === 'syncNow') { syncNow(true); return; }
    if (act === 'exportDB') { exportDB(); return; }
    if (act === 'pickTheme') { toggleTheme(el.dataset.id); return; }
    if (act === 'more') { openModal({ type: 'more' }); return; }
    if (act === 'noop') return;
  });

  document.addEventListener('click', function (e) {
    var b = e.target.closest('#sideNav button, #mtab button');
    if (!b) return;
    var v = b.dataset.view;
    if (v === 'more') { openModal({ type: 'more' }); return; }
    if (v) setView(v);
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.act === 'rvPick') {
      var st3 = ensureReview();
      st3.y = num(($('rvYear') || {}).value, st3.y);
      st3.m = num(($('rvMonth') || {}).value, st3.m);
      fixReviewSel(st3);
      renderReview(); return;
    }
    if (t.id === 'importFile') {
      var f = t.files && t.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var o = JSON.parse(rd.result);
          if (!window.confirm('导入会覆盖当前数据，继续？')) return;
          DB = norm(o); DB.timer = null; rawSave();
          applyTheme(DB.config.theme); renderAll(); toast('已导入');
        } catch (err) { toast('文件解析失败'); }
      };
      rd.readAsText(f, 'utf-8'); t.value = '';
      return;
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && M) closeModal();
  });

  function saveBackfillForm() {
    if (!M || M.type !== 'backfill') return;
    var it = getItem(M.itemId); if (!it) { closeModal(); return; }
    var date = ($('bDate') || {}).value || todayStr();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = todayStr();
    var mode = M.mode || ($('bMin') ? 'min' : 'range');
    var sec = 0, startTs = 0, endTs = 0;
    if (mode === 'min') {
      var mv = Number((($('bMin') || {}).value || '').trim());
      if (!(mv > 0)) { toast('分钟数要大于 0'); return; }
      sec = Math.round(mv * 60);
    } else {
      var sv = ($('bS') || {}).value || '', ev = ($('bE') || {}).value || '';
      if (!sv || !ev) { toast('填开始和结束时间'); return; }
      var sdt = new Date(date + 'T' + sv + ':00'), edt = new Date(date + 'T' + ev + ':00');
      if (isNaN(sdt.getTime()) || isNaN(edt.getTime())) { toast('时间格式不对'); return; }
      if (edt <= sdt) edt = new Date(edt.getTime() + 86400000);
      sec = Math.round((edt - sdt) / 1000); startTs = sdt.getTime(); endTs = edt.getTime();
    }
    var now = Date.now();
    var selR = ($('bRound') || {}).value;
    if (M.recId) {
      var rec = (it.records || []).filter(function (r) { return r.id === M.recId; })[0];
      if (rec) {
        rec.date = date; rec.sec = sec; rec.startTs = startTs; rec.endTs = endTs; rec.manual = true;
        if (selR !== undefined && selR !== '') rec.round = num(selR, -1);
      }
    } else {
      var newRound = (selR !== undefined && selR !== '') ? num(selR, -1) : roundForDate(it, date);
      it.records.push({ id: uid('r'), date: date, startTs: startTs, endTs: endTs, sec: sec, manual: true, round: newRound });
    }
    it.u = now; DB.u = now; save(); closeModal(); refresh(); toast('已保存');
  }
  function exportDB() {
    var data = JSON.stringify(payloadDoc(DB), null, 2);
    var blob = new Blob([data], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'listening-bench-backup-' + todayStr() + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    DB = loadDB();
    applyTheme(DB.config.theme);
    setView('today');
    renderSideFt();
    setInterval(tick, 1000);
    setTimeout(checkTimerRecovery, 300);
    if (syncCfg.gistId && syncCfg.token) setTimeout(function () { syncNow(false); }, 600);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  /* 供自动化测试访问 */
  window.__LB = { get DB() { return DB; }, norm: norm, mergeDB: mergeDB, todayStr: todayStr };
})();
