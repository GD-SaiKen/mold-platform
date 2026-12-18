/* ==================== 基础 ==================== */
var S = { token: localStorage.getItem('rp_token') || '', user: null, boot: null, view: 'dash',
  site: localStorage.getItem('rp_site') || '', version: 0, viewVersion: 0, cur: null, dirty: {},
  siteBusy: false, bootBusy: false, authBusy: false };
/* 双平台：api 调用统一追加 site 参数（单点注入），登录/登出/版本探测除外 */
function apiPath(path, site) {
  if (path.indexOf('/api/') !== 0) return path;
  var endpoint = '/api/maintenance/' + path.slice(5);
  if (path === '/api/login' || path === '/api/logout') return endpoint;
  return endpoint + (endpoint.indexOf('?') > -1 ? '&' : '?') + 'site=' + encodeURIComponent(site || '');
}
var $ = function (s, r) { return (r || document).querySelector(s); };
var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
function esc(s) {
  return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function toast(msg, isErr) {
  if (!msg) return;
  var t = $('#toast'); t.textContent = msg; t.className = 'toast on' + (isErr ? ' err' : '');
  clearTimeout(t._tm); t._tm = setTimeout(function () { t.className = 'toast'; }, 2600);
}
function judgeBadges(g) {
  if (!g) return '<span class="muted">—</span>';
  var b = function (v, ch, title) {
    var cls = v === '是' ? 'jd-y' : v === '否' ? 'jd-n' : 'jd-b';
    return '<span class="jd ' + cls + '" title="' + title + '：' + (v || '未到判定时点') + '">' + ch + '</span>';
  };
  var out = b(g.n, '回', '按首次回复是否按时') + b(g.t, '企', '按企划要求是否按时') +
    b(g.u, '试', '车间试模是否及时') + b(g.v, '确', '确认是否及时');
  if (g.jump) out += '<span class="jd jd-j" title="首次回复跳票">跳</span>';
  return out;
}
function fmtPct(v) { return v === null || v === undefined ? '—' : v.toFixed(1) + '%'; }
function fmtNum(v) { return v === null || v === undefined ? '—' : String(v); }
function todayStr() { var d = new Date(Date.now() + 8 * 3600e3); return d.toISOString().slice(0, 10); }
function monthLabel() {
  if (LF.all) return '全部月份';
  var ym = LF.month || todayStr().slice(0, 7);
  return ym.slice(0, 4) + '年' + (+ym.slice(5, 7)) + '月';
}
function monthBounds(ym) {
  var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
  var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: ym + '-01', to: ym + '-' + ('0' + last).slice(-2) };
}

/* MM/DD 短日期（与原表 Z 列一致） */
function mdOf(d) { return d ? String(d).slice(5).replace('-', '/') : ''; }

/* 单号 / 模具编号占位：未补录时显示灰色「待补」，不伪造编号。
   label 可选（如「单号」「模具」），用于同一格里同时放两个编号时区分缺的是哪一个 */
function nm(v, label) {
  if (!v) return '<span class="muted small">' + (label ? label + '待补' : '待补') + '</span>';
  return String(v).indexOf('（未编号）') === 0
    ? '<span class="muted">' + esc(v) + '</span>' : esc(v);
}

/* 品号 + 品名并排（原表 C、D 列）：品号是现场找模具的第一标识，必须跟在品名前面。
   两者都空时给明确占位，避免看起来像整格空白/渲染问题 */
function pn(partNo, partName) {
  /* 品号全平台统一加大加粗（2026-11-24）：现场高频查看；品名保持原样 */
  var a = partNo ? '<b style="font-size:14px;color:#22303F">' + esc(partNo) + '</b>' : '', b = esc(partName || '');
  if (a) return a + ' · ' + b;
  if (b) return b;
  return '<span class="muted small">待补（品号/品名）</span>';
}

/* 3100 裸 JSON 与 Nest 异常信封共用文案解析。 */
function errMsg(j) {
  return (j && (j.error || j.message || j.msg)) || '';
}

function requestContext() {
  var version = S.version, token = S.token;
  return function () { return version === S.version && token === S.token; };
}
function requestError(message, status) {
  var error = new Error(message);
  error.status = status;
  return error;
}
function staleResponse() {
  var error = new Error('');
  error.stale = true;
  return error;
}
var repairVersions = Object.create(null);
function rememberRepairVersions(value) {
  if (!value || typeof value !== 'object') return;
  if (value.id && Number.isInteger(value.version)) repairVersions[value.id] = value.version;
  Object.keys(value).forEach(function (key) {
    if (value[key] && typeof value[key] === 'object') rememberRepairVersions(value[key]);
  });
}
function api(path, opt) {
  opt = opt || {};
  var method = opt.method || 'GET';
  var writing = method !== 'GET';
  // 记录实际读取的版本，绝不在提交前偷偷读取最新版本覆盖并发保护。
  var orderPath = path.match(/^\/api\/repairs\/([\w-]+)(?:\/(?:claim|urge|accept))?$/);
  if (writing && orderPath) {
    opt.body = Object.assign({}, opt.body || {});
    if (opt.body.version === undefined && repairVersions[orderPath[1]] !== undefined) opt.body.version = repairVersions[orderPath[1]];
  }
  var token = S.token;
  // 认证请求不绑定厂区代次：同一个令牌的退出或改密结果必须生效。
  var valid = writing && ['/api/login', '/api/logout', '/api/changepwd'].includes(path)
    ? function () { return token === S.token; } : requestContext();
  if (writing && S.siteBusy && path !== '/api/logout') return Promise.reject(new Error('正在切换平台，请稍后操作'));
  var h = { 'Content-Type': 'application/json' };
  if (S.token) h.Authorization = 'Bearer ' + S.token;
  var url = apiPath(path, opt.site === undefined ? S.site : opt.site);
  return fetch(url, { method: method, headers: h, body: opt.body ? JSON.stringify(opt.body) : undefined })
    .then(function (r) {
      return (opt.download && r.ok && !(r.headers.get('content-type') || '').includes('json')
        ? r.blob() : r.json().catch(function () { return null; })).then(function (j) {
           if (!valid()) throw staleResponse();
           if (r.ok && j) rememberRepairVersions(j);
          var protectedRequest = Boolean(S.token) && path !== '/api/login' && path !== '/api/logout';
          if (protectedRequest && r.status === 401) logout(true);
          if (protectedRequest && r.status === 403 && j && j.code === 'MAINTENANCE_ACCESS_REVOKED') {
            clearSiteView();
            recovery(errMsg(j), true);
            if (writing) throw requestError(errMsg(j), 403);
            throw staleResponse();
          }
          if (protectedRequest && r.status === 403 && j && j.code === 'SITE_FORBIDDEN' && !opt.noSiteRecovery) {
            recoverSite();
            if (writing) throw requestError(errMsg(j), 403);
            throw staleResponse();
          }
          if (protectedRequest && r.status === 403 && j && j.code === 'PWD_CHANGE_REQUIRED') {
            S.version++; S.boot = null; S.siteChoice = null; S.bootBusy = false; S.siteBusy = false;
            closeDrawer();
            recovery('首次登录请先修改密码', false);
            showPwd(true);
            var passwordError = requestError(errMsg(j), 403);
            passwordError.pwdChange = true;
            throw passwordError;
          }
          if (!r.ok) {
            var notice = errMsg(j) || '请求失败 ' + r.status;
            if (writing && r.status >= 500) notice += '。请先核对操作结果再重试';
            throw requestError(notice, r.status);
          }
          if (j === null || (opt.download && !(j instanceof Blob))) {
            throw requestError(writing ? '响应异常，请先核对操作结果再重试' : '服务器响应异常，请稍后重试', r.status);
          }
          if (writing && /^\/api\/repairs(?:\/|$)/.test(path)) S.ledgerSummary = null;
          return j;
        });
    }, function () {
      if (!valid()) throw staleResponse();
      throw requestError(writing ? '连接中断，请先核对操作结果再重试' : '无法连接服务器，请稍后重试', 0);
    });
}

/* 带认证头的文件下载（CSV/Excel 导出）：浏览器 <a href>/location 跳转不带 Authorization 头，必须走 fetch */
function downloadFile(path, name) {
  return api(path, { download: true }).then(function (b) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = name || 'download';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
  }).catch(function (e) { if (!e.stale) toast(e.message || '导出失败', true); });
}

/* ==================== 登录 ==================== */
function doLogin() {
  if ($('#lgBtn').disabled || S.token || S.authBusy) return;
  var u = $('#lgUser').value.trim(), p = $('#lgPwd').value;
  if (!u || !p) return toast('请输入账号和密码', true);
  $('#lgBtn').disabled = true;
  api('/api/login', { method: 'POST', body: { username: u, password: p } }).then(function (j) {
    S.version++; S.token = j.token; localStorage.setItem('rp_token', j.token); S.user = j.user;
    return boot();
  }).catch(function (e) { toast(e.message, true); })
    .finally(function () { $('#lgBtn').disabled = false; });
}
function logout(silent) {
  if (!silent && S.token) {
    if (S.authBusy) return;
    S.authBusy = true;
    return api('/api/logout', { method: 'POST' }).catch(function (e) {
      if (e.status !== 401) throw e;
    }).then(function () {
      logout(true); toast('已退出');
    }).catch(function (e) {
      if (!e.stale) toast(e.message, true);
    }).finally(function () { S.authBusy = false; });
  }
  localStorage.removeItem('rp_token'); S.version++; S.token = ''; S.user = null; S.boot = null;
  S.siteChoice = null; S.siteBusy = false; S.bootBusy = false;
  resetLists();
  closeDrawer(); closeModal();
  $('#view').replaceChildren();
  $('#lgPwd').value = '';
  $('#lgRecovery').classList.add('hidden'); $('#lgForm').classList.remove('hidden');
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
  if (!silent) toast('已退出');
}

/* ==================== 启动 ==================== */
function recovery(message, retry) {
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
  $('#lgForm').classList.add('hidden'); $('#lgRecovery').classList.remove('hidden');
  $('#lgStatus').textContent = message;
  $('#lgRetry').classList.toggle('hidden', !retry);
}
function clearSiteView() {
  S.version++; S.viewVersion++;
  S.site = ''; S.user = null; S.boot = null; S.siteChoice = null; S.siteBusy = false; S.bootBusy = false;
  localStorage.removeItem('rp_site');
  closeDrawer(); closeModal(); resetLists();
  $('#view').replaceChildren();
}
function recoverSite() {
  clearSiteView();
  S.siteBusy = true;
  recovery('当前厂区不可用，正在重新读取权限…', false);
  var valid = requestContext();
  return api('/api/me', { site: '', noSiteRecovery: true }).then(function (j) {
    if (!valid()) return;
    S.user = j.user;
    var sites = (j.user && j.user.sites) || [];
    if (!sites.length) throw new Error('没有可用厂区，请联系管理员');
    S.siteBusy = false;
    return boot(sites[0], true);
  }).catch(function (e) {
    if (valid()) recovery(e.message, true);
  }).finally(function () {
    if (valid()) S.siteBusy = false;
  });
}
function boot(site, noSiteRecovery) {
  if (!S.token || S.bootBusy) return Promise.resolve();
  var valid = requestContext();
  S.bootBusy = true;
  recovery('正在加载工作平台…', false);
  return api('/api/bootstrap', { site: site, noSiteRecovery: noSiteRecovery }).then(function (b) {
    S.user = b.me;
    var sites = b.me.sites || [];
    if (sites.length > 1) {
      S.siteChoice = b;
      recovery('请选择工作平台', true);
      showSitePicker(sites, b.curSite);
      return;
    }
    enterApp(b);
  }).catch(function (e) {
    if (valid() && !e.pwdChange && !e.stale) recovery(e.message, true);
  }).finally(function () {
    if (valid()) S.bootBusy = false;
  });
}
/* 平台选择页（双平台账号登录后出现）：按 me.sites 渲染两张卡 */
function showSitePicker(sites, selected) {
  var desc = {
    '注塑': '注塑模具维修 · 赛肯',
    '压铸': '压铸模具维修 · 清远'
  };
  var h = '<div class="modal"><div class="mbg" onclick="closeModal()"></div><div class="mbox" style="max-width:560px">' +
    '<div class="mh">选择工作平台</div><div class="mbody">' +
    '<div class="small muted" style="margin-bottom:12px">' + esc(S.user.name) + '，请选择要进入的平台（之后可随时在右上角切换）：</div>' +
    '<div style="display:flex;gap:14px">' + sites.map(function (s) {
        var on = s === selected;
      return '<div class="site-card' + (on ? ' on' : '') + '" onclick="pickSite(\'' + s + '\')" data-s="' + s + '">' +
        '<div class="t">' + esc(s) + '</div><div class="d">' + (desc[s] || s) + '</div>' +
        '<div class="go">进入 →</div></div>';
    }).join('') + '</div></div>' +
    '<div class="mf"><button class="btn ghost" onclick="pickSite(S.siteChoice.curSite)">使用上次选择（' + esc(selected) + '）</button></div></div></div>';
  $('#modalHost').innerHTML = h;
}
function pickSite(s) {
  switchSite(s);
}
function enterApp(b) {
  S.version++; S.bootBusy = false; S.siteBusy = false; S.siteChoice = null;
  closeDrawer(); closeModal(); resetLists();
  S.boot = b; S.site = b.curSite; S.user = b.me;
  S.user.caps = b.caps; S.user.wr = b.myWriteRole; S.user.site = b.curSite;
  localStorage.setItem('rp_site', b.curSite);
  renderWho(); renderSiteSw();
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  go('dash');
}
/* 头部平台切换（双平台账号可见） */
function renderSiteSw() {
  var sites = (S.user && S.user.sites) || [];
  var el = $('#siteSw');
  if (!el) return;
  if (sites.length < 2) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = sites.map(function (s) {
    return '<button class="btn sm ' + (s === S.site ? '' : 'ghost') + '" onclick="switchSite(\'' + s + '\')">' + esc(s) + '</button>';
  }).join('');
}
function switchSite(s) {
  if (S.siteBusy || S.authBusy || !S.token || (!S.siteChoice && s === S.site)) return;
  if (Object.keys(S.dirty).length && !confirm('切换工作平台会放弃尚未保存的修改，仍要切换吗？')) return;
  var valid = requestContext();
  S.siteBusy = true;
  var existing = S.siteChoice && S.siteChoice.curSite === s ? S.siteChoice : null;
  var selected = existing ? Promise.resolve(existing) : api('/api/bootstrap', { site: s });
  return selected.then(function (b) {
    if (!valid()) return;
    if (b.curSite !== s) {
      S.boot = null; S.siteChoice = null;
      S.version++;
      closeDrawer(); closeModal();
      $('#view').replaceChildren();
      recovery('该平台已不可用，请重新加载', true);
      S.siteBusy = false;
      return;
    }
    enterApp(b);
    if (!existing) toast('已切换到「' + s + '」平台');
  }).catch(function (e) {
    if (valid() && !e.pwdChange) toast(e.message, true);
  }).finally(function () {
    if (valid()) S.siteBusy = false;
  });
}
function renderWho() {
  var u = S.user, c = (u && u.caps) || {};
  $('#whoName').textContent = u.name;
  $('#ava').textContent = (u.name || '?').slice(-2);
  $('#roleTag').textContent = (u.dept || '部门待补') + ' · ' +
    (c.admin ? '管理员' : c.manage ? '主管' : c.repair ? '维修' : c.confirm ? '试模/品质' : '报修');
  $('#navTodo').classList.add('hidden');
}

/* ==================== 路由 ==================== */
var TITLES = {
  dash: ['工作台', '在修进度、超期风险与部门协同'],
  todo: ['我的待办', '按流程位置归集，点开即可办'],
  mine: ['我报的单', '本部门提报的修模单，可催办与验收'],
  ledger: ['修模台账', '全部返修单，按节点填报'],
  molds: ['按模具归集', '一副模修了几次、卡在哪'],
  week: ['计划日期', '按企划要求完成日看在修；修模顺序、企划要求完成日、模具状态由计划/制工填写'],
  report: ['期间报表', '日/周/月/年汇总，可导出'],
  assess: ['考核汇总', '按维修人的每月考核与全年累计，可导出 Excel'],
  users: ['人员与权限', '谁属于哪个部门、能做什么动作']
};
function go(v) {
  S.viewVersion++;
  S.view = v;
  $$('#nav a').forEach(function (a) { a.classList.toggle('on', a.dataset.v === v); });
  $('#pageTitle').textContent = TITLES[v][0];
  $('#pageCrumb').textContent = TITLES[v][1];
  $('#side').classList.remove('on');
  $('#backdrop').classList.add('hidden');
  if (v === 'dash') viewDash();
  if (v === 'todo') viewTodo();
  if (v === 'mine') viewMine();
  if (v === 'ledger') viewLedger();
  if (v === 'molds') viewMolds();
  if (v === 'week') viewWeek();
  if (v === 'report') viewReport();
  if (v === 'assess') viewAssess();
  if (v === 'users') viewUsers();
}
function viewContext(view) {
  var valid = requestContext(), version = S.viewVersion;
  return function () { return valid() && version === S.viewVersion && S.view === view; };
}
function retryContent(el, message, action) {
  el.innerHTML = '<div class="empty">' + esc(message) + ' <button type="button" class="btn sm ghost">重试加载</button></div>';
  $('button', el).onclick = action;
}
function updateTodoBadge(counts) {
  var isPlan = S.boot && (S.boot.myWriteRole === '计划' || (S.user.caps && S.user.caps.admin));
  var n = counts.claim + counts.fill + counts.confirm + (isPlan ? (counts.plan || 0) : 0);
  var el = $('#navTodo');
  el.textContent = n; el.classList.toggle('hidden', !n);
}
var todoRequest = 0;
function refreshTodo() {
  if (!S.boot) return Promise.resolve();
  var version = S.version;
  if (S.todoPending && S.todoPending.version === version) return S.todoPending.promise;
  var request = ++todoRequest;
  var promise = api('/api/todo?countsOnly=1').then(function (t) {
    if (request === todoRequest) updateTodoBadge(t.counts);
  }).catch(function () {}).finally(function () {
    if (S.todoPending && S.todoPending.promise === promise) S.todoPending = null;
  });
  S.todoPending = { version: version, promise: promise };
  return promise;
}

/* ==================== 工作台 ==================== */
function statCard(lb, val, unit, ft, cls) {
  return '<div class="kpi ' + (cls || '') + '"><div class="lb">' + lb + '</div>' +
    '<div class="val">' + val + (unit ? '<small>' + unit + '</small>' : '') + '</div>' +
    '<div class="ft">' + (ft || '') + '</div></div>';
}
/* 模具状态（原表红色 R 列）只读小标：OK 绿 / NG 红 / 空白灰 —— 工作台等纯查看场景共用 */
function resPill(v) {
  return v === 'OK' ? '<span class="pill" style="background:#2E7D46;color:#fff">OK</span>'
    : v === 'NG' ? '<span class="pill" style="background:#A32D2D;color:#fff">NG</span>'
      : '<span class="small muted">空白</span>';
}
function viewDash() {
  var valid = viewContext('dash'), request = ++todoRequest;
  var loading = document.createElement('div');
  loading.className = 'empty'; loading.textContent = '加载中…';
  $('#view').replaceChildren(loading);
  api('/api/stats').then(function (s) {
    if (!valid() || !loading.isConnected) return;
    if (request === todoRequest) updateTodoBadge(s.todoCounts);
    var m = s.metrics;
    var hasReport = s.total ? 0 : 0;
    var html = '';
    /* 2026-11-24 全员公告：模具状态判定规则（防误填 OK 导致误结案） */
    html += '<div class="card" style="border-left:4px solid #E8A33D;background:#FFF8EC;padding:10px 14px;margin-bottom:12px">' +
      '<b>规则说明（2026-11-24 起）</b>：模具状态（原表 OK/NG 列）需先有「实际试模」或「试模确认」日期才能判定——' +
      '填 OK 流程状态自动变「已结案」、填 NG 变「待返修」，请勿在未试模时填写；' +
      '没有试模/确认日期时系统会拒绝判定（空白＝未判定）。</div>';
    html += '<div class="kpis">';
    html += statCard('在修单量', s.openNow, '单', '占全部 ' + fmtPct(s.total ? s.openNow / s.total * 100 : 0));
    html += statCard('超期未回复', s.overdueReply, '单', '超开单 2 天未回复', s.overdueReply ? 'bad' : 'ok');
    html += statCard('超期未结案', s.overdueClose, '单', '已过企划要求完成日', s.overdueClose ? 'bad' : 'ok');
    html += statCard('本月开单', s.monthNew, '单', '本周 ' + s.weekNew + ' 单');
    html += statCard('本月结案', s.closedThisMonth, '单', '试模 OK 且已确认');
    html += statCard('一次通过率', m.firstPass.rate === null ? '—' : m.firstPass.rate.toFixed(1), '%',
      m.firstPass.num + '/' + m.firstPass.den + ' 副模首修即 OK', m.firstPass.rate !== null && m.firstPass.rate < 60 ? 'warn' : 'ok');
    html += '</div>';

    html += '<div class="grid2">';
    /* 趋势 */
    html += '<div class="card"><div class="card-h"><h3>近 14 天开单与结案</h3>' +
      '<div class="note">蓝＝开单　绿＝结案　灰＝净增</div></div>' + trendSvg(s.trend) + '</div>';
    /* 状态分布 */
    html += '<div class="card"><div class="card-h"><h3>当前状态分布</h3><div class="note">共 ' + s.total + ' 单</div></div>';
    html += statusBars(s.byStatus, s.total);
    html += '</div></div>';

    html += '<div class="grid2">';
    /* 四个率：承诺达成率是考核重点（模房承诺的时间是否能完成） */
    html += '<div class="card"><div class="card-h"><h3>过程质量（全量口径）</h3><div class="note">分子/分母可直接核对</div></div>' +
      '<div class="grid2">' +
      rateBox('承诺达成率 ★考核重点', m.promise, '模具到车间 ≤ 模房承诺完成日；未到期不进分母') +
      rateBox('计划达成率（企划口径）', m.plan, '确认日 ≤ 企划要求完成日，保留对照') +
      rateBox('一次通过率', m.firstPass, '首修单试模即 OK') +
      rateBox('制工回复及时率', m.reply, '开单 2 天内回复') + '</div>' +
      '<div class="small muted" style="margin-top:10px">回复中位天数 <b style="color:#2C2C2A">' + (m.reply.medianDays === null ? '—' : m.reply.medianDays + ' 天') +
      '</b>　│　已承诺待判定 ' + (m.promise.promised - m.promise.den) + ' 单' +
      '　│　判定 OK 率 ' + fmtPct(m.okRate) + '</div>' +
      (s.overdueTop && s.overdueTop.length ?
        '<div class="sec-t" style="margin:14px 0 6px">超期最久，优先跟</div>' +
        '<table class="tb"><thead><tr><th>单号</th><th>模具 / 品号 · 品名</th><th>流程状态</th><th>模具状态</th><th>维修人</th><th class="num">逾期</th></tr></thead><tbody>' +
        s.overdueTop.map(function (o) {
          return '<tr style="cursor:pointer" onclick="openRepair(\'' + o.id + '\')">' +
            '<td class="mono">' + nm(o.no) + '</td>' +
            '<td><div>' + nm(o.moldNo) + '</div><div class="small muted">' + pn(o.partNo, o.partName) + '</div></td>' +
            '<td><span class="pill s-' + esc(o.status) + '">' + esc(o.status) + '</span></td>' +
            '<td>' + resPill(o.result) + '</td>' +
            '<td class="small">' + esc(o.repairer) + '</td>' +
            '<td class="num ov">' + o.days + '天</td></tr>';
        }).join('') + '</tbody></table>' : '') +
      '</div>';
    /* 异常类型 */
    var missType = (s.typeStats.filter(function (x) { return x.name === '待补'; })[0] || { orders: 0 }).orders;
    html += '<div class="card"><div class="card-h"><h3>异常类型分布</h3><div class="note">' + (missType ? missType + ' 单未分类' : '分类完整') + '</div></div>' +
      tableType(s.typeStats) + '</div>';
    html += '</div>';

    /* 特急模具：按「企划要求完成日」排先后（特急时间点已并入该列） */
    if (s.urgentList && s.urgentList.length) {
      html += '<div class="card"><div class="card-h"><h3>特急模具 · 急忙顺序</h3>' +
        '<div class="note">按「企划要求完成日」由早到晚排，谁先谁后一眼看出；未填日期的排在最后</div></div>' +
        '<div style="overflow:auto"><table class="tb"><thead><tr><th class="num">顺序</th><th>企划要求完成日</th>' +
        '<th>模具 / 品号 · 品名</th><th>流程状态</th><th>模具状态</th><th>维修人</th><th class="num">已开单</th></tr></thead><tbody>' +
        s.urgentList.map(function (u, i) {
          var left = u.daysLeft;
          var pd = u.planDate || u.reqDate || u.urgentDate || '';
          var when = pd
            ? mdOf(pd) + ' <span class="small ' + (left !== null && left <= 1 ? 'ov' : 'muted') + '">' +
              (left === null ? '' : left < 0 ? '已过 ' + (-left) + ' 天' : left === 0 ? '今天' : '剩 ' + left + ' 天') + '</span>'
            : '<span class="small ov">待定</span>';
          return '<tr style="cursor:pointer" onclick="openRepair(\'' + u.id + '\')">' +
            '<td class="num"><b>' + (i + 1) + '</b></td>' +
            '<td class="mono">' + when + '</td>' +
            '<td><div>' + nm(u.moldNo) + '</div><div class="small muted">' + pn(u.partNo, u.partName) + '</div></td>' +
            '<td><span class="pill s-' + esc(u.status) + '">' + esc(u.status) + '</span></td>' +
            '<td>' + resPill(u.result) + '</td>' +
            '<td class="small">' + esc(u.repairer) + '</td>' +
            '<td class="num small">' + (u.ageDays === null ? '—' : u.ageDays + '天') + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }

    /* 部门协同 */
    html += '<div class="card"><div class="card-h"><h3>部门协同</h3>' +
      '<div class="note">承接部门＝维修人所属部门；报修部门仅平台内新单有值</div></div>' +
      '<div style="overflow:auto">' + tableDept(s.byDept) + '</div></div>';

    /* 维修人 */
    html += '<div class="card"><div class="card-h"><h3>按维修人</h3><div class="note">单量 · 在修 · 按期结案 · 一次通过</div></div>' +
      '<div style="overflow:auto">' + tableRepairer(s.byRepairer) + '</div></div>';

    /* 高频返修模 */
    html += '<div class="card"><div class="card-h"><h3>返修最频繁的模具（Top 10）</h3>' +
      '<div class="note">累计返修次数高＝设计或生产系统性问题，建议立项复盘</div></div>' + tableTopMolds(s.topMolds) + '</div>';

    $('#view').innerHTML = html;
  }).catch(function (e) {
    if (valid() && loading.isConnected) retryContent($('#view'), e.message, viewDash);
  });
}
function trendSvg(trend) {
  var keys = Object.keys(trend);
  var max = 1;
  keys.forEach(function (k) { max = Math.max(max, trend[k].open, trend[k].close); });
  var W = 620, H = 190, pad = 26, bw = (W - pad * 2) / keys.length * 0.5;
  var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block">';
  svg += '<line x1="' + pad + '" y1="' + (H - 30) + '" x2="' + (W - pad) + '" y2="' + (H - 30) + '" stroke="#E3E1D9"/>';
  [0.25, 0.5, 0.75, 1].forEach(function (f) {
    var y = (H - 30) - f * (H - 56);
    svg += '<line x1="' + pad + '" y1="' + y + '" x2="' + (W - pad) + '" y2="' + y + '" stroke="#F4F3EE" stroke-dasharray="3 3"/>';
    svg += '<text x="' + (pad - 6) + '" y="' + (y + 3) + '" font-size="9" fill="#A9A79F" text-anchor="end">' + Math.round(max * f) + '</text>';
  });
  keys.forEach(function (k, i) {
    var cx = pad + (i + 0.5) * (W - pad * 2) / keys.length;
    var h1 = trend[k].open / max * (H - 56), h2 = trend[k].close / max * (H - 56);
    svg += '<rect x="' + (cx - bw - 1) + '" y="' + (H - 30 - h1) + '" width="' + bw + '" height="' + Math.max(h1, 0.6) + '" fill="#185FA5" rx="2" opacity=".88"/>';
    svg += '<rect x="' + (cx + 1) + '" y="' + (H - 30 - h2) + '" width="' + bw + '" height="' + Math.max(h2, 0.6) + '" fill="#0F6E56" rx="2" opacity=".88"/>';
    if (i % 2 === 0) svg += '<text x="' + cx + '" y="' + (H - 14) + '" font-size="9" fill="#888780" text-anchor="middle">' + k.slice(5) + '</text>';
  });
  svg += '</svg>';
  var sumO = 0, sumC = 0;
  keys.forEach(function (k) { sumO += trend[k].open; sumC += trend[k].close; });
  return svg + '<div class="small muted" style="margin-top:6px">14 天合计：开单 <b style="color:#185FA5">' + sumO + '</b> 单，结案 <b style="color:#0F6E56">' + sumC +
    '</b> 单，净增 <b style="color:' + (sumO - sumC > 0 ? '#A32D2D' : '#0F6E56') + '">' + (sumO - sumC > 0 ? '+' : '') + (sumO - sumC) + '</b></div>';
}
function statusBars(byStatus, total) {
  var order = ['待接单', '已接单', '维修中', '待试模', '待确认', '待判定', '待返修', '已结案'];
  var colors = { '待接单': '#9A988F', '已接单': '#185FA5', '维修中': '#2E7FC0', '待试模': '#D08A18', '待确认': '#E0A03A', '待判定': '#B5713A', '待返修': '#A32D2D', '已结案': '#0F6E56' };
  var h = '<div style="display:flex;flex-direction:column;gap:9px">';
  order.forEach(function (k) {
    var v = byStatus[k] || 0, p = total ? v / total * 100 : 0;
    h += '<div style="display:flex;align-items:center;gap:9px;font-size:12.5px">' +
      '<span style="width:56px;color:#5E5E58">' + k + '</span>' +
      '<div class="bar-wrap" style="flex:1"><i style="width:' + Math.max(p, v ? 1.5 : 0) + '%;background:' + colors[k] + '"></i></div>' +
      '<b style="width:38px;text-align:right;font-variant-numeric:tabular-nums">' + v + '</b>' +
      '<span class="muted" style="width:40px;text-align:right;font-size:11.5px">' + p.toFixed(1) + '%</span></div>';
  });
  return h + '</div>';
}
function rateBox(name, obj, desc) {
  var cls = obj.rate === null ? '' : obj.rate >= 80 ? 'var(--ok)' : obj.rate >= 60 ? 'var(--warn)' : 'var(--bad)';
  return '<div style="background:#FAFAF7;border:1px solid #EDECE6;border-radius:10px;padding:11px 12px">' +
    '<div class="small" style="color:#2B3A55;font-weight:600">' + name + '</div>' +
    '<div style="font-size:23px;font-weight:650;color:' + cls + ';line-height:1.25;margin:2px 0">' + fmtPct(obj.rate) + '</div>' +
    '<div class="small muted">' + obj.num + ' / ' + obj.den + '</div>' +
    '<div class="small muted" style="font-size:11px">' + desc + '</div></div>';
}
function tableType(rows) {
  var h = '<table class="tb"><thead><tr><th>异常分类</th><th class="num">单量</th><th class="num">在修</th><th class="num">OK 率</th><th style="width:90px">占比</th></tr></thead><tbody>';
  var total = rows.reduce(function (a, r) { return a + r.orders; }, 0);
  rows.forEach(function (r) {
    h += '<tr><td>' + esc(r.name) + '</td><td class="num">' + r.orders + '</td><td class="num">' + r.open + '</td>' +
      '<td class="num">' + fmtPct(r.okRate) + '</td>' +
      '<td><div class="bar-wrap"><i style="width:' + (total ? r.orders / total * 100 : 0) + '%"></i></div></td></tr>';
  });
  return h + '</tbody></table>';
}
function tableRepairer(rows) {
  var h = '<table class="tb"><thead><tr><th>维修人</th><th class="num">累计单量</th><th class="num">在修</th><th class="num">回复及时率</th><th class="num">回复中位</th><th class="num">承诺达成率</th><th class="num">一次通过率</th></tr></thead><tbody>';
  rows.forEach(function (r) {
    h += '<tr><td><b>' + esc(r.name) + '</b></td><td class="num">' + r.orders + '</td><td class="num">' + r.open + '</td>' +
      '<td class="num">' + fmtPct(r.reply.rate) + '</td><td class="num">' + (r.reply.medianDays === null ? '—' : r.reply.medianDays + '天') + '</td>' +
      '<td class="num">' + fmtPct(r.promise.rate) + '</td><td class="num">' + fmtPct(r.firstPass.rate) + '</td></tr>';
  });
  return h + '</tbody></table>';
}
function tableDept(rows) {
  var h = '<table class="tb"><thead><tr><th>部门</th><th class="num">在册</th>' +
    '<th class="num">承接单量</th><th class="num">承接在修</th><th class="num">超期未结案</th><th class="num">回复及时率</th>' +
    '<th class="num">承诺达成率</th><th class="num">NG 率</th><th class="num">报修单量</th><th class="num">报修在修</th><th class="num">验收合格率</th></tr></thead><tbody>';
  (rows || []).forEach(function (d) {
    var ngRate = d.fixOrders ? d.ng / d.fixOrders * 100 : 0;
    h += '<tr><td><b>' + esc(d.dept) + '</b></td><td class="num muted">' + d.headcount + '</td>' +
      '<td class="num">' + (d.fixOrders || '—') + '</td><td class="num">' + (d.fixOpen || '—') + '</td>' +
      '<td class="num ' + (d.fixOverdue ? 'ov' : '') + '">' + (d.fixOverdue || '—') + '</td>' +
      '<td class="num">' + (d.fixOrders ? fmtPct(d.reply) : '—') + '</td>' +
      '<td class="num">' + (d.fixOrders ? fmtPct(d.promise) : '—') + '</td>' +
      '<td class="num ' + (ngRate > 35 ? 'ov' : '') + '">' + (d.fixOrders ? ngRate.toFixed(1) + '%' : '—') + '</td>' +
      '<td class="num">' + (d.repOrders || '—') + '</td><td class="num">' + (d.repOpen || '—') + '</td>' +
      '<td class="num">' + (d.acceptRate === null ? '—' : fmtPct(d.acceptRate)) + '</td></tr>';
  });
  return h + '</tbody></table>';
}
function tableTopMolds(rows) {
  var h = '<table class="tb"><thead><tr><th>模具编号</th><th>品名</th><th class="num">累计返修</th><th class="num">NG 次数</th><th class="num">在修</th><th>主修</th></tr></thead><tbody>';
  rows.forEach(function (r) {
    h += '<tr><td class="mono"><a href="javascript:void(0)" onclick="openMold(\'' + esc(r.moldNo) + '\')" style="color:#185FA5;text-decoration:none">' + nm(r.moldNo) + '</a></td>' +
      '<td>' + esc(r.partName || '—') + '</td><td class="num"><b>' + r.orders + '</b></td><td class="num">' + r.ng + '</td><td class="num">' + r.open + '</td>' +
      '<td class="small muted">' + esc((r.repairers || []).join('、') || '—') + '</td></tr>';
  });
  return h + '</tbody></table>';
}

/* ==================== 待办 ==================== */
function viewTodo() {
  var valid = viewContext('todo');
  $('#view').innerHTML = '<div class="empty">加载中…</div>';
  api('/api/todo').then(function (t) {
    if (!valid()) return;
    var isPlan = S.boot && (S.boot.myWriteRole === '计划' || (S.user.caps && S.user.caps.admin));
    var html = '<div class="kpis five">' +
      statCard('待接单', t.counts.claim, '单', '待模房名单派工', t.counts.claim ? 'warn' : '') +
      statCard('待我填报', t.counts.fill, '单', '我已接单、未完成') +
      statCard('待试模确认', t.counts.confirm, '单', '到车间后 2 天内试模') +
      statCard('待我验收', t.counts.accept, '单', '结案 30 天内未验收', t.counts.accept ? 'warn' : '') +
      statCard('我经手且超期', t.counts.mine, '单', '已过企划要求完成日', t.counts.mine ? 'bad' : 'ok') +
      (isPlan ? statCard('计划待填', t.counts.plan || 0, '单', '制工已开单、计划还有列没填', (t.counts.plan || 0) ? 'warn' : '') : '') +
      '</div>';
    html += '<div class="tabs" id="todoTabs">' +
      '<button class="on" data-k="claim">待接单<b>' + t.counts.claim + '</b></button>' +
      '<button data-k="fill">待我填报<b>' + t.counts.fill + '</b></button>' +
      '<button data-k="confirm">待试模确认<b>' + t.counts.confirm + '</b></button>' +
      '<button data-k="accept">待我验收<b>' + t.counts.accept + '</b></button>' +
      '<button data-k="mine">我经手超期<b>' + t.counts.mine + '</b></button>' +
      (isPlan ? '<button data-k="plan">计划待填<b>' + (t.counts.plan || 0) + '</b></button>' : '') + '</div>';
    html += '<div class="card" id="todoList" style="overflow:auto"></div>';
    $('#view').innerHTML = html;
    function paint(k) {
      var rows = t[k] || [];
      if (!rows.length) { $('#todoList').innerHTML = '<div class="empty">暂无待办，保持这个状态。</div>'; return; }
      /* 2026-11-24：与修模台账一致，把原来合并的「模具 / 品号 · 品名」拆成 3 栏 */
      var h = '<table class="tb"><thead><tr><th>单号</th><th>模具编号</th><th>品号</th><th>品名</th><th>异常分类</th><th>问题</th><th>状态</th><th class="num">已开单</th><th class="num">距要求日</th><th></th></tr></thead><tbody>';
      rows.forEach(function (r) {
        var left = r.reqDate ? daysBetween(todayStr(), r.reqDate) : null;
        h += '<tr style="cursor:pointer" onclick="openRepair(\'' + r.id + '\')"><td class="mono">' + nm(r.no) + '</td>' +
          '<td class="mono">' + nm(r.moldNo) + '</td>' +
          '<td class="mono part-hl">' + (r.partNo ? esc(r.partNo) : '<span class="muted small" style="font-weight:400">待补</span>') + '</td>' +
          '<td>' + (r.partName ? esc(r.partName) : '<span class="muted small">待补</span>') + '</td>' +
          '<td>' + esc(r.abnormalType || '待补') + '</td>' +
          '<td class="small" style="max-width:280px">' + esc((r.defect || '').slice(0, 60)) + '</td>' +
          '<td><span class="pill s-' + esc(r.status) + '">' + esc(r.status) + '</span>' +
          (k === 'plan' ? '<div class="small ov" style="margin-top:2px">待填：' + (function () {
            var miss = [];
            if (!r.reqDate) miss.push('企划要求日');
            /* 特急时间点已并入企划要求完成日，不再单独列为待填项 */
            return miss.join('、') || '—';
          })() + '</div>' : '') + '</td>' +
          '<td class="num">' + (r.sla.ageDays === null ? '—' : r.sla.ageDays + '天') + '</td>' +
          '<td class="num ' + (left !== null && left < 0 ? 'ov' : '') + '">' + (left === null ? '—' : (left < 0 ? '逾期' + (-left) + '天' : '剩' + left + '天')) + '</td>' +
          '<td style="text-align:right"><button class="btn sm" onclick="event.stopPropagation();openRepair(\'' + r.id + '\')">处理</button></td></tr>';
      });
      $('#todoList').innerHTML = h + '</tbody></table>';
    }
    paint('claim');
    $$('#todoTabs button').forEach(function (b) {
      b.onclick = function () {
        $$('#todoTabs button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on'); paint(b.dataset.k);
      };
    });
  }).catch(function (e) {
    if (valid()) retryContent($('#view'), e.message, viewTodo);
  });
}
function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}

/* ==================== 台账 ==================== */
var REPAIR_PAGE_SIZE = 25;
var repairPageRequest = 0;
var LF = ledgerFilters();

function ledgerFilters() {
  return { scope: 'all', status: '', type: '', dept: '', judge: '', pri: '', repairer: '', q: '', missing: '',
    month: todayStr().slice(0, 7), all: false, from: '', to: '', page: 0 };
}
function resetLists() {
  LF = ledgerFilters();
  MF = { scope: 'mine', page: 0 };
  S.ledgerSummary = null;
}
function syncMonth() {
  if (LF.all) { LF.from = ''; LF.to = ''; return; }
  var b = monthBounds(LF.month || todayStr().slice(0, 7));
  LF.from = b.from; LF.to = b.to;
}
function viewLedger() {
  syncMonth();
  var b = S.boot;
  var stOpts = ['<option value="">全部状态</option>'].concat(b.statuses.map(function (s) { return '<option>' + s + '</option>'; })).join('');
  var tpOpts = ['<option value="">全部异常</option>'].concat(b.abnormalTypes.map(function (s) { return '<option>' + s + '</option>'; })).join('');
  var dpOpts = ['<option value="">全部部门</option>'].concat((b.depts || []).map(function (s) { return '<option>' + s + '</option>'; })).join('');
  var html = '<div class="card" style="padding:12px 14px">' +
    '<div class="filters" style="margin:0">' +
    '<div class="seg" id="scopeSeg">' +
    '<button data-s="all" class="' + (LF.scope === 'all' ? 'on' : '') + '">全部</button>' +
    '<button data-s="open" class="' + (LF.scope === 'open' ? 'on' : '') + '">在修</button>' +
    '<button data-s="overdue" class="' + (LF.scope === 'overdue' ? 'on' : '') + '">超期</button></div>' +
    '<select id="fStatus">' + stOpts + '</select><select id="fType">' + tpOpts + '</select>' +
    '<select id="fDept">' + dpOpts + '</select>' +
    '<select id="fJudge"><option value="">全部判定</option>' +
    '<option value="bad">有未按时</option><option value="jump">跳票</option>' +
    '<option value="n_no">回复未按时</option><option value="t_no">企划未按时</option>' +
    '<option value="u_no">试模不及时</option><option value="v_no">确认不及时</option></select>' +
    '<select id="fPri"><option value="">全部优先级</option><option value="特急">仅特急</option><option value="普通">仅普通</option></select>' +
    '<select id="fMissing" title="按待补信息筛选"><option value="">全部单据</option>' +
    '<option value="no">仅缺单号</option><option value="part">仅缺品号/品名</option>' +
    '<option value="mold">仅缺模具编号</option><option value="any">任一待补</option></select>' +
    '<input type="text" id="fQ" placeholder="单号/模具/品号/品名/问题/人员" value="' + esc(LF.q) + '">' +
    '<select id="fMonth" title="按月份筛选"></select>' +
    '<button class="btn sm" id="fGo">筛选</button><button class="btn sm ghost" id="fReset">重置</button>' +
    (S.user.caps && S.user.caps.report ? '<button class="btn sm ghost" id="fNew">＋ 开单</button>' : '') +
    '<button class="btn sm gray" id="fCsv" onclick="exportLedgerCsv()">导出 CSV</button>' +
    '</div><div id="ledgerSummaryStatus" class="small muted" role="status"></div>' +
    '<div class="small muted" style="margin-top:8px">「待补」＝单号 / 模具编号 / 品号 / 品名 未填，按原始报表由制工补录；' +
    '报修部门、报修人原表没有这两列，不计入待补。</div></div>' +
    '<div class="card"><div class="card-h"><h3>修模单</h3><div class="note" id="ledgerCount">—</div></div>' +
    '<div style="overflow:auto"><div id="ledgerTable"><div class="empty">加载中…</div></div></div>' +
    '<div style="display:flex;align-items:center;gap:8px;margin-top:12px" id="pager"></div></div>';
  $('#view').innerHTML = html;
  $('#fStatus').value = LF.status; $('#fType').value = LF.type; $('#fDept').value = LF.dept || ''; $('#fJudge').value = LF.judge || '';
  if ($('#fPri')) $('#fPri').value = LF.pri || '';
  if ($('#fMissing')) $('#fMissing').value = LF.missing || '';
  paintLedgerSummary();
  $$('#scopeSeg button').forEach(function (x) {
    x.onclick = function () { $$('#scopeSeg button').forEach(function (y) { y.classList.remove('on'); }); x.classList.add('on'); LF.scope = x.dataset.s; LF.page = 0; loadLedger(); };
  });
  /* 月份切换不再整页重渲染（重渲染会把其它下拉刚选的值冲掉），只改条件后重新取数 */
  $('#fMonth').onchange = function () {
    var v = this.value;
    if (!v) { LF.all = true; } else { LF.all = false; LF.month = v; }
    syncMonth(); LF.page = 0; loadLedger();
  };
  /* 下拉选完即时筛选：以前必须再点「筛选」按钮，选了常误以为「没反应」。
     状态 / 异常 / 部门 / 判定 / 优先级 统一绑定；「筛选」按钮保留，可一次提交全部条件 */
  [['fStatus', 'status'], ['fType', 'type'], ['fDept', 'dept'], ['fJudge', 'judge'], ['fPri', 'pri'], ['fMissing', 'missing']].forEach(function (p) {
    var el = $('#' + p[0]);
    if (el) el.onchange = function () { LF[p[1]] = this.value; LF.page = 0; loadLedger(); };
  });
  /* 搜索框边打边筛（350ms 防抖）；回车 / 「筛选」按钮仍可用 */
  var fqTimer = null;
  $('#fQ').oninput = function () {
    var v = this.value.trim();
    clearTimeout(fqTimer);
    var input = this;
    fqTimer = setTimeout(function () {
      if (input.isConnected && v !== LF.q) { LF.q = v; LF.page = 0; loadLedger(); }
    }, 350);
  };
  $('#fGo').onclick = function () {
    clearTimeout(fqTimer);
    LF.status = $('#fStatus').value; LF.type = $('#fType').value; LF.dept = $('#fDept').value; LF.judge = $('#fJudge').value;
    LF.pri = $('#fPri') ? $('#fPri').value : ''; LF.q = $('#fQ').value.trim();
    LF.missing = $('#fMissing') ? $('#fMissing').value : '';
    LF.page = 0; loadLedger();
  };
  $('#fQ').onkeydown = function (e) { if (e.key === 'Enter') { clearTimeout(fqTimer); $('#fGo').click(); } };
  $('#fReset').onclick = function () { clearTimeout(fqTimer); LF = ledgerFilters(); viewLedger(); };
  /* 开单按钮只对有开单权的人渲染，这里不能无脑绑事件（否则计划/模房/查阅打开台账会整页报错白屏） */
  if ($('#fNew')) $('#fNew').onclick = function () { newRepair(); };
  loadLedger();
}
/* 台账当前筛选条件：列表分页与 CSV 导出共用，保证「导出＝屏幕上筛出来的那些单」 */
function paintLedgerSummary() {
  var el = $('#fMonth');
  var data = S.ledgerSummary && S.ledgerSummary.data;
  var months = data ? data.buckets.filter(function (m) { return /^\d{4}-\d{2}$/.test(m.key); }) : [];
  if (!months.some(function (m) { return m.key === LF.month; })) months.unshift({ key: LF.month });
  el.replaceChildren(new Option('全部月份', ''));
  months.forEach(function (m) {
    var label = m.key.slice(0, 4) + '年' + (+m.key.slice(5, 7)) + '月';
    el.add(new Option(label + (m.orders === undefined ? '' : '（' + m.orders + ' 单）'), m.key));
  });
  el.value = LF.all ? '' : LF.month;
  $('#fMissing option[value="mold"]').textContent = data
    ? '仅缺模具编号（' + data.missingMoldCount + ' 待手动写入）' : '仅缺模具编号';
  if (data) $('#ledgerSummaryStatus').replaceChildren();
}
function loadLedgerSummary() {
  var el = $('#ledgerSummaryStatus');
  if (!el) return;
  if (S.ledgerSummary && S.ledgerSummary.data) {
    paintLedgerSummary();
    return;
  }
  var record = S.ledgerSummary || {};
  if (record.target === el && record.promise) return;
  record.target = el;
  S.ledgerSummary = record;
  record.promise = record.promise || api('/api/summary?gran=month&limit=60&view=ledger');
  el.textContent = '正在加载月份和待补数量…';
  var valid = viewContext('ledger');
  record.promise.then(function (data) {
    if (S.ledgerSummary !== record) return;
    if (data.site !== S.site) throw new Error('当前平台已变更，请重新加载');
    record.data = data;
    if (valid() && el.isConnected) paintLedgerSummary();
  }).catch(function (error) {
    if (S.ledgerSummary !== record || record.target !== el) return;
    S.ledgerSummary = null;
    if (valid() && el.isConnected) retryContent(el, '月份和待补数量暂不可用', loadLedgerSummary);
  });
}
function ledgerQs() {
  var parts = [];
  parts.push('scope=' + LF.scope);
  if (LF.status) parts.push('status=' + encodeURIComponent(LF.status));
  if (LF.type) parts.push('type=' + encodeURIComponent(LF.type));
  if (LF.dept) parts.push('dept=' + encodeURIComponent(LF.dept));
  if (LF.judge) parts.push('judge=' + LF.judge);
  if (LF.pri) parts.push('pri=' + encodeURIComponent(LF.pri));
  if (LF.missing) parts.push('missing=' + LF.missing);
  if (LF.repairer) parts.push('repairer=' + encodeURIComponent(LF.repairer));
  if (LF.q) parts.push('q=' + encodeURIComponent(LF.q));
  if (LF.from) parts.push('from=' + LF.from);
  if (LF.to) parts.push('to=' + LF.to);
  return '?' + parts.join('&');
}
function exportLedgerCsv() {
  downloadFile('/api/export.csv?kind=ledger&' + ledgerQs().slice(1), '修模台账-' + monthLabel() + '-' + todayStr() + '.csv');
}
function loadRepairPage(view, state, filters, target, elements, render, corrected) {
  var table = $(elements.table), count = $(elements.count), pager = $(elements.pager);
  if (!table || !count || !pager || S.view !== view) return;
  var inView = viewContext(view), request = ++repairPageRequest;
  var valid = function () { return inView() && table.isConnected && request === repairPageRequest; };
  var query = new URLSearchParams(filters);
  query.set('limit', REPAIR_PAGE_SIZE);
  query.set('offset', target * REPAIR_PAGE_SIZE);
  count.textContent = '加载中…';
  table.innerHTML = '<div class="empty">加载中…</div>';
  pager.replaceChildren();
  api('/api/repairs?' + query.toString()).then(function (result) {
    if (!valid()) return;
    var last = Math.max(0, Math.ceil(result.total / REPAIR_PAGE_SIZE) - 1);
    if (target > last && result.total && !corrected) {
      loadRepairPage(view, state, filters, last, elements, render, true);
      return;
    }
    if (target > last && result.total) {
      count.textContent = '记录已变化';
      retryContent(table, '记录已变化，请重新加载', function () {
        loadRepairPage(view, state, filters, last, elements, render);
      });
      return;
    }
    state.page = result.total === 0 ? 0 : target;
    render(result);
    pager.innerHTML = '<button type="button" class="btn sm ghost" ' + (state.page <= 0 ? 'disabled' : '') + '>上一页</button>' +
      '<span class="small muted">第 ' + (state.page + 1) + ' / ' + (last + 1) + ' 页</span>' +
      '<button type="button" class="btn sm ghost" ' + (state.page >= last ? 'disabled' : '') + '>下一页</button>';
    var buttons = $$('button', pager);
    buttons[0].onclick = function () {
      loadRepairPage(view, state, filters, Math.min(last, state.page - 1), elements, render);
    };
    buttons[1].onclick = function () { loadRepairPage(view, state, filters, state.page + 1, elements, render); };
  }).catch(function (e) {
    if (!valid() || e.pwdChange) return;
    count.textContent = '暂不可用';
    retryContent(table, e.message, function () { loadRepairPage(view, state, filters, target, elements, render); });
  });
}
function loadLedger() {
  if (S.view !== 'ledger') return;
  loadRepairPage('ledger', LF, ledgerQs(), LF.page, {
    table: '#ledgerTable', count: '#ledgerCount', pager: '#pager'
  }, function (j) {
    $('#ledgerCount').innerHTML = '<b style="color:#185FA5">' + monthLabel() + '</b> · 共 ' + j.total +
      ' 单，第 ' + (LF.page + 1) + ' / ' + Math.max(1, Math.ceil(j.total / REPAIR_PAGE_SIZE)) + ' 页';
    var h = '<table class="tb"><thead><tr><th>单号</th><th>模具编号</th><th>品号</th><th>品名</th><th>报修部门</th><th>异常分类</th><th>优先级</th><th>开单</th><th>维修人</th><th>状态</th><th>原表判定</th><th>要求完成</th><th class="num">逾期</th></tr></thead><tbody>';
    if (!j.repairs.length) h += '<tr><td colspan="13"><div class="empty">没有符合条件的单</div></td></tr>';
    j.repairs.forEach(function (r) {
      var ov = r.sla.overdueClose ? '<span class="ov">' + (r.sla.ageDays || 0) + '天</span>' : (r.sla.overdueReply ? '<span class="ov">待回复</span>' : '<span class="muted">—</span>');
      h += '<tr style="cursor:pointer" onclick="openRepair(\'' + r.id + '\')">' +
        '<td class="mono">' + nm(r.no) + '</td><td class="mono">' + nm(r.moldNo) + '</td>' +
        '<td class="mono part-hl">' + (r.partNo ? esc(r.partNo) : '<span class="muted small" style="font-weight:400">待补</span>') + '</td>' +
        '<td>' + (r.partName ? esc(r.partName) : '<span class="muted small">待补</span>') + '</td><td class="small">' + esc(r.dept || '待补') + '</td>' +
        '<td class="small">' + esc(r.abnormalType || '待补') + '</td>' +
        '<td><span class="pill p-' + esc(r.priority) + '">' + esc(r.priority || '普通') + '</span></td>' +
        '<td class="small">' + esc(r.openDate || '') + '</td><td>' + esc(r.repairer || '未派单') + '</td>' +
        '<td><span class="pill s-' + esc(r.status) + '">' + esc(r.status) + '</span>' +
        (r.urgeCount ? '<span class="pill" style="background:#FCEBEB;color:#A32D2D;margin-left:4px" title="被催办">催' + r.urgeCount + '</span>' : '') + '</td>' +
        '<td>' + judgeBadges(r.judge) + '</td>' +
        '<td class="small">' + esc(r.reqDate || '—') + '</td><td class="num small">' + ov + '</td></tr>';
    });
    $('#ledgerTable').innerHTML = h + '</tbody></table>';
  });
  loadLedgerSummary();
}

/* ==================== 按模具 ==================== */
function viewMolds() {
  $('#view').innerHTML = '<div class="card" style="padding:12px 14px"><div class="filters" style="margin:0">' +
    '<input type="text" id="mQ" placeholder="模具编号 / 品号 / 品名" style="width:260px">' +
    '<label class="small" style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="mOpen" style="width:auto">只看有在修的</label>' +
    '<button class="btn sm" id="mGo">查询</button></div></div>' +
    '<div class="card"><div class="card-h"><h3>模具返修档案</h3><div class="note" id="mCount">—</div></div><div style="overflow:auto"><div id="mTable"><div class="empty">加载中…</div></div></div></div>';
  function load() {
    var qs = '?q=' + encodeURIComponent($('#mQ').value.trim()) + ($('#mOpen').checked ? '&open=1' : '');
    api('/api/repair-molds' + qs).then(function (j) {
      $('#mCount').textContent = '共 ' + j.total + ' 条归集记录' + (S.user && S.user.caps && S.user.caps.report ? '（编号未补齐的按品名归集）' : '');
      var h = '<table class="tb"><thead><tr><th>模具编号</th><th>品号</th><th>品名</th><th class="num">累计返修</th><th class="num">NG</th><th class="num">在修</th><th>最近开单</th><th>最近状态</th><th>维修人</th><th></th></tr></thead><tbody>';
      if (!j.molds.length) h += '<tr><td colspan="10"><div class="empty">没有匹配的模具</div></td></tr>';
      j.molds.forEach(function (g) {
        h += '<tr><td class="mono"><b>' + nm(g.moldNo) + '</b></td><td class="mono part-hl">' + (g.partNo ? esc(g.partNo) : '<span class="muted small" style="font-weight:400">—</span>') + '</td>' +
          '<td>' + esc(g.partName || '—') + '</td><td class="num"><b>' + g.orders + '</b></td><td class="num">' + g.ng + '</td>' +
          '<td class="num">' + (g.open ? '<span class="ov">' + g.open + '</span>' : '0') + '</td>' +
          '<td class="small">' + esc(g.lastOpen || '—') + '</td>' +
          '<td><span class="pill s-' + esc(g.lastStatus) + '">' + esc(g.lastStatus) + '</span></td>' +
          '<td class="small muted">' + esc((g.repairers || []).join('、') || '—') + '</td>' +
          '<td style="text-align:right"><button class="btn sm ghost" onclick="openMold(\'' + esc(g.moldNo) + '\')">看单据</button></td></tr>';
      });
      $('#mTable').innerHTML = h + '</tbody></table>';
    }).catch(function (e) { $('#mTable').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  }
  $('#mGo').onclick = load; $('#mQ').onkeydown = function (e) { if (e.key === 'Enter') load(); };
  $('#mOpen').onchange = load;
  load();
}
function openMold(moldNo) {
  /* 未补录编号的归集组形如「（未编号）·装饰环」：改用品名去搜，否则搜不到任何单据 */
  var q = moldNo;
  if (String(moldNo).indexOf('（未编号）') === 0) {
    q = String(moldNo).split('·')[1] || '';
  }
  LF.scope = 'all'; LF.q = q; LF.page = 0;
  go('ledger');
  setTimeout(function () { $('#fQ').value = q; loadLedger(); }, 60);
}

/* ==================== 计划日期（原表周计划区的等效视图） ====================
   2026-11-24 按原始报表批注改版：去掉周的显示，以计划要求的日期显示，由计划写入。
   每行一张修模单，「企划要求完成日」「修模顺序」「模具状态」在行内直接填，
   保存走既有 PUT /api/repairs/:id（权限与台账编辑完全一致），全部留痕。不再显示 Wxx 周列。
   2026-11-24 罗萍反馈：「特急时间点」与企划要求完成日重复 → 合并，页面只保留一个日期列；
   「时间点待定」取消；同一修模顺序内按企划要求完成日先后排。
   修模顺序＝原表红色 L 列：「特急」或 1/2/3 的数字序号，平台上拆成 priority + queueNo 合成一格。 */
var WK = { dept: '', repairer: '', open: true, q: '', sort: 'seq', data: null };
function viewWeek() {
  var canPlan = !!(S.user && (S.user.caps.admin || S.user.wr === '计划'));
  var html = '<div class="card" style="padding:12px 14px"><div class="filters" style="margin:0">' +
    '<select id="wkDept"><option value="">全部部门</option>' +
    (S.boot.depts || []).map(function (d) { return '<option' + (WK.dept === d ? ' selected' : '') + '>' + esc(d) + '</option>'; }).join('') +
    '</select>' +
    '<select id="wkRep"><option value="">全部维修人</option>' +
    (S.boot.repairers || []).map(function (d) { return '<option' + (WK.repairer === d ? ' selected' : '') + '>' + esc(d) + '</option>'; }).join('') +
    '</select>' +
    '<input type="text" id="wkQ" placeholder="单号/模具/品号/品名" value="' + esc(WK.q) + '" style="width:200px">' +
    '<label class="small" style="display:flex;align-items:center;gap:5px"><input type="checkbox" id="wkOpen"' + (WK.open ? ' checked' : '') + ' style="width:auto">仅看在修</label>' +
    '<div class="seg" id="wkSort">' +
    '<button data-s="seq" class="' + (WK.sort === 'seq' ? 'on' : '') + '">按修模顺序</button>' +
    '<button data-s="req" class="' + (WK.sort === 'req' ? 'on' : '') + '">按企划要求日</button>' +
    '<button data-s="open" class="' + (WK.sort === 'open' ? 'on' : '') + '">按开单日</button></div>' +
    '<button class="btn sm" id="wkGo">筛选</button>' +
    '</div></div>' +
    '<div class="card"><div class="card-h"><h3>计划日期一览</h3><div class="note" id="wkCount">—</div></div>' +
    '<div class="small muted" style="margin:-6px 0 8px">对应原表右侧周计划区：已按批注去掉周的显示，改为按「企划要求完成日」显示，每行一张修模单。' +
    '「修模顺序」照搬原表红色 L 列（特急 / 1 / 2 / 3）：特急最前，然后 1→2→3，同一顺序内按欠料日期排序。' +
    '「模具状态」照搬原表红色 R 列（模具报试 OK-NG，下标制工）：只有 OK / NG / 空白 三种；' +
    '右侧绿色判定列（是否按时等）平台按节点时间实时重算，与原表 U/V/W 列对应。' +
    (canPlan ? '「修模顺序」「企划要求完成日」两列可直接修改，保存后立即生效并留痕（特急时间点已并入企划要求完成日）；' : '这两列由计划填写，如需修改请联系计划或管理员；') +
    '模具状态由制工在试模/判定节点填写：需先有「实际试模」或「试模确认」日期才能判定 OK/NG，填后流程状态自动联动（OK→已结案、NG→待返修）。' +
    '企划要求日已过仍未结案的单整行标红提醒。</div>' +
    '<div id="wkBody"><div class="empty">加载中…</div></div></div>';
  $('#view').innerHTML = html;
  $('#wkGo').onclick = function () {
    WK.dept = $('#wkDept').value; WK.repairer = $('#wkRep').value;
    WK.open = $('#wkOpen').checked; WK.q = $('#wkQ').value.trim();
    loadWeekPlan();
  };
  $('#wkQ').onkeydown = function (e) { if (e.key === 'Enter') $('#wkGo').click(); };
  $$('#wkSort button').forEach(function (b) {
    b.onclick = function () {
      $$('#wkSort button').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on'); WK.sort = b.dataset.s; loadWeekPlan();
    };
  });
  loadWeekPlan();
}
function loadWeekPlan() {
  var qs = '?mode=date&sort=' + WK.sort + (WK.dept ? '&dept=' + encodeURIComponent(WK.dept) : '') +
    (WK.repairer ? '&repairer=' + encodeURIComponent(WK.repairer) : '') +
    (WK.open ? '&open=1' : '') + (WK.q ? '&q=' + encodeURIComponent(WK.q) : '');
  $('#wkBody').innerHTML = '<div class="empty">加载中…</div>';
  api('/api/week-plan' + qs).then(function (j) { WK.data = j; renderWeek(); })
    .catch(function (e) { $('#wkBody').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
}
/* 行内保存日期：权限由服务端 repairPerm 二次校验，前端只是少让不相干的人点 */
function savePlanDate(id, field, v, version) {
  var b = { version: version }; b[field] = v || '';
  api('/api/repairs/' + id, { method: 'PUT', body: b }).then(function () {
    toast('企划要求完成日已保存' + (v ? '：' + v : '（已清空）'));
    loadWeekPlan();
  }).catch(function (e) { toast(e.message + '；已保留输入，请确认后手动刷新', true); });
}
/* 行内保存修模顺序（原表 L 列一格）：「特急」→ priority=特急；数字 → priority=普通 + queueNo=数字；清空 → 都清 */
function savePlanSeq(id, v, version) {
  var b = { version: version, priority: v === '特急' ? '特急' : '普通', queueNo: /^\d+$/.test(v) ? v : '' };
  api('/api/repairs/' + id, { method: 'PUT', body: b }).then(function () {
    toast('修模顺序已保存' + (v ? '：' + v : '（已清空）'));
    loadWeekPlan();
  }).catch(function (e) { toast(e.message + '；已保留输入，请确认后手动刷新', true); });
}
/* 行内保存模具状态（原表红色 R 列「模具报试 OK-NG」，下标制工）：只有 OK / NG / 空白 三种。
   填 OK/NG 会联动流程状态（OK→已结案、NG→待返修），该行可能随即移出「仅看在修」筛选 */
function savePlanResult(id, v, version) {
  api('/api/repairs/' + id, { method: 'PUT', body: { result: v || '', version: version } }).then(function () {
    toast('模具状态已保存' + (v ? '：' + v + '，流程状态已联动' : '：空白'));
    loadWeekPlan();
  }).catch(function (e) { toast(e.message + '；已保留输入，请确认后手动刷新', true); });
}
function renderWeek() {
  var j = WK.data; if (!j || !$('#wkBody')) return;
  var rows = j.rows || [];
  var cnt = $('#wkCount'); if (cnt) cnt.textContent = '共 ' + j.total + ' 单';
  if (!rows.length) { $('#wkBody').innerHTML = '<div class="empty">没有符合条件的修模单，换个筛选或取消「仅看在修」再试</div>'; return; }
  var dcell = function (r, field, v, can) {
    if (!can) return '<td class="small mono">' + (v ? esc(v) : '<span class="muted">—</span>') + '</td>';
    return '<td><input type="date" value="' + v + '" onchange="savePlanDate(\'' + r.id + '\',\'' + field + '\',this.value,' + r.version + ')"></td>';
  };
  /* 修模顺序格：只读显示特急红标 / 数字；计划可下拉改（特急、1、2、3、清空） */
  var seqcell = function (r) {
    var v = r.seq || '';
    if (!r.canSeq) return '<td>' + (v === '特急'
      ? '<span class="pill" style="background:#A32D2D;color:#fff">特急</span>'
      : (v ? '<b class="mono">' + esc(v) + '</b>' : '<span class="muted">—</span>')) + '</td>';
    var opts = ['', '特急', '1', '2', '3'];
    return '<td><select onchange="savePlanSeq(\'' + r.id + '\',this.value,' + r.version + ')" style="width:82px">' +
      opts.map(function (o) {
        return '<option value="' + o + '"' + (v === o ? ' selected' : '') + '>' + (o || '未排') + '</option>';
      }).join('') + '</select></td>';
  };
  /* 模具状态格（原表红色 R 列，下标制工）：只读 OK 绿 / NG 红 / 空白灰；
     可写者（试模·品质、制工同节点、管理员）下拉三选，保存后流程状态随之联动。
     2026-11-24 加固：还没有「实际试模 / 试模确认」日期时禁止判定（下拉不出现），
     与服务端校验同口径——防止误填 OK 被联动成「已结案」 */
  var rescell = function (r) {
    var v = r.result || '';
    var noBasis = !(r.trialDate || r.confirmDate);
    if (!r.canResult || noBasis) {
      var tip = noBasis ? ' title="还没有「实际试模」或「试模确认」日期，暂不能判定 OK/NG"' : '';
      return '<td' + tip + '>' + (v === 'OK'
        ? '<span class="pill" style="background:#2E7D46;color:#fff">OK</span>'
        : (v === 'NG' ? '<span class="pill" style="background:#A32D2D;color:#fff">NG</span>'
          : '<span class="small muted">空白</span>')) + '</td>';
    }
    var opts = ['', 'OK', 'NG'];
    return '<td><select onchange="savePlanResult(\'' + r.id + '\',this.value,' + r.version + ')" style="width:76px">' +
      opts.map(function (o) {
        return '<option value="' + o + '"' + (v === o ? ' selected' : '') + '>' + (o || '空白') + '</option>';
      }).join('') + '</select></td>';
  };
  /* 2026-11-24：与修模台账一致，把「单号 / 模具」「品号 · 品名」两个合并列拆成 4 栏 */
  var h = '<div style="overflow:auto"><table class="tb"><thead><tr>' +
    '<th>单号</th><th>模具编号</th><th>品号</th><th>品名</th><th>部门</th><th>维修人</th>' +
    '<th>流程状态</th>' +
    '<th style="min-width:84px">模具状态<br><span class="small muted" style="font-weight:400">原表R列</span></th>' +
    '<th style="min-width:96px">修模顺序<br><span class="small muted" style="font-weight:400">原表L列</span></th>' +
    '<th style="min-width:150px">企划要求完成日</th><th>开单日</th><th></th></tr></thead><tbody>';
  rows.forEach(function (r) {
    h += '<tr' + (r.overdue ? ' style="background:#FBEEEE"' : '') + '>' +
      '<td class="mono">' + nm(r.no) + '</td>' +
      '<td class="mono">' + nm(r.moldNo) + '</td>' +
      '<td class="mono part-hl">' + (r.partNo ? esc(r.partNo) : '<span class="muted small" style="font-weight:400">待补</span>') + '</td>' +
      '<td>' + (r.partName ? esc(r.partName) : '<span class="muted small">待补</span>') + '</td>' +
      '<td class="small">' + esc(r.dept || '—') + '</td>' +
      '<td class="small">' + esc(r.repairer || '未派单') + '</td>' +
      '<td><span class="pill s-' + esc(r.status) + '">' + esc(r.status) + '</span></td>' +
      rescell(r) +
      seqcell(r) +
      dcell(r, 'reqDate', r.reqDate, r.canReq) +
      '<td class="small mono">' + (r.openDate ? esc(r.openDate.slice(5)) : '—') + '</td>' +
      '<td style="text-align:right"><button class="btn sm ghost" onclick="openRepair(\'' + r.id + '\')">查看</button></td></tr>';
  });
  h += '</tbody></table></div>' +
    (j.total > rows.length ? '<div class="small muted" style="padding:8px 12px">只显示前 ' + rows.length + ' 单（共 ' + j.total + '），请用筛选缩小范围</div>' : '');
  $('#wkBody').innerHTML = h;
}

/* ==================== 考核汇总（按维修人：逐月 + 年度） ====================
   口径说明：工作台「按维修人」是全量历史累计；本页按开单日期（或试模确认日期）归集到年/月，
   指标与工作台完全同一套 repairMetrics，用于每月考核与年度汇总。 */
var AS = { year: todayStr().slice(0, 4), basis: 'open', view: 'month', month: todayStr().slice(0, 7), data: null };
function viewAssess() {
  /* 日产出绩效是名单制（罗日斌/李浩钊）：非名单用户即使残留 output 视图也回落到逐月考核 */
  if (AS.view === 'output' && !(S.user && DP_ALLOWED.indexOf(S.user.name) > -1)) AS.view = 'month';
  var html = '<div class="card" style="padding:12px 14px"><div class="filters" style="margin:0">' +
    '<div class="seg" id="asView">' +
    '<button data-v="month" class="' + (AS.view === 'month' ? 'on' : '') + '">逐月考核</button>' +
    '<button data-v="year" class="' + (AS.view === 'year' ? 'on' : '') + '">年度累计</button>' +
    ((S.user && DP_ALLOWED.indexOf(S.user.name) > -1)
      ? '<button data-v="output" class="' + (AS.view === 'output' ? 'on' : '') + '">日产出绩效</button>' : '') + '</div>' +
    '<select id="asYear" title="统计年份"></select>' +
    '<select id="asMonth" title="考核月份"></select>' +
    '<select id="asBasis" title="归集口径"><option value="open">按开单日期</option>' +
    '<option value="confirm">按试模确认日期</option></select>' +
    '<button class="btn sm ghost" id="asXlsx">导出 Excel（4 表）</button>' +
    '<button class="btn sm gray" id="asCsv">导出当前表 CSV</button>' +
    '</div></div>' +
    '<div class="card"><div class="card-h"><h3 id="asTitle">—</h3><div class="note" id="asCount">—</div></div>' +
    '<div class="small muted" style="margin:-6px 0 8px" id="asNote"></div>' +
    '<div style="overflow:auto"><div id="asBody"><div class="empty">加载中…</div></div></div></div>' +
    '<div class="card"><div class="card-h"><h3 id="asExtraTitle">—</h3></div>' +
    '<div style="overflow:auto"><div id="asExtra"></div></div></div>';
  $('#view').innerHTML = html;
  $('#asBasis').value = AS.basis;
  $$('#asView button').forEach(function (b) {
    b.onclick = function () {
      $$('#asView button').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on'); AS.view = b.dataset.v; renderAssess();
    };
  });
  $('#asYear').onchange = function () { AS.year = this.value; AS.month = AS.year + '-' + AS.month.slice(5); loadAssess(); };
  $('#asMonth').onchange = function () { AS.month = this.value; renderAssess(); };
  $('#asBasis').onchange = function () { AS.basis = this.value; loadAssess(); };
  $('#asXlsx').onclick = assessXlsx;
  $('#asCsv').onclick = assessCsv;
  loadAssess();
}
function loadAssess() {
  $('#asBody').innerHTML = '<div class="empty">加载中…</div>';
  api('/api/assess?year=' + AS.year + '&basis=' + AS.basis).then(function (j) {
    AS.data = j;
    var ys = j.years.length ? j.years : [j.year];
    $('#asYear').innerHTML = ys.map(function (y) {
      return '<option value="' + y + '"' + (y === j.year ? ' selected' : '') + '>' + y + ' 年</option>';
    }).join('');
    $('#asMonth').innerHTML = j.months.map(function (m) {
      return '<option value="' + m.ym + '"' + (m.ym === AS.month ? ' selected' : '') + '>' + m.label + '（' + m.orders + ' 单）</option>';
    }).join('');
    if (!j.months.some(function (m) { return m.ym === AS.month; })) AS.month = j.months[0].ym;
    $('#asMonth').value = AS.month;
    renderAssess();
  }).catch(function (e) { $('#asBody').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
}
function assessXlsx() {
  toast('正在生成考核汇总 Excel（4 个工作表）…');
  downloadFile('/api/assess.xlsx?year=' + AS.year + '&basis=' + AS.basis + '&month=' + AS.month,
    '维修人考核汇总-' + AS.month + '.xlsx');
}
function assessCsv() {
  downloadFile('/api/assess.csv?year=' + AS.year + '&basis=' + AS.basis + '&month=' + AS.month + '&view=' + AS.view,
    '维修人考核-' + (AS.view === 'year' ? AS.year + '年度' : AS.month) + '.csv');
}
function asPct(v) { return fmtPct(v); }
function asLine(o, bold) {
  return '<tr' + (bold ? ' style="font-weight:700;background:#F7F6F2"' : '') + '>' +
    '<td>' + esc(o.name || '合计') + '</td><td class="small">' + esc(o.dept || '—') + '</td>' +
    '<td class="num">' + o.orders + '</td><td class="num">' + o.open + '</td>' +
    '<td class="num">' + (o.overdueReply ? '<span class="ov">' + o.overdueReply + '</span>' : '0') + '</td>' +
    '<td class="num">' + (o.overdueClose ? '<span class="ov">' + o.overdueClose + '</span>' : '0') + '</td>' +
    '<td class="num">' + asPct(o.reply.rate) + '</td>' +
    '<td class="num">' + (o.reply.medianDays === null ? '—' : o.reply.medianDays + ' 天') + '</td>' +
    '<td class="num">' + asPct(o.promise.rate) + '</td>' +
    '<td class="num">' + asPct(o.firstPass.rate) + '</td>' +
    '<td class="num">' + asPct(o.plan.rate) + '</td>' +
    '<td class="num">' + asPct(o.okRate) + '</td>' +
    '<td class="num" style="color:#0F6E56"><b>' + (o.okSets || 0) + '</b></td></tr>';
}
function renderAssess() {
  var isOut = AS.view === 'output';
  /* 日产出绩效视图：归集口径与考核 Excel 导出无关（OK 套数按判定月独立统计），隐藏这两个控件 */
  ['#asBasis', '#asXlsx', '#asCsv'].forEach(function (id) { var e = $(id); if (e) e.style.display = isOut ? 'none' : ''; });
  if (isOut) { if ($('#asMonth')) $('#asMonth').disabled = false; return renderAssessOutput(); }
  var j = AS.data; if (!j || !$('#asBody')) return;
  var M = j.monthly[AS.month] || j.months[0];
  var isYear = AS.view === 'year';
  var rows = isYear ? j.yearly.rows : M.rows;
  var tot = isYear ? j.yearly.total : M.total;
  if ($('#asMonth')) $('#asMonth').disabled = isYear;
  $('#asTitle').textContent = (S.site ? S.site + ' · ' : '') +
    (isYear ? (j.year + ' 年 · 按维修人年度累计（1~12 月）')
      : (j.year + ' 年 ' + M.label + ' · 按维修人月度考核'));
  $('#asCount').textContent = (isYear ? j.yearly.orders : M.orders) + ' 单 · ' + rows.length +
    ' 名维修人 · 月产出 ' + (isYear ? (j.yearly.okSets || 0) : (M.okSets || 0)) + ' 套(判定OK)';
  $('#asNote').innerHTML = '工作台「按维修人」表是<b>全量历史累计</b>（不分年月）；本页按<b>' +
    (j.basis === 'confirm' ? '试模确认日期' : '开单日期') + '</b>归集，可逐月考核、也可切到年度累计。' +
    esc(j.note) + '。一次通过率仍按每副模全历史首修单判定，与现有报表一致。' +
    '<br><b>月产出套数(OK)</b>＝单月判定为 OK 的套数（每单=1 套，按判定/确认日期所在月统计，与上方归集口径无关），' +
    '即《修模组出勤与日产出计算器》里的「注塑OK / 压铸OK」，可直接配合当月考勤工时考核钳工日产出。';

  var h = '<table class="tb"><thead><tr><th>维修人</th><th>所属部门</th><th class="num">单量</th>' +
    '<th class="num">在修</th><th class="num">超期未回复</th><th class="num">超期未结案</th>' +
    '<th class="num">回复及时率</th><th class="num">回复中位</th><th class="num">承诺达成率</th>' +
    '<th class="num">一次通过率</th><th class="num">计划达成率</th><th class="num">判定OK率</th>' +
    '<th class="num" title="单月判定为 OK 的套数（每单=1 套），配合当月考勤工时考核钳工日产出">月产出套数(OK)</th></tr></thead><tbody>';
  if (!rows.length) h += '<tr><td colspan="13"><div class="empty">该期间没有单据</div></td></tr>';
  rows.forEach(function (o) { h += asLine(o, false); });
  h += asLine(Object.assign({ name: '合计', dept: '' }, tot), true) + '</tbody></table>';
  $('#asBody').innerHTML = h;

  /* 附加表：月度视图给「该年各月汇总」，年度视图给「逐月×维修人单量矩阵」 */
  if (isYear) {
    $('#asExtraTitle').textContent = j.year + ' 年 · 各维修人逐月单量矩阵（年度汇总用）';
    var x = '<table class="tb"><thead><tr><th>维修人</th>' +
      j.months.map(function (m) { return '<th class="num">' + m.label + '</th>'; }).join('') +
      '<th class="num">全年</th></tr></thead><tbody>';
    rows.forEach(function (o) {
      var sum = 0;
      x += '<tr><td>' + esc(o.name) + '</td>' + j.months.map(function (m) {
        var c = m.counts[o.name] || 0; sum += c;
        return '<td class="num">' + (c || '<span class="muted">—</span>') + '</td>';
      }).join('') + '<td class="num"><b>' + sum + '</b></td></tr>';
    });
    x += '<tr style="font-weight:700;background:#F7F6F2"><td>合计</td>' +
      j.months.map(function (m) { return '<td class="num">' + m.orders + '</td>'; }).join('') +
      '<td class="num">' + j.yearly.orders + '</td></tr></tbody></table>';
    $('#asExtra').innerHTML = x;
  } else {
    $('#asExtraTitle').textContent = j.year + ' 年 · 各月汇总（年度汇总用）';
    var y = '<table class="tb"><thead><tr><th>月份</th><th class="num">单量</th><th class="num">已判定</th>' +
      '<th class="num">在修</th><th class="num">超期未回复</th><th class="num">超期未结案</th>' +
      '<th class="num">承诺达成率</th><th class="num">回复及时率</th><th class="num">一次通过率</th>' +
      '<th class="num">判定OK率</th><th class="num">月产出套数(OK)</th></tr></thead><tbody>';
    j.months.forEach(function (m) {
      var t = m.total;
      y += '<tr' + (m.ym === AS.month ? ' style="background:#EEF4FB"' : '') + '><td>' + m.label + '</td>' +
        '<td class="num">' + m.orders + '</td><td class="num">' + t.judged + '</td><td class="num">' + t.open + '</td>' +
        '<td class="num">' + t.overdueReply + '</td><td class="num">' + t.overdueClose + '</td>' +
        '<td class="num">' + asPct(t.promise.rate) + '</td><td class="num">' + asPct(t.reply.rate) + '</td>' +
        '<td class="num">' + asPct(t.firstPass.rate) + '</td><td class="num">' + asPct(t.okRate) + '</td>' +
        '<td class="num" style="color:#0F6E56"><b>' + (m.okSets || 0) + '</b></td></tr>';
    });
    y += '<tr style="font-weight:700;background:#F7F6F2"><td>全年</td>' +
      '<td class="num">' + j.yearly.orders + '</td><td class="num">' + j.yearly.total.judged + '</td>' +
      '<td class="num">' + j.yearly.total.open + '</td><td class="num">' + j.yearly.total.overdueReply + '</td>' +
      '<td class="num">' + j.yearly.total.overdueClose + '</td><td class="num">' + asPct(j.yearly.total.promise.rate) + '</td>' +
      '<td class="num">' + asPct(j.yearly.total.reply.rate) + '</td><td class="num">' + asPct(j.yearly.total.firstPass.rate) + '</td>' +
      '<td class="num">' + asPct(j.yearly.total.okRate) + '</td>' +
      '<td class="num" style="color:#0F6E56">' + (j.yearly.okSets || 0) + '</td></tr></tbody></table>';
    $('#asExtra').innerHTML = y;
  }
}

/* ==================== 日产出绩效（修模组：月底考勤导入 + 注塑/压铸OK套数） ====================
   与《修模组出勤与日产出计算器》同口径：
   折算合计＝注塑OK÷1 ＋ 压铸OK×折算（默认÷1.5，可切×1.5）；实际出勤H＝考勤工时−国假天×每工日−有薪假H−工伤H；
   工伤防重复扣：考勤工时理论值＝(应出勤+国假)×每工日−事假，若已比理论值少约工伤H则不再扣；出勤天＝实际出勤H÷每工日；
   日产出＝折算合计÷出勤天；达标（≥目标）奖＝(日产出−目标)×1000×奖系数，未达标罚＝(目标−日产出)×1000×罚系数。
   OK 套数由平台按判定月自动统计（跨注塑/压铸），考勤工时月底从考勤系统《出勤统计表》Excel 导入。 */
var DP = { hpd: 8, dieConv: 'div', target: 1, coefUp: 1, coefDown: 0.5, excl: '罗日斌,李浩钊,张军辉', data: null };
/* 名单制（2026-11-25 用户口径）：日产出绩效只有罗日斌、李浩钊可查看/导入，其他人暂不开放（与后端 DP_USERS 同源） */
var DP_ALLOWED = ['罗日斌', '李浩钊'];
try { var dpSaved = JSON.parse(localStorage.getItem('rp_dp') || 'null'); if (dpSaved) DP = Object.assign(DP, dpSaved); } catch (e) {}
function dpSaveOpts() { var d = Object.assign({}, DP); delete d.data; try { localStorage.setItem('rp_dp', JSON.stringify(d)); } catch (e) {} }
function dpTxt(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function dpNum(v) { if (typeof v === 'number') return v; var n = parseFloat(String(v).replace(/[^\d.\-]/g, '')); return isNaN(n) ? 0 : n; }
function dpFindSheet(wb, re) { var k = Object.keys(wb.Sheets).filter(function (n) { return re.test(n); }); return k.length ? k[0] : null; }
function dpRowsOf(wb, name) { var sh = wb.Sheets[name]; return sh ? XLSX.utils.sheet_to_json(sh, { header: 1, defval: '' }) : null; }
function dpParseLeave(wb) {
  var out = {}, shName = dpFindSheet(wb, /请假/);
  if (!shName) return out;
  var rows = dpRowsOf(wb, shName); if (!rows) return out;
  var h = rows[0] || [], ci = -1, hi = -1, ii = -1;
  for (var c = 0; c < h.length; c++) {
    var t = dpTxt(h[c]).replace(/\s/g, '');
    if (t === '请假类型') ci = c;
    if (t === '员工编号') hi = c;
    if (t === '请假工时') ii = c;
  }
  if (ci < 0 || hi < 0) return out;
  if (ii < 0) ii = ci + 6;
  for (var r = 1; r < rows.length; r++) {
    var line = rows[r] || [], t2 = dpTxt(line[ci]);
    if (t2 !== '年假' && t2 !== '丧假') continue;
    var id = dpTxt(line[hi]);
    out[id] = (out[id] || 0) + dpNum(line[ii]);
  }
  return out;
}
/* 解析考勤《出勤统计表》：两级表头识别 + 列名校验，与原版计算器一致；只取「模具维修」单位 */
function dpParseAttendance(wb) {
  var sheetName = dpFindSheet(wb, /出勤统计/);
  var rows = dpRowsOf(wb, sheetName);
  if (!rows) throw new Error('这个文件里没有找到「出勤统计表」工作表');
  var hIdx = -1;
  for (var i = 0; i < Math.min(8, rows.length); i++) {
    var line = rows[i] || [];
    if (line.some(function (v) { return dpTxt(v) === '工号'; }) && line.some(function (v) { return dpTxt(v) === '姓名'; })) { hIdx = i; break; }
  }
  if (hIdx < 0) throw new Error('表头识别失败：没找到「工号 / 姓名」表头行');
  var h3 = rows[hIdx] || [], h4 = rows[hIdx + 1] || [], last3 = '', cols = {};
  var maxC = Math.max(h3.length, h4.length);
  for (var c = 0; c < maxC; c++) {
    var v3 = dpTxt(h3[c]); if (v3) last3 = v3.replace(/\s/g, '');
    var v4 = dpTxt(h4[c]).replace(/\s/g, '');
    var key = v4 || last3;
    if (key && cols[key] === undefined) cols[key] = c;
  }
  function col(n) { return cols[String(n).replace(/\s/g, '')]; }
  var need = ['工号', '单位', '姓名', '岗位', '应出勤天数', '国假天数', '考勤工时', '缺勤工时'];
  var miss = need.filter(function (k) { return col(k) === undefined; });
  if (miss.length) throw new Error('考勤表缺少列：' + miss.join('、'));
  var leaveMap = dpParseLeave(wb), list = [];
  for (var r = hIdx + 2; r < rows.length; r++) {
    var ln = rows[r] || [];
    var unit = dpTxt(ln[col('单位')]), name = dpTxt(ln[col('姓名')]);
    if (!name || unit.indexOf('模具维修') < 0) continue;
    var youxin = col('有薪假') !== undefined ? dpNum(ln[col('有薪假')]) : 0;
    if (!youxin) youxin = leaveMap[dpTxt(ln[col('工号')])] || 0;
    list.push({
      name: name, empNo: dpTxt(ln[col('工号')]), dept: unit, post: dpTxt(ln[col('岗位')]),
      ying: dpNum(ln[col('应出勤天数')]), guo: dpNum(ln[col('国假天数')]),
      kao: dpNum(ln[col('考勤工时')]), que: dpNum(ln[col('缺勤工时')]),
      youxin: youxin, shijia: col('事假') !== undefined ? dpNum(ln[col('事假')]) : 0,
      injury: col('工伤') !== undefined ? dpNum(ln[col('工伤')]) : 0
    });
  }
  if (!list.length) throw new Error('考勤表里没有「模具维修」单位的人员');
  return { rows: list, sheet: sheetName };
}
function dpReal(att, hpd) {
  att = att || {};
  var ying = att.ying || 0, guo = att.guo || 0, kao = att.kao || 0,
    youxin = att.youxin || 0, shijia = att.shijia || 0, injury = att.injury || 0;
  var inj = injury, flag = '';
  if (injury > 0) {
    var expected = (ying + guo) * hpd - shijia;
    var d = expected - kao;
    if (Math.abs(d - injury) <= 0.5) { inj = 0; flag = '考勤工时已扣过工伤，不再重复扣'; }
    else if (Math.abs(d) > 0.5) flag = '工伤 ' + injury + 'H 与考勤工时差异对不上，请人工核对';
  }
  return { real: kao - guo * hpd - youxin - inj, flag: flag };
}
function dpCalc(j) {
  var excl = {};
  (DP.excl || '').split(/[,，、]/).forEach(function (s) { var t = s.trim(); if (t) excl[t] = 1; });
  var people = {};
  (j.rows || []).forEach(function (p) { people[p.name] = { att: p, ins: 0, die: 0 }; });
  Object.keys(j.okBy.ins || {}).forEach(function (k) { (people[k] || (people[k] = { att: null, ins: 0, die: 0 })).ins = j.okBy.ins[k]; });
  Object.keys(j.okBy.die || {}).forEach(function (k) { (people[k] || (people[k] = { att: null, ins: 0, die: 0 })).die = j.okBy.die[k]; });
  var dieMul = DP.dieConv === 'mul' ? 1.5 : 1 / 1.5;
  return Object.keys(people).map(function (n) {
    var p = people[n], att = p.att || {}, calc = dpReal(att, DP.hpd);
    var conv = p.ins + p.die * dieMul;
    var days = calc.real / DP.hpd;
    var daily = days > 0 ? conv / days : null;
    var bonus = daily !== null && daily >= DP.target ? (daily - DP.target) * 1000 * DP.coefUp : 0;
    var pen = daily !== null && daily < DP.target ? (DP.target - daily) * 1000 * DP.coefDown : 0;
    return { name: n, att: att, ins: p.ins, die: p.die, conv: conv, real: calc.real, days: days,
      daily: daily, bonus: bonus, pen: pen, net: bonus - pen, flag: calc.flag, excluded: !!excl[n] };
  }).sort(function (a, b) { return (b.daily === null ? -1 : b.daily) - (a.daily === null ? -1 : a.daily); });
}
function renderAssessOutput() {
  $('#asTitle').textContent = '修模组 · 日产出绩效（' + AS.month.replace('-', ' 年 ') + ' 月）';
  $('#asCount').textContent = '考勤工时月底导入 ＋ 注塑/压铸 OK 套数（平台按判定月自动统计，跨两平台）';
  $('#asExtra').innerHTML = ''; $('#asExtraTitle').textContent = '';
  $('#asBody').innerHTML = '<div class="empty">加载中…</div>';
  api('/api/attendance?ym=' + AS.month).then(function (j) {
    DP.data = j; dpRender(j);
  }).catch(function (e) {
    $('#asBody').innerHTML = '<div class="empty">' + esc(e.message) +
      '。日产出绩效按名单开放（目前仅罗日斌 / 李浩钊），其他账号暂不可查看。</div>';
  });
}
function dpRender(j) {
  var canEdit = !!j.canEdit;
  var rows = dpCalc(j);
  var active = rows.filter(function (r) { return !r.excluded; });
  var exclN = rows.length - active.length;
  var tot = active.reduce(function (s, r) {
    s.ins += r.ins; s.die += r.die; s.conv += r.conv; s.real += r.real; s.bonus += r.bonus; s.pen += r.pen; return s;
  }, { ins: 0, die: 0, conv: 0, real: 0, bonus: 0, pen: 0 });
  tot.days = tot.real / DP.hpd;
  tot.daily = tot.days > 0 ? tot.conv / tot.days : null;
  var dieMulTxt = DP.dieConv === 'mul' ? '压铸×1.5' : '压铸÷1.5';

  var h = '<div class="card" style="padding:12px 14px"><div class="filters" style="margin:0;flex-wrap:wrap;gap:8px">';
  if (canEdit) {
    h += '<label class="btn sm" style="cursor:pointer">上传考勤 Excel<input type="file" id="dpFile" accept=".xlsx,.xls" style="display:none"></label>' +
      '<button class="btn sm" id="dpSave">保存考勤修改</button>' +
      '<button class="btn sm ghost" id="dpClear">清空当月考勤</button>';
  } else {
    h += '<span class="small muted">仅罗日斌 / 李浩钊可导入与编辑考勤</span>';
  }
  h += '<button class="btn sm gray" id="dpCsv">导出日产出 CSV</button>';
  h += '<span class="small muted">参数：</span>' +
    '<label class="small">每工日H <input type="number" class="sm" data-dp="hpd" value="' + DP.hpd + '" style="width:52px"></label>' +
    '<label class="small">压铸折算 <select class="sm" data-dp="dieConv" style="height:26px">' +
    '<option value="div"' + (DP.dieConv === 'div' ? ' selected' : '') + '>÷1.5</option>' +
    '<option value="mul"' + (DP.dieConv === 'mul' ? ' selected' : '') + '>×1.5</option></select></label>' +
    '<label class="small">目标日均 <input type="number" class="sm" data-dp="target" value="' + DP.target + '" step="0.1" style="width:52px"></label>' +
    '<label class="small">奖系数 <input type="number" class="sm" data-dp="coefUp" value="' + DP.coefUp + '" step="0.1" style="width:48px"></label>' +
    '<label class="small">罚系数 <input type="number" class="sm" data-dp="coefDown" value="' + DP.coefDown + '" step="0.1" style="width:48px"></label>' +
    '<label class="small">排除 <input type="text" class="sm" data-dp="excl" value="' + esc(DP.excl) + '" style="width:170px"></label>' +
    '</div><div class="small muted" style="margin-top:6px">口径：折算合计＝注塑OK÷1＋' + dieMulTxt +
    '；实际出勤H＝考勤工时−国假天×每工日−有薪假H−工伤H（工伤自动防重复扣）；日产出＝折算合计÷出勤天；' +
    '奖＝(日产出−目标)×1000×' + DP.coefUp + '，罚＝(目标−日产出)×1000×' + DP.coefDown + '。' +
    (exclN ? '已排除 ' + exclN + ' 人不参加排名。' : '') +
    (j.meta ? '考勤导入于 ' + esc((j.meta.importedAt || '').slice(0, 10)) + '（' + esc(j.meta.by || '') + '）。' : '当月还没有考勤：请上传考勤系统的《出勤统计表》Excel（如「26年10月.xlsx」）。') +
    '</div></div>';

  /* 表一：考勤明细（可编辑）＋ OK 套数 */
  h += '<div class="sec" style="margin-top:10px"><h3 style="margin:4px 0 8px">一、当月考勤与 OK 套数</h3>' +
    '<div style="overflow:auto"><table class="tb"><thead><tr><th>姓名</th><th>岗位</th>' +
    '<th class="num">应出勤(天)</th><th class="num">国假(天)</th><th class="num">考勤工时</th>' +
    '<th class="num">有薪假H</th><th class="num">事假H</th><th class="num">工伤H</th>' +
    '<th class="num">实际出勤H</th><th class="num">出勤天</th>' +
    '<th class="num">注塑OK</th><th class="num">压铸OK</th></tr></thead><tbody>';
  if (!(j.rows || []).length && !rows.length) h += '<tr><td colspan="12"><div class="empty">当月没有考勤数据，先用上方按钮上传考勤 Excel</div></td></tr>';
  rows.forEach(function (r) {
    var att = r.att || {};
    var ed = function (k, v) {
      return canEdit
        ? '<input type="number" class="sm" data-att="' + esc(r.name) + '|' + k + '" value="' + (v || 0) + '" style="width:64px">'
        : '<span class="num">' + (v || 0) + '</span>';
    };
    h += '<tr' + (r.excluded ? ' style="opacity:.5"' : '') + '><td><b>' + esc(r.name) + '</b></td>' +
      '<td class="small">' + esc(att.post || '—') + '</td>' +
      '<td class="num">' + ed('ying', att.ying) + '</td>' +
      '<td class="num">' + ed('guo', att.guo) + '</td>' +
      '<td class="num">' + ed('kao', att.kao) + '</td>' +
      '<td class="num">' + ed('youxin', att.youxin) + '</td>' +
      '<td class="num">' + ed('shijia', att.shijia) + '</td>' +
      '<td class="num">' + ed('injury', att.injury) + '</td>' +
      '<td class="num">' + r.real.toFixed(1) + '</td><td class="num">' + r.days.toFixed(2) + '</td>' +
      '<td class="num">' + r.ins + '</td><td class="num">' + r.die + '</td></tr>';
    if (r.flag) h += '<tr><td colspan="12" class="small" style="color:#854F0B;background:#FAEEDA">' + esc(r.name) + '：' + esc(r.flag) + '</td></tr>';
  });
  h += '</tbody></table></div></div>';

  /* 表二：日产出排名（只算参加统计的人） */
  h += '<div class="sec"><h3 style="margin:12px 0 8px">二、日产出与排名（折算 ' + dieMulTxt + '，目标 ' + DP.target + ' 套/天）</h3>' +
    '<div style="overflow:auto"><table class="tb"><thead><tr><th>排名</th><th>姓名</th>' +
    '<th class="num">注塑OK</th><th class="num">压铸OK</th><th class="num">折算合计</th>' +
    '<th class="num">出勤天</th><th class="num">日产出</th><th class="num">较目标</th>' +
    '<th class="num">奖金</th><th class="num">罚款</th><th class="num">净得</th></tr></thead><tbody>';
  active.forEach(function (r, i) {
    var daily = r.daily === null ? '—' : r.daily.toFixed(2);
    var vs = r.daily === null ? '—' : (r.daily >= DP.target ? '达标 +' + (r.daily - DP.target).toFixed(2) : '差 ' + (DP.target - r.daily).toFixed(2));
    h += '<tr><td>' + (i + 1) + '</td><td><b>' + esc(r.name) + '</b></td>' +
      '<td class="num">' + r.ins + '</td><td class="num">' + r.die + '</td>' +
      '<td class="num">' + r.conv.toFixed(2) + '</td><td class="num">' + r.days.toFixed(2) + '</td>' +
      '<td class="num" style="font-weight:600;color:' + (r.daily !== null && r.daily >= DP.target ? '#0F6E56' : '#A32D2D') + '">' + daily + '</td>' +
      '<td class="num small">' + vs + '</td>' +
      '<td class="num">' + (r.bonus ? '+' + Math.round(r.bonus) : '—') + '</td>' +
      '<td class="num">' + (r.pen ? '-' + Math.round(r.pen) : '—') + '</td>' +
      '<td class="num" style="font-weight:600">' + (r.net ? (r.net > 0 ? '+' : '') + Math.round(r.net) : '—') + '</td></tr>';
  });
  if (!active.length) h += '<tr><td colspan="11"><div class="empty">该月没有可统计的人员</div></td></tr>';
  h += '<tr style="font-weight:700;background:#F7F6F2"><td></td><td>合计</td>' +
    '<td class="num">' + tot.ins + '</td><td class="num">' + tot.die + '</td>' +
    '<td class="num">' + tot.conv.toFixed(2) + '</td><td class="num">' + tot.days.toFixed(2) + '</td>' +
    '<td class="num">' + (tot.daily === null ? '—' : tot.daily.toFixed(2)) + '</td><td></td>' +
    '<td class="num">' + (tot.bonus ? '+' + Math.round(tot.bonus) : '—') + '</td>' +
    '<td class="num">' + (tot.pen ? '-' + Math.round(tot.pen) : '—') + '</td>' +
    '<td class="num">' + ((tot.bonus - tot.pen) ? ((tot.bonus - tot.pen) > 0 ? '+' : '') + Math.round(tot.bonus - tot.pen) : '—') + '</td></tr>' +
    '</tbody></table></div>' +
    '<div class="small muted" style="margin-top:6px">奖金＝(日产出−' + DP.target + ')×1000×' + DP.coefUp + '；罚款＝(' + DP.target + '−日产出)×1000×' + DP.coefDown +
    '。奖惩只与日产出挂钩；排除人员不参加排名。</div></div>';
  $('#asBody').innerHTML = h;

  /* 事件绑定 */
  $$('[data-dp]').forEach(function (el) {
    el.onchange = function () {
      var k = el.dataset.dp;
      DP[k] = k === 'dieConv' ? el.value : (k === 'excl' ? el.value.trim() : dpNum(el.value));
      dpSaveOpts(); dpRender(DP.data);
    };
  });
  if (canEdit) {
    if ($('#dpFile')) $('#dpFile').onchange = function () { if (this.files && this.files[0]) dpImportFile(this.files[0]); };
    if ($('#dpSave')) $('#dpSave').onclick = dpSaveAttendance;
    if ($('#dpClear')) $('#dpClear').onclick = function () {
      if (!confirm('确定清空 ' + AS.month + ' 的考勤数据？')) return;
      api('/api/attendance', { method: 'POST', body: { ym: AS.month, rows: [] } }).then(function () {
        toast('已清空'); renderAssessOutput();
      }).catch(function (e) { toast(e.message, true); });
    };
  }
  if ($('#dpCsv')) $('#dpCsv').onclick = function () { dpCsv(active, tot); };
}
function dpImportFile(file) {
  var fr = new FileReader();
  fr.onload = function () {
    try {
      var wb = XLSX.read(fr.result, { type: 'array' });
      var parsed = dpParseAttendance(wb);
      api('/api/attendance', { method: 'POST', body: { ym: AS.month, rows: parsed.rows } }).then(function (r2) {
        toast('已导入 ' + r2.count + ' 人考勤（' + esc(parsed.sheet) + '）');
        renderAssessOutput();
      }).catch(function (e) { toast(e.message, true); });
    } catch (e) { toast(e.message || '解析失败', true); }
  };
  fr.readAsArrayBuffer(file);
}
function dpSaveAttendance() {
  var j = DP.data || {};
  var rows = (j.rows || []).map(function (p) {
    var q = Object.assign({}, p);
    ['ying', 'guo', 'kao', 'youxin', 'shijia', 'injury'].forEach(function (k) {
      var el = document.querySelector('[data-att="' + p.name + '|' + k + '"]');
      if (el) q[k] = dpNum(el.value);
    });
    return q;
  });
  api('/api/attendance', { method: 'POST', body: { ym: AS.month, rows: rows } }).then(function (r2) {
    toast('已保存 ' + r2.count + ' 人考勤');
    renderAssessOutput();
  }).catch(function (e) { toast(e.message, true); });
}
function dpCsv(rows, tot) {
  var lines = [['排名', '姓名', '注塑OK', '压铸OK', '折算合计', '实际出勤H', '出勤天', '日产出', '较目标', '奖金', '罚款', '净得'].join(',')];
  var cell = function (v) { var s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  rows.forEach(function (r, i) {
    lines.push([i + 1, r.name, r.ins, r.die, r.conv.toFixed(2), r.real.toFixed(1), r.days.toFixed(2),
      r.daily === null ? '' : r.daily.toFixed(2),
      r.daily === null ? '' : (r.daily >= DP.target ? '达标' : '未达标'),
      r.bonus ? Math.round(r.bonus) : '', r.pen ? Math.round(r.pen) : '',
      r.net ? Math.round(r.net) : ''].map(cell).join(','));
  });
  lines.push(['', '合计', tot.ins, tot.die, tot.conv.toFixed(2), tot.real.toFixed(1), tot.days.toFixed(2),
    tot.daily === null ? '' : tot.daily.toFixed(2), '',
    tot.bonus ? Math.round(tot.bonus) : '', tot.pen ? Math.round(tot.pen) : '',
    (tot.bonus - tot.pen) ? Math.round(tot.bonus - tot.pen) : ''].join(','));
  var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '修模组日产出-' + AS.month + '.csv';
  document.body.appendChild(a); a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 300);
}

/* ==================== 报表 ==================== */
var RP = { gran: 'month' };
function viewReport() {
  var html = '<div class="card" style="padding:12px 14px"><div class="filters" style="margin:0">' +
    '<div class="seg" id="granSeg">' +
    ['day', 'week', 'month', 'year'].map(function (g) {
      var t = { day: '按日', week: '按周', month: '按月', year: '按年' }[g];
      return '<button data-g="' + g + '" class="' + (RP.gran === g ? 'on' : '') + '">' + t + '</button>';
    }).join('') + '</div>' +
    '<span class="small muted" id="rpNote"></span>' +
    '<div class="rp-export">' +
    '<button class="btn sm gray" id="rpCsv" onclick="downloadFile(\'/api/export.csv?kind=summary&gran=' + RP.gran + '\', \'模具维护汇总-' + RP.gran + '-' + todayStr() + '.csv\')">导出 CSV</button>' +
    '<button class="btn sm ghost" id="rpXlsx">导出 Excel 报表</button>' +
    '</div>' +
    '</div></div><div class="card"><div class="card-h"><h3>期间汇总</h3><div class="note">期间＝开单日期归集；比率分子/分母见表</div></div>' +
    '<div style="overflow:auto"><div id="rpTable"><div class="empty">加载中…</div></div></div></div>' +
    '<div class="grid2" style="margin-bottom:0">' +
    '<div class="card"><div class="card-h"><h3>原表五列判定汇总</h3>' +
    '<div class="note">PR＝承诺是否达成（考核重点），N/T/U/V/W 照搬附件报表；空值＝未到判定时点，不进分母</div></div><div id="nativeJudge"><div class="empty">加载中…</div></div></div>' +
    '<div class="card"><div class="card-h"><h3>按周在修（近 12 周）</h3><div class="note">对应原表右侧 W01…W47 甘特区</div></div>' +
    '<div id="nativeWeek"><div class="empty">加载中…</div></div></div></div>' +
    '<div class="card"><div class="card-h"><h3>逐日开单与按时回复（近 30 天）</h3>' +
    '<div class="note">按开单日期归集，按时＝N 列为「是」（平台实时重算）</div></div>' +
    '<div style="overflow:auto;max-height:420px"><div id="nativeDaily"><div class="empty">加载中…</div></div></div>' +
    '<div class="legend">判定：<span class="jd jd-y">回</span>回复按时 <span class="jd jd-n">回</span>回复未按时 ' +
    '<span class="jd jd-b">回</span>未到判定时点 <span class="jd jd-j">跳</span>跳票</div></div>' +
    '<div class="card"><div class="card-h"><h3>分部门判定</h3><div class="note">承接部门口径，看哪个部门的三个率最弱</div></div>' +
    '<div style="overflow:auto"><div id="nativeDept"><div class="empty">加载中…</div></div></div></div>' +
    '<div class="card"><div class="card-h"><h3>口径说明</h3></div><div class="small" style="color:#5E5E58;line-height:1.9">' +
    '① <b>承诺达成率（考核重点）</b>：模具到车间日期 ≤ 模房承诺修模完成日期 的单 ÷ 可判定单。可判定＝已给出承诺日，且已到车间或承诺日已过 —— 没到期的单不算违约、不进分母，已过承诺日还没到车间的按未达成计。考核的是「模具人员承诺的时间是否能完成」。<br>' +
    '② <b>计划达成率（企划口径，保留对照）</b>：试模确认日期 ≤ 企划要求完成日期 的单 ÷ 已判定（OK/NG）且有企划日期的单。看的是整单闭环是否赶上企划要求，与承诺达成率分开看，不互相替代。<br>' +
    '③ <b>一次通过率</b>：每副模具「首修单」试模即 OK 的模具数 ÷ 首修单已判定的模具数，返修单不计入分母，避免返修拉低指标。<br>' +
    '④ <b>回复及时率</b>：开单后 ≤2 天给出首次回复的单 ÷ 有回复记录的单（SLA 固化自源表公式）。<br>' +
    '⑤ <b>超期未回复/未结案</b>：只统计未结案（非已结案、非待返修）的单，已结案历史单不参与逾期计算。<br>' +
    '⑥ 源表中「报修人 / 确认人 / 责任划分」三列原始数据为空，相关字段在平台内由实际操作人补齐，未补齐时显示「待补」，不做推算。<br>' +
    '⑦ <b>部门协同</b>：承接＝维修人所属部门（账号组织信息，事实可查）；报修＝单据报修部门，仅平台内新单有值，历史导入单无报修部门。<br>' +
    '⑧ <b>验收</b>：修完（试模 OK）后由报修部门验收，合格即闭环，不合格自动置 NG 退回「待返修」。历史导入单无验收记录，相关指标只统计平台内产生的数据。<br>' +
    '⑨ <b>原表判定</b>：N/T/U/V/W 五列公式原样照搬《旧模维修确认状态进度表（注塑件2026）》；原表用空值表示“还没到判定时点”，平台同样不计入分母。<b>与原表逐单比对一致率：N 100%、T 100%、U 99.2%、V 99.3%、W 99.5%</b>，差异均为原表缓存的旧值（如 #VALUE!、或当时未到判定时点）。判定明细里另加「承诺是否达成」列（到车间 ≤ 承诺完成日），N 列考的是首次回复，承诺列考的是承诺兑现，不是一回事。<br>' +
    '⑩ <b>原表内部不一致</b>：第二张「模房回复时间及时率」小表与主表 N 列对不上——例如 2026-05-30 开单 12 单，主表 N 列 12 个「是」，小表却记 8 单按时（66.7%）。该小表疑为手工维护或历史快照，平台不照抄，改为按 N 列实时重算并在上方标注口径。<br>' +
    '⑪ <b>三个“率”别混用</b>：<b>承诺达成率</b>＝到车间 ≤ 模房承诺完成日（考核模房说话算数）；原表 T 列＝到车间 ≤ 企划要求日（考核能不能赶上企划）；上方「计划达成率」＝试模确认 ≤ 企划要求日（考核整单闭环）。第一个是考核重点，后两个保留对照。</div></div>';
  $('#view').innerHTML = html;
  $$('#granSeg button').forEach(function (b) {
    b.onclick = function () {
      $$('#granSeg button').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on'); RP.gran = b.dataset.g;
      $('#rpCsv').setAttribute('onclick', "downloadFile('/api/export.csv?kind=summary&gran=" + RP.gran + "', '模具维护汇总-" + RP.gran + "-" + todayStr() + ".csv')");
      loadReport();
    };
  });
  $('#rpXlsx').onclick = function () { toast('正在生成 Excel（7 个工作表）…'); downloadFile('/api/report.xlsx?gran=' + RP.gran, '生产模具维护报表-' + todayStr() + '.xlsx'); };
  loadReport();
  loadNative();
}
function loadNative() {
  api('/api/native-report?days=30').then(function (n) {
    /* 五列判定汇总 */
    var L = n.labels, ks = ['pr', 'n', 't', 'u', 'v'];
    var h = '<table class="tb"><thead><tr><th>判定列</th><th class="num">是</th><th class="num">否</th>' +
      '<th class="num">未到时点</th><th class="num">按时率</th><th style="width:80px">占比</th></tr></thead><tbody>';
    ks.forEach(function (k) {
      var b = n.summary.byKey[k];
      h += '<tr><td>' + L[k] + '</td><td class="num">' + b.yes + '</td>' +
        '<td class="num ' + (b.no ? 'ov' : '') + '">' + b.no + '</td><td class="num muted">' + b.blank + '</td>' +
        '<td class="num"><b>' + fmtPct(b.rate) + '</b></td>' +
        '<td><div class="bar-wrap"><i class="' + (b.rate !== null && b.rate < 60 ? 'r' : 'g') + '" style="width:' + (b.rate || 0) + '%"></i></div></td></tr>';
    });
    h += '<tr style="background:#FAFAF7"><td><b>首次回复跳票</b></td><td class="num" colspan="2"><b>' + n.summary.jump + '</b> 单</td>' +
      '<td class="num muted" colspan="2">跳票率 ' + fmtPct(n.summary.jumpRate) + '</td><td></td></tr>';
    h += '</tbody></table>';
    $('#nativeJudge').innerHTML = h;

    /* 按周在修 */
    var w = '<table class="tb"><thead><tr><th>周</th><th class="num">新开</th><th class="num">结案</th><th class="num">周末在修</th></tr></thead><tbody>';
    n.weekly.forEach(function (x) {
      w += '<tr><td class="small">' + esc(x.label) + '</td><td class="num">' + x.opened + '</td>' +
        '<td class="num">' + x.closed + '</td><td class="num"><b>' + x.backlog + '</b></td></tr>';
    });
    $('#nativeWeek').innerHTML = w + '</tbody></table>';

    /* 逐日 */
    var d = '<table class="tb"><thead><tr><th>开单日期</th><th class="num">开单数</th><th class="num">可判定</th>' +
      '<th class="num">按时回复</th><th class="num">按时回复率</th><th style="width:100px">趋势</th></tr></thead><tbody>';
    n.daily.slice().reverse().forEach(function (x) {
      d += '<tr><td class="mono small">' + x.date + '</td><td class="num">' + x.open + '</td>' +
        '<td class="num muted">' + x.judged + '</td><td class="num">' + x.onTime + '</td>' +
        '<td class="num ' + (x.rate !== null && x.rate < 60 ? 'ov' : '') + '">' + fmtPct(x.rate) + '</td>' +
        '<td><div class="bar-wrap"><i class="' + (x.rate !== null && x.rate < 60 ? 'r' : 'g') + '" style="width:' + (x.rate || 0) + '%"></i></div></td></tr>';
    });
    $('#nativeDaily').innerHTML = d + '</tbody></table>';

    /* 分部门判定 */
    var dd = '<table class="tb"><thead><tr><th>承接部门</th><th class="num">单量</th><th class="num">承诺达成率 ★</th>' +
      '<th class="num">回复按时率</th><th class="num">企划按时率</th><th class="num">试模及时率</th><th class="num">确认及时率</th><th class="num">跳票</th></tr></thead><tbody>';
    n.byDeptJudge.forEach(function (x) {
      dd += '<tr><td><b>' + esc(x.dept) + '</b></td><td class="num">' + x.total + '</td>' +
        '<td class="num"><b>' + fmtPct(x.byKey.pr.rate) + '</b></td>' +
        '<td class="num">' + fmtPct(x.byKey.n.rate) + '</td><td class="num">' + fmtPct(x.byKey.t.rate) + '</td>' +
        '<td class="num">' + fmtPct(x.byKey.u.rate) + '</td><td class="num">' + fmtPct(x.byKey.v.rate) + '</td>' +
        '<td class="num ' + (x.jump ? 'ov' : '') + '">' + x.jump + '</td></tr>';
    });
    $('#nativeDept').innerHTML = dd + '</tbody></table>';
  }).catch(function (e) {
    ['#nativeJudge', '#nativeWeek', '#nativeDaily', '#nativeDept'].forEach(function (id) {
      if ($(id)) $(id).innerHTML = '<div class="empty">' + esc(e.message) + '</div>';
    });
  });
}
function loadReport() {
  api('/api/summary?gran=' + RP.gran + '&limit=36').then(function (j) {
    $('#rpNote').textContent = '共 ' + j.bucketCount + ' 个期间，显示最近 ' + j.buckets.length + ' 个';
    var h = '<table class="tb"><thead><tr><th>期间</th><th class="num">开单</th><th class="num">已判定</th><th class="num">在修</th>' +
      '<th class="num">超期未回复</th><th class="num">超期未结案</th><th class="num">承诺达成率 ★</th><th class="num">计划达成率</th><th class="num">一次通过率</th>' +
      '<th class="num">回复及时率</th><th class="num">回复中位</th></tr></thead><tbody>';
    j.buckets.forEach(function (b) {
      h += '<tr><td>' + esc(b.label) + '</td><td class="num">' + b.orders + '</td><td class="num">' + b.judged + '</td>' +
        '<td class="num">' + b.open + '</td><td class="num ' + (b.overdueReply ? 'ov' : '') + '">' + b.overdueReply + '</td>' +
        '<td class="num ' + (b.overdueClose ? 'ov' : '') + '">' + b.overdueClose + '</td>' +
        '<td class="num">' + fmtPct(b.promise.rate) + '</td><td class="num">' + fmtPct(b.plan.rate) + '</td><td class="num">' + fmtPct(b.firstPass.rate) + '</td>' +
        '<td class="num">' + fmtPct(b.reply.rate) + '</td><td class="num">' + (b.reply.medianDays === null ? '—' : b.reply.medianDays + '天') + '</td></tr>';
    });
    var t = j.totals;
    h += '<tr style="background:#FAFAF7;font-weight:650"><td>合计</td><td class="num">' + t.orders + '</td><td class="num">' + t.judged + '</td>' +
      '<td class="num">' + t.open + '</td><td class="num">' + t.overdueReply + '</td><td class="num">' + t.overdueClose + '</td>' +
      '<td class="num">' + fmtPct(t.promise.rate) + '</td><td class="num">' + fmtPct(t.plan.rate) + '</td><td class="num">' + fmtPct(t.firstPass.rate) + '</td>' +
      '<td class="num">' + fmtPct(t.reply.rate) + '</td><td class="num">' + (t.reply.medianDays === null ? '—' : t.reply.medianDays + '天') + '</td></tr>';
    $('#rpTable').innerHTML = h + '</tbody></table>';
  }).catch(function (e) { $('#rpTable').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
}

/* ==================== 我报的单 ==================== */
var MF = { scope: 'mine', page: 0 };
function viewMine() {
  var html = '<div class="card" style="padding:12px 14px"><div class="filters" style="margin:0">' +
    '<div class="seg" id="mySeg">' +
    '<button data-s="mine" class="' + (MF.scope === 'mine' ? 'on' : '') + '">我报的</button>' +
    '<button data-s="dept" ' + (!S.user.dept ? 'disabled title="账号未配置部门" ' : '') + 'class="' +
    (MF.scope === 'dept' ? 'on' : '') + '">本部门（' + esc(S.user.dept || '待补') + '）</button></div>' +
    '<span class="small muted">在修可催办，修完可验收；验收不合格会退回模房重开</span>' +
    '<button class="btn sm ghost" id="myNew" style="margin-left:auto">＋ 提报修</button></div></div>' +
    '<div class="card"><div class="card-h"><h3>提报记录</h3><div class="note" id="myCount">—</div></div>' +
    '<div style="overflow:auto"><div id="myTable"><div class="empty">加载中…</div></div></div>' +
    '<div id="myPager" style="display:flex;align-items:center;gap:8px;margin-top:12px"></div></div>';
  $('#view').innerHTML = html;
  $$('#mySeg button').forEach(function (b) {
    b.onclick = function () {
      $$('#mySeg button').forEach(function (x) { x.classList.remove('on'); });
      b.classList.add('on'); MF.scope = b.dataset.s; MF.page = 0; loadMine();
    };
  });
  $('#myNew').onclick = newRepair;
  loadMine();
}
function loadMine() {
  var filters = MF.scope === 'mine' ? 'mine=1' : 'dept=' + encodeURIComponent(S.user.dept || '');
  loadRepairPage('mine', MF, filters, MF.page, {
    table: '#myTable', count: '#myCount', pager: '#myPager'
  }, function (j) {
    $('#myCount').textContent = '共 ' + j.total + ' 单';
    var h = '<table class="tb"><thead><tr><th>单号</th><th>模具 / 品号 · 品名</th><th>问题</th><th>状态</th>' +
      '<th>维修人</th><th>要求完成</th><th class="num">催办</th><th>验收</th><th></th></tr></thead><tbody>';
    if (!j.repairs.length) h += '<tr><td colspan="9"><div class="empty">还没有提报记录，点右上「提报修」开单</div></td></tr>';
    j.repairs.forEach(function (r) {
      var open = r.status !== '已结案' && r.status !== '待返修';
      h += '<tr><td class="mono">' + nm(r.no) + '</td>' +
        '<td><div>' + nm(r.moldNo) + '</div><div class="small muted">' + pn(r.partNo, r.partName) + '</div></td>' +
        '<td class="small" style="max-width:260px">' + esc((r.defect || '').slice(0, 50)) + '</td>' +
        '<td><span class="pill s-' + esc(r.status) + '">' + esc(r.status) + '</span></td>' +
        '<td class="small">' + esc(r.repairer || '未派单') + '</td>' +
        '<td class="small ' + (open && r.sla.overdueClose ? 'ov' : '') + '">' + esc(r.reqDate || '—') + '</td>' +
        '<td class="num small">' + (r.urgeCount ? '<b style="color:#A32D2D">' + r.urgeCount + '</b>' : '—') + '</td>' +
        '<td class="small">' + (r.acceptResult ? '<span class="pill ' + (r.acceptResult === '合格' ? 's-已结案' : 's-待返修') + '">' + esc(r.acceptResult) + '</span>' : '—') + '</td>' +
        '<td style="text-align:right;white-space:nowrap">' +
        (open ? '<button class="btn sm ghost" onclick="urge(\'' + r.id + '\',' + r.version + ')">催办</button> ' : '') +
        '<button class="btn sm" onclick="openRepair(\'' + r.id + '\')">' + (open ? '看进度' : '验收/详情') + '</button></td></tr>';
    });
    $('#myTable').innerHTML = h + '</tbody></table>';
  });
}
function urge(id, version) {
  api('/api/repairs/' + id + '/urge', { method: 'POST', body: { version: version } }).then(function (j) {
    toast('已催办，第 ' + j.repair.urgeCount + ' 次');
    if (S.view === 'mine') loadMine();
    refreshTodo();
  }).catch(function (e) { toast(e.message, true); });
}
function acceptBox(id, version) {
  S.cur = { id: id, version: version };
  $('#modalHost').innerHTML = '<div class="modal"><div class="mbg" onclick="closeModal()"></div><div class="mbox">' +
    '<div class="mh">维修验收<button onclick="closeModal()">×</button></div><div class="mbody">' +
    '<div class="frm"><div class="full"><label>验收结论</label>' +
    '<select id="aResult"><option>合格</option><option>不合格</option></select></div>' +
    '<div class="full"><label>验收意见（不合格必填原因，便于模房返修）</label>' +
    '<textarea id="aRemark" rows="3" placeholder="例：型腔侧壁仍有拉伤，试模 20 模后复现"></textarea></div></div></div>' +
    '<div class="mf"><button class="btn ghost" onclick="closeModal()">取消</button><button class="btn" onclick="submitAccept()">提交验收</button></div></div></div>';
}
function submitAccept() {
  var r = $('#aResult').value, rm = $('#aRemark').value.trim();
  if (r === '不合格' && !rm) return toast('不合格请填写原因', true);
  api('/api/repairs/' + S.cur.id + '/accept', { method: 'POST', body: { result: r, remark: rm, version: S.cur.version } }).then(function (j) {
    closeModal(); toast('验收已提交：' + r);
    if (S.view === 'mine') loadMine(); else if (S.view === 'ledger') loadLedger();
    refreshTodo();
  }).catch(function (e) { toast(e.message, true); });
}

/* ==================== 人员与权限 ==================== */
function viewUsers() {
  /* 权限按平台独立：带当前平台请求，wr/权限/工作量都是该平台口径，两平台不混用 */
  var siteName = S.site || '注塑';
  api('/api/users?site=' + encodeURIComponent(siteName)).then(function (j) {
    if (j.curSite) siteName = j.curSite;
    S.perm = { users: j.users, depts: j.depts, can: j.canManage, canAdmin: j.canAdmin, site: siteName };
    var us = j.users.slice().sort(function (a, b) {
      /* 启用的排前面（写入角色 → 维修组 → 查阅），停用的排最后 */
      var rank = function (u) { return u.disabled ? 3 : (u.wr ? 0 : (u.repairTeam ? 1 : 2)); };
      return rank(a) - rank(b);
    });
    var c = { report: 0, repair: 0, confirm: 0, manage: 0, admin: 0, noDept: 0, must: 0, off: 0 };
    us.forEach(function (u) {
      if (u.disabled) { c.off++; return; }   /* 停用账号不计入能力统计 */
      CAP_DEF.forEach(function (x) { if (u.caps && u.caps[x.k]) c[x.k]++; });
      if (!u.dept) c.noDept++;
      if (u.mustChangePwd) c.must++;
    });
    var html = '<div class="kpis" style="grid-template-columns:repeat(6,1fr)">' +
      statCard('可登录人数', us.length - c.off, '人', '名单内；停用 ' + c.off + ' 人', '') +
      statCard('维修方', c.repair, '人', '模房名单（派工、填承诺/到车间）', 'ok') +
      statCard('开单 / 判定', c.report, '人', '制工组：开单与试模确认同源', 'ok') +
      statCard('部门主管', c.manage, '人', '制造工程部主管：确认人 / 验收', 'warn') +
      statCard('管理员', c.admin, '人', '可授予权限、重置密码', '') +
      statCard('待改密', c.must, '人', '首次登录须改密码', c.must ? 'warn' : '') +
      '</div>';

    html += '<div class="card" style="padding:14px 16px"><div class="perm-legend">' +
      CAP_DEF.map(function (x) {
        return '<span><b class="cap on' + (x.k === 'manage' ? ' mgr' : x.k === 'admin' ? ' adm' : '') + '">' + x.n + '</b>' +
          '<span class="small muted">' + x.d + '</span></span>';
      }).join('') +
      '</div><div class="small muted" style="margin-top:8px">权限不是手工勾的，而是按「部门 + 岗位 + 两个标记」自动推导，改完立即生效；' +
      '点任意一行可调整，调整窗口会显示这个人当前凭什么拿到这几项。</div>' +
      '<div class="small muted" style="margin-top:8px;padding-top:8px;border-top:1px dashed #EAE8E1">' +
      '<b>写入角色（' + esc(siteName) + '平台）</b>（逐列照搬《各组人员的权限清单.xlsx》：第 2 行是表头，第 3 行写明该列归哪个组的人写；' +
      '决定「能改哪一栏」，与上面的动作权限叠加）：' +
      '<div style="margin-top:6px;line-height:1.95">' + wrLegend() + '</div>' +
      '<b>两个平台的写入权限相互独立</b>：本页展示的是「' + esc(siteName) + '平台」的口径' +
      (siteName === '压铸' ? '（压铸：企划要求完成日/修模顺序归模房，计划组无写入列，模房首次回复日期制工+模房共享）' : '') +
      '，在头部切换平台后可查看另一平台的写入角色；' +
      '「确认人 / 验收」归制造过程部（制造工程）的主管；' +
      (siteName === '压铸'
        ? '<b>压铸模房写入人：李浩钊 / 黎炎彬</b>（按注塑同口径，两人权限完全一致，李浩钊填的列黎炎彬可直接跟进补录）：维修人员（派工）、企划要求完成日、修模顺序、优先级、模房承诺完成、模具到车间、模房首次回复、特急时间点；没有验收权；'
        : '模房名单（李浩钊 / 黎炎彬，两人同权限、可互相跟进）的写入严格限于派工与承诺 / 到车间日期，没有验收权；') +
      '「模具维修人员」（派工）一栏由模房名单（' +
      esc((S.boot.dispatchers || []).join(' / ') || '模房名单') + '）填写，主管与名单外人员都不代写；管理员不受限制。</div></div>';

    html += '<div class="card"><div class="card-h"><h3>人员与权限（' + us.length + ' 人）</h3>' +
      '<div style="display:flex;gap:8px;align-items:center">' +
      (c.must ? '<span class="tag tl">' + c.must + ' 人待首次改密</span>' : '') +
      (j.canManage ? '<button class="btn sm" onclick="newUser()">+ 新增人员</button>' : '') +
      '</div></div>' +
      '<div class="filters" style="margin:0 0 10px">' +
      '<input type="text" id="uQ" placeholder="姓名 / 账号 / 工号 / 岗位" style="width:230px">' +
      '<select id="uDept"><option value="">全部部门</option>' +
      j.depts.map(function (d) { return '<option>' + esc(d) + '</option>'; }).join('') + '</select>' +
      '<select id="uCap"><option value="">全部权限</option><option value="repair">维修方</option>' +
      '<option value="confirm">可判定</option><option value="manage">主管</option><option value="admin">管理员</option>' +
      '<option value="none">无任何操作权</option></select>' +
      (j.canManage ? '' : '<span class="small muted">仅主管/管理员可调整</span>') +
      '</div>' +
      '<div style="overflow:auto"><table class="tb" id="uTable"><thead><tr>' +
      '<th>姓名 / 账号</th><th>部门</th><th>岗位</th><th>写入角色（' + esc(siteName) + '）</th><th>可进平台</th><th>权限</th>' +
      '<th style="text-align:right">承接</th><th style="text-align:right">在修</th><th style="text-align:right">超期</th>' +
      '<th>状态</th><th></th></tr></thead><tbody>';

    us.sort(function (a, b) {
      /* 在册（可登录）的排前面，停用的沉到最后 */
      return (a.disabled ? 1 : 0) - (b.disabled ? 1 : 0)
        || (a.dept || 'zz').localeCompare(b.dept || 'zz') || a.name.localeCompare(b.name);
    }).forEach(function (u) {
      var caps = u.caps || {};
      html += '<tr data-id="' + u.id + '" data-dept="' + esc(u.dept || '待补') + '" data-caps="' +
        CAP_DEF.filter(function (x) { return caps[x.k]; }).map(function (x) { return x.k; }).join(',') +
        '" style="cursor:pointer">' +
        '<td><b>' + esc(u.name) + '</b><div class="small muted">' + esc(u.username) +
        (u.empNo ? ' · ' + esc(u.empNo) : '') + '</div></td>' +
        '<td>' + (u.dept ? esc(u.dept) : '<span class="tag tl">待补</span>') + '</td>' +
        '<td class="small">' + esc(u.title || '—') + '</td>' +
        '<td>' + (u.disabled ? '<span class="small muted">—</span>' : wrTag(u.wr)) +
        (!u.disabled && !u.wr ? '<div class="small muted" style="font-size:11px">查阅（只读）</div>' : '') + '</td>' +
        '<td class="small">' + (u.sites || []).map(function (s) {
          return '<span class="tag" style="background:#F1F0EC;color:#5F5E5A;margin-right:3px">' + esc(s) + '</span>';
        }).join('') + '</td>' +
        '<td>' + capChips(u) + '</td>' +
        '<td style="text-align:right" class="small">' + (u.work.carry || 0) + '</td>' +
        '<td style="text-align:right;color:' + (u.work.open ? '#2C2C2A' : '#B4B2A9') + '" class="small">' + (u.work.open || 0) + '</td>' +
        '<td style="text-align:right;color:' + (u.work.late ? '#A32D2D' : '#B4B2A9') + ';font-weight:' + (u.work.late ? 500 : 400) + '" class="small">' + (u.work.late || 0) + '</td>' +
        '<td>' + (u.disabled ? '<span class="tag" style="background:#FCEBEB;color:#A32D2D">停用</span>' : (u.mustChangePwd ? '<span class="tag tl">待改密</span>' : '<span class="tag">正常</span>')) + '</td>' +
        '<td style="text-align:right">' + (j.canManage ? '<button class="btn sm ghost" onclick="event.stopPropagation();userBox(\'' + u.id + '\')">调整</button>' : '') + '</td>' +
        '</tr>';
    });
    html += '</tbody></table></div></div>';
    $('#view').innerHTML = html;

    $$('#uTable tbody tr').forEach(function (tr) {
      tr.onclick = function () { if (j.canManage) userBox(tr.dataset.id); };
    });
    function filt() {
      var q = $('#uQ').value.trim().toLowerCase(), d = $('#uDept').value, cp = $('#uCap').value;
      $$('#uTable tbody tr').forEach(function (tr) {
        var okQ = !q || (tr.innerText + ' ' + tr.dataset.name).toLowerCase().indexOf(q) > -1;
        var okD = !d || tr.dataset.dept === d;
        var list = (tr.dataset.caps || '').split(',');
        var okC = !cp || (cp === 'none' ? list.length === 1 && list[0] === 'report' : list.indexOf(cp) > -1);
        tr.style.display = okQ && okD && okC ? '' : 'none';
      });
    }
    $('#uQ').oninput = filt; $('#uDept').onchange = filt; $('#uCap').onchange = filt;
  }).catch(function (e) { $('#view').innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
}

var CAP_DEF = [
  { k: 'report', n: '开单', d: '发起维修单、填开单信息（清单里归制工组）' },
  { k: 'repair', n: '维修', d: '维修方：派工、填承诺完成 / 到车间（模房名单）' },
  { k: 'confirm', n: '判定', d: '试模、判 OK/NG、填处理措施（制工组）' },
  { k: 'manage', n: '主管', d: '确认人/验收、维护人员（制造过程部）' },
  { k: 'admin', n: '管理员', d: '授予管理员、重置密码' }
];
var WR_COLOR = { '制工': ['#E6F1FB', '#185FA5'], '模房': ['#E1F5EE', '#0F6E56'], '计划': ['#FAEEDA', '#854F0B'], '管理员': ['#FCEBEB', '#A32D2D'] };
function wrTag(wr) {
  if (!wr) return '<span class="small muted">—</span>';
  var c = WR_COLOR[wr] || ['#F1F0EC', '#5F5E5A'];
  return '<span class="tag" style="background:' + c[0] + ';color:' + c[1] + '">' + esc(wr) + '</span>';
}
/* 写入矩阵说明由 bootstrap 下发，界面与后端判权同源 */
function wrLegend() {
  var wm = (S.boot && S.boot.writeMatrix) || [];
  var wc = (S.boot && S.boot.writeComputed) || [];
  var names = { '制工': '#185FA5', '模房': '#0F6E56', '计划': '#854F0B' };
  var out = wm.map(function (g) {
    return '<b style="color:' + (names[g.role] || '#5F5E5A') + '">' + esc(g.role) + '</b>' +
      '<span style="color:#5F5E5A">：' + g.fields.map(function (f) { return esc(f.label); }).join('、') +
      '（' + g.count + ' 列）</span>';
  });
  out.push('<b style="color:#5F5E5A">自动更新</b><span style="color:#5F5E5A">：' + wc.join('、') +
    '（公式列，谁都不能手填）</span>');
  out.push('<span style="color:#8A8880">原表另有“编号 / 模具维修地点 / 模具是否先生产后续再修模 / 日期 / AA–BM 各周计划列”，' +
    '平台无对应字段未纳入；平台新增的“问题描述 / 报修人 / 报修部门”记在制工，开单必填。</span>');
  out.push('<span style="color:#8A8880">当前口径：' + (S.boot && S.boot.writeStrict
    ? '严格名单制 —— 只有名单里指定了写入角色的人能写本角色列，名单内其余 51 人为「查阅」只读；不在名单里的账号不能登录。'
    : '名单内的人整列可写（可修正任何人经手的单）；名单外同部门的人只能填自己经手单据的本部门列 —— 模房接自己的单、填承诺与到车间。') + '</span>');
  return out.join('<br>');
}
function capChips(u) {
  var caps = u.caps || {};
  return CAP_DEF.map(function (x) {
    var on = !!caps[x.k];
    var cls = 'cap' + (on ? ' on' : '') + (x.k === 'manage' ? ' mgr' : x.k === 'admin' ? ' adm' : '');
    return '<span class="' + cls + '" title="' + esc(x.n + '：' + x.d) + '">' + x.n + '</span>';
  }).join('');
}
function userById(id) {
  return (S.perm && S.perm.users || []).filter(function (x) { return x.id === id; })[0];
}
function userBox(id) {
  var u = userById(id);
  if (!u) return;
  S.cur = { uid: id };
  var w = u.why || {};
  var whyList = CAP_DEF.filter(function (x) { return u.caps && u.caps[x.k]; });
  var whyHtml = whyList.map(function (x) {
    return '<div class="small" style="margin-top:3px"><b>' + x.n + '</b> ← ' + esc((w[x.k] || []).join('、') || '—') + '</div>';
  }).join('');
  if (whyList.length <= 1) {
    whyHtml += '<div class="small muted" style="margin-top:4px">除默认开单权外没有任何操作权：看不到别人部门的单，也不能接单或判定。</div>';
  }
  var deptOpts = ['<option value="">（待补）</option>'].concat(S.perm.depts.map(function (d) {
    return '<option' + (u.dept === d ? ' selected' : '') + '>' + esc(d) + '</option>';
  })).join('');
  var canAdmin = S.perm.canAdmin;
  $('#modalHost').innerHTML = '<div class="modal"><div class="mbg" onclick="closeModal()"></div><div class="mbox" style="max-width:520px">' +
    '<div class="mh">权限调整 · ' + esc(u.name) + '<button onclick="closeModal()">×</button></div><div class="mbody">' +
    '<div style="margin-bottom:12px">' + capChips(u) + '</div>' +
    (whyHtml ? '<div style="background:#F8F7F3;border-radius:8px;padding:8px 10px;margin-bottom:14px">' +
      '<div class="small muted" style="margin-bottom:2px">当前权限来源</div>' + whyHtml + '</div>' : '') +
    '<div class="frm">' +
    '<div><label>部门</label><select id="euDept">' + deptOpts + '</select></div>' +
    '<div><label>岗位</label><input id="euTitle" value="' + esc(u.title || '') + '" placeholder="如 组长 / 主管 / 工程师"></div>' +
    '<div><label>注塑平台写入角色</label><select id="euWr">' +
      ['', '制工', '模房', '计划'].map(function (k) {
        return '<option value="' + k + '"' + ((u.wrRaw || '') === k ? ' selected' : '') + '>' + (k ? k + '（注塑名单）' : '无 — 按部门自动') + '</option>';
      }).join('') + '</select></div>' +
    '<div><label>压铸平台写入角色</label><select id="euWrYz">' +
      ['', '制工', '模房', '计划'].map(function (k) {
        return '<option value="' + k + '"' + ((u.wrYz || '') === k ? ' selected' : '') + '>' + (k ? k + '（压铸名单）' : '查阅（只读）') + '</option>';
      }).join('') + '</select></div>' +
    '<div class="small muted" style="grid-column:1/-1;margin:-6px 0 4px">两个平台的写入角色各自独立、互不继承：注塑按《各组人员的权限清单》，压铸按《压铸平台各组人员的权限清单》（压铸计划组无写入列）。</div>' +
    '<div class="full"><label>可进平台（双平台改造）</label>' +
    '<label class="ck"><input type="checkbox" id="euSiteZs"' + ((u.sites || []).indexOf('注塑') > -1 ? ' checked' : '') + '> 注塑</label>' +
    '<label class="ck"><input type="checkbox" id="euSiteYz"' + ((u.sites || []).indexOf('压铸') > -1 ? ' checked' : '') + '> 压铸</label>' +
    '<div class="small muted" style="margin-top:2px">账号默认只进注塑；压铸平台按《压铸平台各组人员的权限清单》开通。</div>' +
    '<label class="ck"><input type="checkbox" id="euTeam"' + (u.repairTeam ? ' checked' : '') + '> 维修组（可接单）</label>' +
    '<label class="ck"><input type="checkbox" id="euLeader"' + (u.repairLeader ? ' checked' : '') + '> 模房主管（可判定、验收）</label>' +
    '<label class="ck"' + (canAdmin ? '' : ' style="opacity:.45"') + '><input type="checkbox" id="euAdmin"' +
      (u.admin ? ' checked' : '') + (canAdmin ? '' : ' disabled') + '> 管理员（全权限，仅管理员可授予）</label>' +
    '</div></div>' +
    '<div class="small muted" style="margin-top:10px">保存后立即重算该账号的五档权限；当前登录人会就地刷新。</div>' +
    '</div><div class="mf">' +
    (S.perm.canAdmin ? '<button class="btn ghost" onclick="resetPwd(\'' + u.id + '\',\'' + esc(u.name) + '\')">重置密码</button>' : '') +
    '<button class="btn ghost" onclick="closeModal()">取消</button>' +
    '<button class="btn" onclick="saveUser()">保存</button></div></div></div>';
}
function saveUser() {
  var id = S.cur.uid;
  var sites = [];
  if ($('#euSiteZs') && $('#euSiteZs').checked) sites.push('注塑');
  if ($('#euSiteYz') && $('#euSiteYz').checked) sites.push('压铸');
  var body = {
    dept: $('#euDept').value,
    title: $('#euTitle').value.trim(),
    repairTeam: $('#euTeam').checked,
    repairLeader: $('#euLeader').checked,
    wr: $('#euWr').value,
    wrYz: $('#euWrYz') ? $('#euWrYz').value : undefined,
    sites: sites.length ? sites : ['注塑']
  };
  if ($('#euAdmin') && !$('#euAdmin').disabled) body.admin = $('#euAdmin').checked;
  api('/api/users/' + id, { method: 'PUT', body: body }).then(function (j) {
    closeModal();
    toast('已保存：' + (j.changed || []).join('、'));
    if (id === S.user.id) { boot(); return; }
    viewUsers();
  }).catch(function (e) { toast(e.message, true); });
}
function resetPwd(id, name) {
  if (!confirm('确定把「' + name + '」的密码重置为 123456？对方下次登录须自行修改。')) return;
  api('/api/users/' + id, { method: 'PUT', body: { resetPwd: true } }).then(function () {
    toast(name + ' 密码已重置为 123456');
    closeModal();
    viewUsers();
  }).catch(function (e) { toast(e.message, true); });
}
function newUser() {
  $('#modalHost').innerHTML = '<div class="modal"><div class="mbg" onclick="closeModal()"></div><div class="mbox" style="max-width:520px">' +
    '<div class="mh">新增人员<button onclick="closeModal()">×</button></div><div class="mbody">' +
    '<div class="frm">' +
    '<div><label>姓名（即登录账号）</label><input id="nuName" placeholder="与工牌一致"></div>' +
    '<div><label>工号</label><input id="nuEmp" placeholder="建议填写，也可用来登录"></div>' +
    '<div><label>部门</label><select id="nuDept">' +
      S.perm.depts.map(function (d) { return '<option>' + esc(d) + '</option>'; }).join('') + '</select></div>' +
    '<div><label>岗位</label><input id="nuTitle" placeholder="如 组长 / 工程师"></div>' +
    '<div><label>注塑平台写入角色</label><select id="nuWr">' +
      ['', '制工', '模房', '计划'].map(function (k) {
        return '<option value="' + k + '">' + (k || '（按部门自动）') + '</option>';
      }).join('') + '</select></div>' +
    '<div><label>压铸平台写入角色</label><select id="nuWrYz">' +
      ['', '制工', '模房', '计划'].map(function (k) {
        return '<option value="' + k + '">' + (k || '查阅（只读）') + '</option>';
      }).join('') + '</select></div>' +
    '<div class="full"><label>可进平台</label>' +
    '<label class="ck"><input type="checkbox" id="nuSiteZs" checked> 注塑</label>' +
    '<label class="ck"><input type="checkbox" id="nuSiteYz"> 压铸</label>' +
    '<label class="ck"><input type="checkbox" id="nuTeam"> 维修组（可接单）</label>' +
    '<label class="ck"><input type="checkbox" id="nuLeader"> 模房主管（可判定、验收）</label>' +
    (S.perm.canAdmin ? '<label class="ck"><input type="checkbox" id="nuAdmin"> 管理员</label>' : '') +
    '</div></div>' +
    '<div class="small muted" style="margin-top:10px">初始密码统一 123456，本人首次登录时强制修改，改完才能进入平台。</div>' +
    '</div><div class="mf"><button class="btn ghost" onclick="closeModal()">取消</button>' +
    '<button class="btn" onclick="createUser()">创建</button></div></div></div>';
  setTimeout(function () { var e = document.getElementById('nuName'); if (e) e.focus(); }, 50);
}
function createUser() {
  var sites = [];
  if ($('#nuSiteZs') && $('#nuSiteZs').checked) sites.push('注塑');
  if ($('#nuSiteYz') && $('#nuSiteYz').checked) sites.push('压铸');
  var body = {
    name: $('#nuName').value.trim(), empNo: $('#nuEmp').value.trim(),
    dept: $('#nuDept').value, title: $('#nuTitle').value.trim(),
    repairTeam: $('#nuTeam').checked, repairLeader: $('#nuLeader').checked,
    admin: $('#nuAdmin') ? $('#nuAdmin').checked : false,
    wr: $('#nuWr') ? $('#nuWr').value : '',
    wrYz: $('#nuWrYz') ? $('#nuWrYz').value : '',
    sites: sites.length ? sites : ['注塑']
  };
  if (!body.name) return toast('请填写姓名', true);
  api('/api/users', { method: 'POST', body: body }).then(function () {
    closeModal(); toast('已创建「' + body.name + '」，初始密码 123456');
    viewUsers();
  }).catch(function (e) { toast(e.message, true); });
}

/* ==================== 抽屉：单据详情与填报 ==================== */
var NODES = [
  { k: 'openDate', n: '开单' }, { k: 'repairer', n: '接单' }, { k: 'replyDate', n: '承诺回复' },
  { k: 'arriveDate', n: '到车间' }, { k: 'trialDate', n: '试模' }, { k: 'confirmDate', n: '确认' }, { k: 'result', n: '结案' }
];
var repairDetailRequest = 0;
function openRepair(id) {
  var valid = requestContext(), request = ++repairDetailRequest;
  api('/api/repairs/' + id).then(function (j) {
    if (!valid() || request !== repairDetailRequest) return;
    S.cur = j.repair; S.dirty = {};
    renderDrawer(j.repair, j.log || []);
    $('#drawer').classList.add('on'); $('#mask').classList.add('on');
  }).catch(function (e) { toast(e.message, true); });
}
function closeDrawer() {
  repairDetailRequest++;
  $('#drawer').classList.remove('on'); $('#mask').classList.remove('on'); S.cur = null; S.dirty = {};
}
function maintenanceLogText(entry) {
  var actions = { create: '创建', update: '修改', delete: '删除', claim: '接单', urge: '催办', accept: '验收' };
  var value = function (v) { return v === null || v === undefined || v === '' ? '空' : String(v); };
  var change = function (item) { return (item.label || item.field || '字段') + '：' + value(item.from) + ' → ' + value(item.to); };
  if (Array.isArray(entry.changes)) return (actions[entry.action] || entry.action || '修改') + ' · ' + entry.changes.map(change).join('；');
  return entry.action || change(entry);
}
function renderDrawer(r, log) {
  $('#dNo').innerHTML = r.no ? esc(r.no) : '<span class="muted">单号待补</span>';
  $('#dSub').innerHTML = '<span class="mono">' + nm(r.moldNo) + '</span>' +
    (r.partNo ? ' · <span class="mono">' + esc(r.partNo) + '</span>' : '') +
    ' · ' + esc(r.partName || '品名待补') +
    ' · <span class="pill s-' + esc(r.status) + '">' + esc(r.status) + '</span>' +
    (r.priority === '特急' ? ' <span class="pill p-特急">特急</span>' : '') +
    (r.urgeCount ? ' <span class="pill" style="background:#FCEBEB;color:#A32D2D">已催办 ' + r.urgeCount + ' 次</span>' : '') +
    '<div class="small muted" style="margin-top:4px">报修：' + esc(r.reporter || '待补') + '（' + esc(r.dept || '部门待补') + '）' +
    '　│　承接：' + esc(r.repairer || '未派单') + (r.repairDept ? '（' + esc(r.repairDept) + '）' : '') + '</div>';
  /* 节点条 */
  var reached = {
    openDate: !!r.openDate, repairer: !!r.repairer, replyDate: !!(r.replyDate || r.firstReplyDate),
    arriveDate: !!r.arriveDate, trialDate: !!r.trialDate, confirmDate: !!r.confirmDate,
    result: r.result === 'OK' || r.result === 'NG'
  };
  var curIdx = 0; NODES.forEach(function (n, i) { if (reached[n.k]) curIdx = i; });
  var steps = '<div class="steps">' + NODES.map(function (n, i) {
    var cls = reached[n.k] ? 'done' : (i === curIdx + 1 ? 'now' : '');
    return '<div class="step ' + cls + '"><div class="dot">' + (reached[n.k] ? '✓' : (i + 1)) + '</div>' + n.n + '</div>';
  }).join('') + '</div>';

  var can = function (k) { return r.perms.indexOf(k) > -1; };
  var inp = function (k, label, type) {
    var v = r[k] || '';
    var dis = can(k) ? '' : ' disabled';
    var lock = can(k) ? '' : '<span class="lock">只读</span>';
    if (type === 'date') return '<div><label>' + label + lock + '</label><input type="date" data-f="' + k + '" value="' + esc(v) + '"' + dis + '></div>';
    if (type === 'select') {
      var opts = (k === 'abnormalType' ? S.boot.abnormalTypes : k === 'priority' ? ['普通', '特急'] : k === 'result' ? ['', 'OK', 'NG'] : [])
        .map(function (o) { return '<option value="' + esc(o) + '"' + (v === o ? ' selected' : '') + '>' + esc(o || '未选') + '</option>'; }).join('');
      return '<div><label>' + label + lock + '</label><select data-f="' + k + '"' + dis + '>' + opts + '</select></div>';
    }
    if (type === 'textarea') return '<div class="full"><label>' + label + lock + '</label><textarea data-f="' + k + '" rows="2"' + dis + '>' + esc(v) + '</textarea></div>';
    if (k === 'repairer' && !dis && (S.boot.repairerOptions || []).length) {
      /* ID由用户明确选择；历史姓名只显示，不按同名自动绑定。 */
      var ro = S.boot.repairerOptions;
      return '<div><label>' + label + lock + '</label><select data-f="repairerId"' + dis + '>' +
        '<option value="">' + esc(v ? '当前：' + v + '（未改派）' : '未派') + '</option>' +
        ro.map(function (o) { return '<option value="' + esc(o.id) + '"' + (r.repairerId === o.id ? ' selected' : '') + '>' + esc(o.name + ' [' + o.id + ']') + '</option>'; }).join('') +
        '</select></div>';
    }
    return '<div><label>' + label + lock + '</label><input type="text" data-f="' + k + '" value="' + esc(v) + '"' + dis + '></div>';
  };
  var body = steps;
  var dispatchers = (S.boot.dispatchers || []).join(' / ') || '模房名单';
  if (r.status === '待接单' && can('repairer')) {
    body += '<div style="background:#FAEEDA;border:1px solid #F0DCB4;border-radius:10px;padding:10px 12px;margin-bottom:6px;font-size:12.5px;color:#7A4A08">该单尚未派工。你在模房名单里：选「维修人」派给师傅，或点右下「接单」由自己负责。</div>';
  } else if (r.status === '待接单') {
    body += '<div style="background:#F4F4F0;border:1px solid #E4E3DC;border-radius:10px;padding:10px 12px;margin-bottom:6px;font-size:12.5px;color:#6B6B66">该单尚未派工，「模具维修人员」由模房名单（' + esc(dispatchers) + '）填写。</div>';
  }
  body += '<div class="sec-t">基本信息</div><div class="frm">' +
    inp('no', '单号') + inp('moldNo', '模具编号') +
    inp('partNo', '品号') + inp('partName', '品名') +
    inp('dept', '报修部门') + inp('priority', '优先级', 'select') +
    inp('abnormalType', '异常分类', 'select') + inp('openDate', '开单日期', 'date') +
    inp('reqDate', '企划要求完成日', 'date') +
    inp('defect', '问题描述', 'textarea') + '</div>';
  /* 2026-11-24 罗萍反馈：特急时间点已并入企划要求完成日，特急单先后顺序统一按该日期排 */
  if (r.priority === '特急') {
    body += '<div class="small muted" style="margin:-4px 0 12px">特急单的先后顺序按「企划要求完成日」由早到晚排（原「特急时间点」已并入该列，不再单独填写）。</div>';
  }
  body += '<div class="sec-t">回复与维修 <span>模房 2 天内回复</span></div><div class="frm">' +
    inp('firstReplyDate', '首次回复', 'date') + inp('replyDate', '承诺完成日', 'date') +
    inp('arriveDate', '模具到车间', 'date') + inp('repairer', '维修人') + '</div>';
  body += '<div class="sec-t">试模与确认 <span>到车间 2 天内试模、试模 1 天内确认</span></div><div class="frm">' +
    inp('trialDate', '实际试模', 'date') + inp('confirmDate', '试模确认', 'date') +
    inp('result', '模具状态（OK/NG/空白）', 'select') + inp('action', '处理方式') +
    inp('remark', '备注', 'textarea') + '</div>';
  /* 2026-11-24 加固：没有试模/确认日期时不能判定模具状态（与服务端校验同口径） */
  if (!(r.trialDate || r.confirmDate)) {
    body += '<div class="small muted" style="margin:-4px 0 12px">该单还没有「实际试模」或「试模确认」日期，暂不能判定模具状态 OK/NG（提交会被拒绝）。</div>';
  }
  /* 原表判定 */
  var jg = r.judge || {};
  var jrow = function (label, val, rule) {
    var cls = val === '是' ? 's-已结案' : val === '否' ? 's-待返修' : 's-待接单';
    return '<div class="k">' + label + '</div><div><span class="pill ' + cls + '">' + (val || '未到判定时点') + '</span>' +
      '<span class="small muted" style="margin-left:6px">' + rule + '</span></div>';
  };
  body += '<div class="sec-t">原表口径判定 <span>照搬附件报表 N/T/U/V/W 五列公式</span></div><div class="kv">' +
    jrow('回复按时', jg.n, '到车间 ≤ 首次回复日') +
    jrow('企划按时', jg.t, '到车间 ≤ 企划要求日') +
    jrow('试模及时', jg.u, '试模 ≤ 到车间+2 天') +
    jrow('确认及时', jg.v, '确认 ≤ 试模+1 天') +
    '<div class="k">首次回复跳票</div><div>' + (jg.jump ? '<span class="pill s-待返修">跳票</span>' : '<span class="pill s-已结案">未跳票</span>') +
    '<span class="small muted" style="margin-left:6px">首次回复 &lt; 承诺完成日，或承诺日已过仍未到车间</span></div></div>';

  /* 验收结果 */
  if (r.acceptResult) {
    body += '<div class="sec-t">报修部门验收 <span>' + esc(r.acceptDate || '') + '</span></div>' +
      '<div class="kv"><div class="k">验收结论</div><div><span class="pill ' +
      (r.acceptResult === '合格' ? 's-已结案' : 's-待返修') + '">' + esc(r.acceptResult) + '</span></div>' +
      '<div class="k">验收意见</div><div>' + esc(r.acceptRemark || '—') + '</div></div>';
  }
  /* 逾期提示 */
  if (r.sla.overdueClose || r.sla.overdueReply) {
    body += '<div style="margin-top:12px;background:#FCEBEB;border:1px solid #F3C9C9;border-radius:10px;padding:10px 12px;font-size:12.5px;color:#8A2323">' +
      (r.sla.overdueReply ? '⚠ 超期未回复：应于 ' + esc(r.sla.replyDue) + ' 前回复，已开单 ' + r.sla.ageDays + ' 天。<br>' : '') +
      (r.sla.overdueClose ? '⚠ 超期未结案：企划要求 ' + esc(r.reqDate) + ' 完成，已逾期。' : '') + '</div>';
  }
  /* 操作日志 */
  body += '<div class="sec-t">操作留痕 <span>最近 ' + log.length + ' 条</span></div>';
  if (!log.length) body += '<div class="small muted">暂无修改记录（历史导入单）</div>';
  log.forEach(function (l) {
    var txt = maintenanceLogText(l);
    body += '<div class="logline"><b>' + esc(l.by || '') + '</b><span>' + esc(txt) + '</span><span class="t">' + esc((l.at || '').slice(0, 16).replace('T', ' ')) + '</span></div>';
  });
  $('#dBody').innerHTML = body;
  /* 底部操作 */
  var foot = '';
  if (r.status === '待接单' && can('repairer')) foot += '<button class="btn" id="btnClaim">接单</button>';
  var isMine = r.reporter === S.user.name || (S.user.dept && r.dept === S.user.dept) || (S.user.caps && S.user.caps.manage);
  var openNow = r.status !== '已结案' && r.status !== '待返修';
  if (isMine && openNow) foot += '<button class="btn ghost" id="btnUrge">催办</button>';
  if (isMine && !openNow && r.acceptResult !== '合格') foot += '<button class="btn ghost" id="btnAccept">验收</button>';
  foot += '<span class="small muted" id="dRole">' + esc(r.myRole) + (S.user.dept ? '（' + esc(S.user.dept) + '）' : '') +
    (S.boot.myWriteRole ? ' · 写入角色 ' + esc(S.boot.myWriteRole) : ' · 无写入角色') + '</span><span style="flex:1"></span>';
  foot += '<button class="btn ghost" id="btnClose">关闭</button>';
  /* 一列都改不了的人（纯查阅/非本角色的单）不给「保存」，避免点了才发现什么都没得改 */
  if (r.perms && r.perms.length) foot += '<button class="btn" id="btnSave">保存</button>';
  else foot += '<span class="lock">只读</span>';
  $('#dFoot').innerHTML = foot;
  $('#btnClose').onclick = closeDrawer;
  if ($('#btnSave')) $('#btnSave').onclick = saveRepair;
  if ($('#btnUrge')) $('#btnUrge').onclick = function () { urge(r.id, r.version); closeDrawer(); };
  if ($('#btnAccept')) $('#btnAccept').onclick = function () { closeDrawer(); acceptBox(r.id, r.version); };
  if ($('#btnClaim')) $('#btnClaim').onclick = function () {
    api('/api/repairs/' + r.id + '/claim', { method: 'POST', body: { version: r.version } }).then(function (j) {
      toast('已接单：' + j.repair.no); openRepair(r.id); refreshTodo(); loadLedger();
    }).catch(function (e) { toast(e.message, true); });
  };
  $$('#dBody [data-f]').forEach(function (el) {
    el.onchange = function () { S.dirty[el.dataset.f] = el.value; };
  });
}
function saveRepair() {
  var button = $('#btnSave');
  if (!S.cur || !button || button.disabled) return;
  var id = S.cur.id, detailRequest = repairDetailRequest;
  var body = {};
  Object.keys(S.dirty).forEach(function (k) { body[k] = S.dirty[k]; });
  if (!Object.keys(body).length) return toast('没有修改内容');
  body.version = S.cur.version;
  button.disabled = true;
  api('/api/repairs/' + id, { method: 'PUT', body: body }).then(function (j) {
    toast('已保存 ' + (j.changed || []).length + ' 项修改');
    if (detailRequest === repairDetailRequest) {
      S.dirty = {};
      openRepair(id);
    }
    refreshTodo();
    if (S.view === 'ledger') loadLedger();
    if (S.view === 'mine') loadMine();
    if (S.view === 'dash') viewDash();
  }).catch(function (e) { toast(e.message, true); }).finally(function () { button.disabled = false; });
}

/* ==================== 开单 ==================== */
function newRepair() {
  var b = S.boot;
  if (!(S.user.caps && S.user.caps.manage) && b.myWriteRole !== '制工') {
    return toast('开单权归「制工」，你当前写入角色：' + (b.myWriteRole || '未分配'), true);
  }
  var h = '<div class="modal"><div class="mbg" onclick="closeModal()"></div><div class="mbox">' +
    '<div class="mh">开修模单<button onclick="closeModal()">×</button></div><div class="mbody">' +
    '<div class="frm">' +
    '<div><label>单号</label><input id="nNo" placeholder="可留空，按原始报表填"></div>' +
    '<div><label>模具编号</label><input id="nMoldNo" placeholder="可留空，按原始报表填"></div>' +
    '<div><label>品号</label><input id="nPartNo"></div><div><label>品名</label><input id="nPartName"></div>' +
    '<div><label>异常分类</label><select id="nType">' + b.abnormalTypes.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></div>' +
    '<div><label>优先级</label><select id="nPri"><option>普通</option><option>特急</option></select>' +
    '<div class="small muted" style="margin-top:2px">特急的「时间点」由计划（罗萍）填，开单先标特急即可</div></div>' +
    '<div><label>报修部门</label><select id="nDept">' + (b.depts || []).map(function (d) {
      return '<option' + (d === S.user.dept ? ' selected' : '') + '>' + esc(d) + '</option>';
    }).join('') + '</select></div>' +
    '<div><label>报修人</label><input id="nReporter" value="' + esc(S.user.name) + '" readonly></div>' +
    '<div><label>开单日期</label><input type="date" id="nOpen" value="' + todayStr() + '"></div>' +
    '<div><label>企划要求完成日</label><input type="date" id="nReq"></div>' +
    '<div class="full"><label>问题描述</label><textarea id="nDefect" rows="3" placeholder="例：图纸34号球标尺寸不良（要求19.02-19.05，实测18.97）"></textarea></div>' +
    '<div class="full"><label>备注</label><input id="nRemark"></div>' +
    '</div><div class="small muted" style="margin-top:10px">开单后状态为「待接单」，由模房名单（' + esc((S.boot.dispatchers || []).join(' / ') || '模房名单') + '）派工。<br>单号与模具编号按原始报表手填，不确定就留空——之后在单据详情里可随时补录。</div>' +
    '</div><div class="mf"><button class="btn ghost" onclick="closeModal()">取消</button><button class="btn" onclick="submitNew()">提交开单</button></div></div></div>';
  $('#modalHost').innerHTML = h;
}
function submitNew() {
  var button = $('#modalHost button[onclick="submitNew()"]');
  if (!button || button.disabled) return;
  var body = {
    no: $('#nNo').value.trim(), moldNo: $('#nMoldNo').value.trim(),
    partNo: $('#nPartNo').value.trim(), partName: $('#nPartName').value.trim(),
    abnormalType: $('#nType').value, priority: $('#nPri').value,
    openDate: $('#nOpen').value, reqDate: $('#nReq').value,
    dept: $('#nDept').value, reporterId: S.user.id,
    defect: $('#nDefect').value.trim(), remark: $('#nRemark').value.trim(),
    site: S.site
  };
  if (!body.partNo && !body.partName && !body.defect) return toast('品号 / 品名 / 问题描述至少填一项', true);
  button.disabled = true;
  api('/api/repairs', { method: 'POST', body: body }).then(function (j) {
    closeModal(); toast('已开单' + (j.repair.no ? '：' + j.repair.no : '（单号待补，可在单据里补录）'));
    if (S.view === 'ledger') loadLedger(); else go('ledger');
    refreshTodo();
  }).catch(function (e) { toast(e.message, true); }).finally(function () { button.disabled = false; });
}
function closeModal() { $('#modalHost').innerHTML = ''; }

/* ==================== 改密 ==================== */
function showPwd(force) {
  var min = S.user && S.user.unifiedCredentials ? 8 : 6;
  $('#modalHost').innerHTML = '<div class="modal"><div class="mbg"></div><div class="mbox">' +
    '<div class="mh">修改密码</div><div class="mbody">' +
    (force ? '<div class="small" style="color:#A32D2D;margin-bottom:10px">首次登录必须修改初始密码后才能使用。</div>' : '') +
    '<div class="frm"><div class="full"><label>当前密码</label><input type="password" id="pOld"></div>' +
    '<div class="full"><label>新密码（至少 ' + min + ' 位）</label><input type="password" id="pNew"></div>' +
    '<div class="full"><label>确认新密码</label><input type="password" id="pNew2"></div></div></div>' +
    '<div class="mf">' + (force ? '' : '<button class="btn ghost" onclick="closeModal()">取消</button>') +
    '<button class="btn" onclick="submitPwd()">确认修改</button></div></div></div>';
}
function submitPwd() {
  var button = $('#modalHost button[onclick="submitPwd()"]');
  if (!button || button.disabled || S.authBusy) return;
  var o = $('#pOld').value, n = $('#pNew').value, n2 = $('#pNew2').value;
  if (n !== n2) return toast('两次输入的新密码不一致', true);
  button.disabled = true;
  S.authBusy = true;
  api('/api/changepwd', { method: 'POST', body: { oldPassword: o, newPassword: n } }).then(function (j) {
    if (j.reloginRequired) {
      logout(true); toast('密码已修改，请重新登录');
      return;
    }
    closeModal(); toast('密码已修改');
    boot();
  }).catch(function (e) { if (!e.stale) toast(e.message, true); }).finally(function () { button.disabled = false; S.authBusy = false; });
}

/* ==================== 事件绑定 ==================== */
$('#lgBtn').onclick = doLogin;
$('#lgRetry').onclick = function () { boot(); };
$('#lgCancel').onclick = function () { logout(); };
$('#lgPwd').onkeydown = function (e) { if (e.key === 'Enter') doLogin(); };
$('#lgUser').onkeydown = function (e) { if (e.key === 'Enter') $('#lgPwd').focus(); };
$$('#nav a').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); go(a.dataset.v); }; });
$('#btnOut').onclick = function () { logout(); };
$('#btnPwd').onclick = function () { showPwd(false); };
$('#dClose').onclick = closeDrawer;
$('#mask').onclick = closeDrawer;
/* 手机菜单：遮罩点一下收起；导航本身已有收起逻辑 */
function sideMenu(on) {
  $('#side').classList.toggle('on', on);
  $('#backdrop').classList.toggle('hidden', !on);
}
$('#menuBtn').onclick = function () { sideMenu(!$('#side').classList.contains('on')); };
$('#backdrop').onclick = function () { sideMenu(false); };
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeDrawer(); } });
setInterval(function () { if (S.token && !document.hidden) refreshTodo(); }, 120000);
document.addEventListener('visibilitychange', function () {
  if (!document.hidden && S.boot) refreshTodo();
});

/* ---------------- 版本检测 ----------------
   单页应用不会自动重新加载 HTML：页面开着时我这边改了代码，用户仍跑旧脚本。
   这里每 30 秒比对服务端 index.html 修改时间，发现变化就提示刷新，避免「明明改好了用户还是不行」。 */
var VER = '';
function verTag(t) {
  var e = $('#verTag'); if (e) e.textContent = t;
  /* 登录页也显示版本：出现「页面版本与服务器不一致」时，说明这个标签页是旧的，刷新即可 */
  var l = $('#lgVer'); if (l) l.textContent = t + '　（若与管理员告知的版本不同，请按 Ctrl+F5 刷新）';
}
var UPD = false;
function showUpdateBar() {
  UPD = true;
  if ($('#verBar')) return;
  var d = document.createElement('div');
  d.id = 'verBar';
  d.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:20px;z-index:210;'
    + 'background:#185FA5;color:#fff;padding:10px 14px;border-radius:12px;'
    + 'box-shadow:0 10px 30px rgba(0,0,0,.28);display:flex;gap:12px;align-items:center;font-size:14px;max-width:92vw';
  d.innerHTML = '<span>平台已更新，请刷新加载最新版本</span>'
    + '<button class="btn sm" style="background:#fff;color:#185FA5;border-color:#fff" onclick="location.reload()">立即刷新</button>';
  document.body.appendChild(d);
}
function checkVer() {
  fetch('/maintenance/maintenance.js', { method: 'HEAD', cache: 'no-store' })
    .then(function (r) {
      var time = Date.parse(r.headers.get('last-modified'));
      return { v: r.ok && Number.isFinite(time) ? String(time) : '' };
    })
    .then(function (j) {
      if (!j || !j.v) return;
      if (!VER) {
        VER = j.v;
        var d = new Date(+j.v);
        var pad = function (n) { return ('0' + n).slice(-2); };
        verTag('版本 ' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
          + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()));
        return;
      }
      if (j.v !== VER) showUpdateBar();
    })
    .catch(function () {});
}
checkVer();
setInterval(checkVer, 20000);
/* 车间电脑常常整天开着页面：切回这个标签页时，如果已经发现新版本、且没在填单，就直接自动刷新，
   不必等人去点「立即刷新」。正在编辑（抽屉打开 / 光标在输入框）时不动，避免丢输入。 */
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState !== 'visible' || !UPD) return;
  var drawer = $('#drawer');
  var editing = (drawer && drawer.classList.contains('on')) || document.querySelector('.modal');
  var ae = document.activeElement;
  var typing = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
  if (!editing && !typing) location.reload();
});

/* 自动登录 */
if (S.token) boot();
