import './molds.css'
import * as session from './client'
import { createAuthView } from './auth-view'
import * as data from './mold-data'
import { escapeHtml as esc, businessToday as todayStr, inputValue as v, bindActions } from './presentation'
import { RequestError } from '@/utils/request'
import { saveFile } from '@/utils/save-file'

const STAGE_ROLE_ORDER = ['S10','S20','S21','S30','S31','S35','S36','S40','S42','S60','S44','S45','S46','S47','S51','S55','S50','S70','S80','S90','S95'];
/* 这些工序不填开始时间：只填 计划时间 + 实际完成时间 */
const TWO_TIME = { S10: 1, S20: 1, S21: 1, S30: 1, S35: 1, S36: 1, S45: 1, S46: 1, S50: 1, S51: 1 };
const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
let me = null;
let activeMold = null;
let savingStage = false;
let view = 'mine';

function toast(msg){ toastEl.textContent = msg; toastEl.classList.add('show'); setTimeout(()=>toastEl.classList.remove('show'), 2200); }
function reportError(error){
  if (error instanceof RequestError && me) {
    if (error.status === 401) { me = null; render(); }
    if (error.status === 403 && error.message === '请先修改密码') { me.mustChangePwd = true; render(); }
  }
  toast(error.message);
}
async function logout(){
  await session.logout();
  me = null;
  activeMold = null;
  render();
}

/* ---------- 导出周报 Excel ---------- */
async function exportWeekly(){
  toast('正在生成报表，请稍候…');
  const { file, filename } = await session.weeklyReport();
  saveFile(file, filename);
  toast('已导出：' + filename);
}

const authView = createAuthView(app, {
  title: '新模进度填报平台',
  usernameHint: '姓名（如：罗贻良）',
  loginHint: '电脑 / 手机均可使用 · 初始密码 123456',
  passwordHint: '新密码（至少 6 位，不能用 123456）',
  onUser(user){ me = user; render(); },
  onError: reportError,
  toast,
});

/* ---------- 主界面 ---------- */
async function render(){
  activeMold = null;
  if (authView(me)) return;
  if(view==='perms'){ return renderPerms(); }
  if(view==='achieve'){ return renderAchieve(); }
  app.innerHTML = `<header><h1>新模进度平台 <span style="font-size:11px;color:#9AA3B2;font-weight:normal">v22</span></h1><div class="u"><span>${esc(me.name)}·${esc(me.role)}</span><button data-click="exportWeekly">导出报表</button><button data-click="logout">退出</button></div></header>
  <div class="wrap">
    <div class="tabs">
      <button class="${view==='mine'?'on':''}" data-click="switchView" data-value="mine">我的任务</button>
      <button class="${view==='all'?'on':''}" data-click="switchView" data-value="all">全部看板</button>
      <button class="${view==='achieve'?'on':''}" data-click="switchView" data-value="achieve">考核数据</button>
      ${me.admin?`<button class="${view==='perms'?'on':''}" data-click="switchView" data-value="perms">权限一览</button>`:''}
    </div>
    <div class="searchbar">
      <input type="search" id="q" placeholder="搜索机种号 / 编码 / 料号 / 部件" value="${esc(filters.q)}" data-input="onFilter">
      <select id="sp" data-change="onFilter"><option value="">全部机种</option></select>
      <select id="st" data-change="onFilter">
        <option value="">全部状态</option>
        <option value="在制" ${filters.st==='在制'?'selected':''}>在制</option>
        <option value="已完工" ${filters.st==='已完工'?'selected':''}>已完工</option>
        <option value="已交付" ${filters.st==='已交付'?'selected':''}>已交付</option>
      </select>
    </div>
    <div id="stats" class="stats"></div>
    <div id="countline" class="result-line"></div>
    <div id="list"><div class="empty">加载中…</div></div>
    ${(me.admin||me.canCreateMolds)?'<button class="btn full" data-click="showNewMold">＋ 新增模具</button>':''}
  </div>
  <div id="modal"></div>`;
  await loadList();
}

/* ---------- 权限一览（管理员） ---------- */
const FIELD_LABEL = { planDate:'计划', startDate:'开始', completeDate:'完成', progress:'达成率%' };
async function renderPerms(){
  app.innerHTML = `<header><h1>新模进度平台 <span style="font-size:11px;color:#9AA3B2;font-weight:normal">v22</span></h1><div class="u"><span>${esc(me.name)}·${esc(me.role)}</span><button data-click="exportWeekly">导出报表</button><button data-click="logout">退出</button></div></header>
  <div class="wrap">
    <div class="tabs">
      <button data-click="switchView" data-value="mine">我的任务</button>
      <button data-click="switchView" data-value="all">全部看板</button>
      <button data-click="switchView" data-value="achieve">考核数据</button>
      <button class="on">权限一览</button>
    </div>
    <div id="permBox"><div class="empty">加载中…</div></div>
  </div>
  <div id="modal"></div>`;
  try{
    const r = await data.directory();
    const stages = r.stages || [], users = r.users || [];
    const stageByRole = {};
    stages.forEach(s=>{ (stageByRole[s.role] = stageByRole[s.role] || []).push(s.code + ' ' + s.name); });
    // 某工序可写人员：管理员(全字段) > 主管(该组全字段) > 字段授权者
    const writersOf = (code, role) => users
      .filter(u => u.admin || (u.supervisorRoles||[]).includes(role) || (u.fieldGrants||{})[code])
      .map(u => {
        const src = u.admin ? '管理员' : (u.supervisorRoles||[]).includes(role) ? '主管' : '授权';
        return esc(u.name) + '<i style="font-style:normal;font-size:11px;color:#8A93A6">(' + src + ')</i>';
      }).join('、') || '<span class="none">暂无（仅系统管理员之外无人可写）</span>';
    const fgUsers = users.filter(u => u.admin || (u.supervisorRoles||[]).length || Object.keys(u.fieldGrants||{}).length);
    let html = '';
    html += `<div class="card"><h2 class="sec">① 按工序 · 谁可以写（21 道标准工序）</h2>
      <table class="perm-table"><tr><th style="width:34%">工序</th><th style="width:12%">归属组</th><th>可写人员（括号内为权限来源）</th></tr>` +
      stages.map(s=>`<tr><td><b>${s.code}</b> ${esc(s.name)}</td><td>${esc(s.role)}</td><td>${writersOf(s.code, s.role)}</td></tr>`).join('') +
      `</table></div>`;
    html += `<div class="card"><h2 class="sec">② 按人员 · 写入权限明细（仅列出有写入权限者）</h2>
      <table class="perm-table"><tr><th>姓名</th><th>岗位</th><th>身份</th><th>主管范围（组内工序全字段）</th><th>字段级授权（仅限列出的字段）</th></tr>` +
      fgUsers.map(u=>{
        const sup = (u.supervisorRoles||[]).map(role=>`${esc(role)}：${(stageByRole[role]||[]).map(esc).join('、')}`).join('<br>');
        const fg = Object.entries(u.fieldGrants||{}).map(([code,fs])=>`<b>${code}</b>：${fs.map(f=>FIELD_LABEL[f]||f).join('/')}`).join('<br>');
        const id = u.admin ? '<b style="color:#185FA5">管理员</b>' : (u.canCreateMolds ? '可新增模具' : '<span class="none">—</span>');
        return `<tr><td>${esc(u.name)}</td><td>${esc(u.role)}</td><td>${id}</td><td>${sup||'<span class="none">—</span>'}</td><td>${fg||'<span class="none">—</span>'}</td></tr>`;
      }).join('') +
      `</table>
      <div class="meta" style="margin-top:8px">口径：管理员可写全部工序全部字段；主管对其岗位组内工序不限字段（计划/开始/完成/达成率均可写）；字段级授权者仅可写列出的字段。其余账号均为查看权限（界面输入框置灰）。</div>
    </div>`;
    document.getElementById('permBox').innerHTML = html;
  }catch(e){
    const box = document.getElementById('permBox');
    if(box) box.innerHTML = '<div class="empty">加载失败：' + esc(e.message) + '<br><span style="font-size:12px;color:#8A93A6">请刷新后重试，若仍无法加载请联系管理员</span></div>';
    reportError(e);
  }
}

/* ---------- 计划达成统计（2026-11-24，公司 / 个人 / 工序三维度） ----------
   口径：每道工序按【计划时间】所在月份归集——计划在哪个月就统计到哪个月，
        实际完成落在之后的月份也仍算原月份；完成时间只用于判定按期（≤计划）/ 超期（>计划）。
        ① 公司/月度：S90 试模打样；② 个人：试模打样责任人＝模具分配的模钳工；
        ③ 工序：21 道工序各自统计，用于考核各工作站。 */
const ACH = { year: '', month: '', data: null, openKey: '' };
function isFullDate(s){ return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '').trim()); }
function achCalc(molds){
  const today = todayStr();
  const items = [];
  const stageDefs = {};
  let noPlan = 0, textPlan = 0, doneNoPlan = 0;
  (molds || []).forEach(m => {
    (m.stages || []).forEach(s => {
      if (!stageDefs[s.code]) stageDefs[s.code] = { name: s.name, role: s.role };
      const p = data.originalDate(s, 'planDate').trim(), c = data.originalDate(s, 'completeDate').trim();
      if (s.code === 'S90' && !isFullDate(p)) {
        if (!p && !s.invalidPlan) noPlan++; else textPlan++;
        if (isFullDate(c)) doneNoPlan++;
      }
      if (!isFullDate(p)) return;
      let cls, days = 0;
      if (isFullDate(c)) {
        days = Math.round((new Date(c + 'T00:00:00Z') - new Date(p + 'T00:00:00Z')) / 86400000);
        cls = days <= 0 ? '按期完成' : '超期完成';
      } else {
        cls = p < today ? '未完成·已逾期' : '未完成·未到期';
      }
      items.push({ moldId:m.id, code:m.code, species:m.species, stage:s.code, stageName:s.name, role:s.role,
        person:(m.assignments || {})[s.role] || '', plan:p, complete:isFullDate(c)?c:'', cls, days, month:p.slice(0,7) });
    });
  });
  return { items, stageDefs, noPlan, textPlan, doneNoPlan };
}
function achFilterItems(items){
  return (items || []).filter(it =>
    (!ACH.year || it.month.slice(0,4) === ACH.year) && (!ACH.month || it.month === ACH.month));
}
function achGroup(items, keyFn, labelFn, sortFn){
  const today = todayStr();
  const by = Object.create(null);
  items.forEach(it => {
    const k = keyFn(it);
    const g = by[k] || (by[k] = { key:k, label:labelFn(it), plan:0, ontime:0, late:0, undone:0, overdue:0, items:[] });
    g.plan++;
    if (it.cls === '按期完成') g.ontime++;
    else if (it.cls === '超期完成') g.late++;
    else { g.undone++; if (it.plan < today) g.overdue++; }
    g.items.push(it);
  });
  const rows = Object.values(by);
  rows.forEach(g => {
    g.done = g.ontime + g.late;
    g.ach = g.plan ? Math.round(g.ontime / g.plan * 1000) / 10 : 0;
    g.doneRate = g.plan ? Math.round(g.done / g.plan * 1000) / 10 : 0;
    g.items.sort((a,b) => a.plan.localeCompare(b.plan) || a.code.localeCompare(b.code));
  });
  return sortFn ? rows.sort(sortFn) : rows;
}
function achSumOf(rows){
  const s = { plan:0, ontime:0, late:0, undone:0, overdue:0 };
  rows.forEach(g => { ['plan','ontime','late','undone','overdue'].forEach(k => { s[k] += g[k]; }); });
  s.done = s.ontime + s.late;
  s.ach = s.plan ? Math.round(s.ontime / s.plan * 1000) / 10 : 0;
  s.doneRate = s.plan ? Math.round(s.done / s.plan * 1000) / 10 : 0;
  return s;
}
function achRateStyle(v){ return v >= 80 ? 'ach-ok' : (v < 50 ? 'ach-bad' : ''); }

async function renderAchieve(){
  app.innerHTML = `<header><h1>新模进度平台 <span style="font-size:11px;color:#9AA3B2;font-weight:normal">v22</span></h1><div class="u"><span>${esc(me.name)}·${esc(me.role)}</span><button data-click="exportWeekly">导出报表</button><button data-click="logout">退出</button></div></header>
  <div class="wrap">
    <div class="tabs">
      <button data-click="switchView" data-value="mine">我的任务</button>
      <button data-click="switchView" data-value="all">全部看板</button>
      <button class="on">考核数据</button>
      ${me.admin?`<button data-click="switchView" data-value="perms">权限一览</button>`:''}
    </div>
    <div class="card">
      <h3><span>考核数据板块 · 试模打样计划达成</span><span class="badge" id="achBadge">加载中…</span></h3>
      <div class="meta" style="margin-top:8px;line-height:1.75">
        <b>考核指标：月度试模打样计划达成率</b>（公司级）。统计对象：<b>S90 试模打样</b>（①公司 / ②个人维度）与 <b>21 道工序</b>（③工作站维度），均<b>按「计划时间」所在月份归集</b>——计划在哪个月就统计到哪个月，实际完成跨月仍算原月份。<br>
        判定：完成 ≤ 计划＝<b>按期完成</b>；完成 > 计划＝<b>超期完成</b>；无完成时间＝<b>未完成</b>（计划日已过为「已逾期」）。计划达成率＝按期完成÷计划数；完成率＝完成合计÷计划数。<br>
        ②按人员的责任人取模具责任分配里的<b>模钳工</b>（试模打样归属组）；③按工序逐道统计用于考核各工作站。计划时间空白或文字备注的不纳入，数量见下方注明。
      </div>
      <div style="display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap">
        <select id="achYear" style="width:auto;min-width:120px" data-change="achYearChange"></select>
        <select id="achMonth" style="width:auto;min-width:160px" data-change="achMonthChange"></select>
        <button class="btn" style="padding:7px 12px" data-click="achExport" data-value="month">导出月度</button>
        <button class="btn" style="padding:7px 12px" data-click="achExport" data-value="person">导出人员</button>
        <button class="btn" style="padding:7px 12px" data-click="achExport" data-value="personMonth">导出逐月明细</button>
        <button class="btn" style="padding:7px 12px" data-click="achExport" data-value="stage">导出工序</button>
        <span class="meta" id="achExcluded"></span>
      </div>
    </div>
    <div id="achStats" class="stats"></div>
    <div class="card"><h2 class="sec">① 公司考核 · 按月（试模打样，按计划时间归月）</h2>
      <div style="overflow:auto"><table class="ach-table" id="achTableM"></table></div>
      <div class="meta" style="margin-top:8px">点击月份行展开当月试模打样明细</div></div>
    <div class="card"><h2 class="sec">② 个人考核 · 按人员（试模打样责任人＝模具分配的模钳工）<span id="achScope" style="font-weight:400;font-size:12px;color:var(--mut);margin-left:8px"></span></h2>
      <div style="overflow:auto"><table class="ach-table" id="achTableP"></table></div>
      <div class="meta" style="margin-top:8px">点击人员行展开其经手明细；「（未分配）」＝模具尚未指派模钳工。上方选择月份后，本表即变为该月个人考核数据。</div></div>
    <div class="card"><h2 class="sec">②-B 月度个人考核 · 每月 × 每位钳工</h2>
      <div style="overflow:auto"><table class="ach-table matrix" id="achTablePM"></table></div>
      <div class="meta" style="margin-top:8px">每格＝该钳工当月的<b>计划达成率</b>，下方小字为「按期完成 / 计划数」；「—」＝当月无计划。末列「当月合计」为公司该月数据，末行「各人合计」为全期汇总。可用「导出逐月明细」拿到每月×每人的完整台账。</div></div>
    <div class="card"><h2 class="sec">③ 工作站考核 · 按工序（21 道工序，各自按计划时间归月）</h2>
      <div style="overflow:auto"><table class="ach-table" id="achTableS"></table></div>
      <div class="meta" style="margin-top:8px">点击工序行展开该工序明细；无有效计划时间的模具不计入</div></div>
    <div id="achDetail"></div>
  </div>
  <div id="modal"></div>`;
  try{
    const molds = await data.board();
    if (view !== 'achieve' || !document.getElementById('achYear')) return;
    ACH.data = achCalc(molds);
    const years = [...new Set(ACH.data.items.map(it => it.month.slice(0,4)))].sort();
    const sel = document.getElementById('achYear');
    if(sel) sel.innerHTML = '<option value="">全部年份</option>' + years.map(y => `<option value="${y}" ${ACH.year===y?'selected':''}>${y} 年</option>`).join('');
    achFillMonths();
    achPaint();
  }catch(e){
    const t = document.getElementById('achTableM');
    if(t) t.innerHTML = '<tr><td class="l">加载失败：' + esc(e.message) + '</td></tr>';
    reportError(e);
  }
}
function achFillMonths(){
  const sel = document.getElementById('achMonth');
  if(!sel || !ACH.data) return;
  const months = [...new Set(achFilterItems(ACH.data.items).map(it => it.month))].sort();
  if (ACH.month && months.indexOf(ACH.month) === -1) ACH.month = '';
  sel.innerHTML = '<option value="">全年（各月合并）</option>' + months.map(m => `<option value="${m}" ${ACH.month===m?'selected':''}>${m}</option>`).join('');
}
function achPaint(){
  if(!ACH.data) return;
  const f = achFilterItems(ACH.data.items);
  const s90 = f.filter(it => it.stage === 'S90');
  const mRows = achGroup(s90, it => it.month, it => it.month, (a,b) => a.key.localeCompare(b.key));
  const pRows = achGroup(s90, it => it.person || '（未分配）', it => it.person || '（未分配）',
    (a,b) => b.plan - a.plan || a.ach - b.ach || a.key.localeCompare(b.key));
  const sRowsAll = achGroup(f, it => it.stage, it => it.stage);
  const sRows = STAGE_ROLE_ORDER.map(code => {
    const def = ACH.data.stageDefs[code] || { name: code, role: '' };
    const g = sRowsAll.find(x => x.key === code);
    if (g) { g.label = code + ' ' + def.name; g.role = g.role || def.role; return g; }
    return { key:code, label:code + ' ' + def.name, role:def.role, plan:0, ontime:0, late:0, undone:0, overdue:0, done:0, ach:0, doneRate:0, items:[] };
  });
  const s = achSumOf(mRows);
  const badge = document.getElementById('achBadge');
  if(badge){ badge.className = 'badge' + (s.ach < 60 ? ' bad' : ''); badge.textContent = '试模打样计划达成率 ' + s.ach + '%'; }
  const ex = document.getElementById('achExcluded');
  if(ex) ex.textContent = `有效计划 ${s.plan} 副；另有 ${ACH.data.noPlan} 副计划空白、${ACH.data.textPlan} 副计划栏是文字备注（如「设变…」）未纳入，其中 ${ACH.data.doneNoPlan} 副有完成时间。`;
  const st = document.getElementById('achStats');
  if(st) st.innerHTML = `
    <div class="stat"><b>${s.plan}</b><span>计划试模数</span></div>
    <div class="stat"><b class="ach-ok">${s.ontime}</b><span>按期完成</span></div>
    <div class="stat"><b class="ach-bad">${s.late}</b><span>超期完成</span></div>
    <div class="stat"><b>${s.undone}</b><span>未完成（逾期 ${s.overdue}）</span></div>
    <div class="stat"><b>${s.doneRate}%</b><span>完成率</span></div>`;
  const cell = (g) => `<td>${g.plan}</td><td class="ach-ok">${g.ontime}</td><td class="${g.late?'ach-bad':''}">${g.late}</td><td>${g.undone}${g.overdue?`（${g.overdue}）`:''}</td><td>${g.done}</td><td class="${achRateStyle(g.ach)}"><b>${g.ach}%</b></td><td>${g.doneRate}%</td>`;
  const head = (first, extra) => `<thead><tr><th class="l">${first}</th>${extra||''}<th>计划数</th><th>按期完成</th><th>超期完成</th><th>未完成<br><span style="font-weight:400">其中逾期</span></th><th>完成合计</th><th>计划达成率</th><th>完成率</th></tr></thead>`;
  const sumRow = (s2, extraEmpty) => `<tr class="sum"><td class="l">合计</td>${extraEmpty?'<td></td>':''}${cell(s2)}</tr>`;
  const tm = document.getElementById('achTableM');
  if(tm) tm.innerHTML = head('月份（按计划时间）') + '<tbody>' +
    (mRows.map(g => `<tr class="clk ${ACH.openKey==='m:'+g.key?'on':''}" data-click="achToggle" data-value="m:${esc(g.key)}"><td class="l"><b>${g.key}</b></td>${cell(g)}</tr>`).join('')
      || '<tr><td colspan="8" class="l ach-mut">没有有效计划时间</td></tr>')
    + sumRow(s) + '</tbody>';
  const tp = document.getElementById('achTableP');
  if(tp) tp.innerHTML = head('人员（模钳工）') + '<tbody>' +
    (pRows.map(g => `<tr class="clk ${ACH.openKey==='p:'+g.key?'on':''}" data-click="achToggle" data-value="p:${esc(g.key)}"><td class="l"><b>${esc(g.key)}</b></td>${cell(g)}</tr>`).join('')
      || '<tr><td colspan="8" class="l ach-mut">没有有效计划时间</td></tr>')
    + sumRow(achSumOf(pRows)) + '</tbody>';
  const scope = document.getElementById('achScope');
  if(scope) scope.textContent = ACH.month ? '当前：' + ACH.month + '（单月考核）' : (ACH.year ? '当前：' + ACH.year + ' 年全年汇总' : '当前：全部年份汇总');
  const pm = document.getElementById('achTablePM');
  if(pm){
    const people = pRows.map(g => g.key);
    const months = mRows.map(g => g.key);
    const byKey = {};
    achGroup(s90, it => it.month + '|' + (it.person || '（未分配）'), it => '', null).forEach(g => { byKey[g.key] = g; });
    const monthMap = {}, personMap = Object.create(null);
    mRows.forEach(g => { monthMap[g.key] = g; });
    pRows.forEach(g => { personMap[g.key] = g; });
    let h = '<thead><tr><th class="l">月份（按计划时间）</th>' + people.map(p => `<th>${esc(p)}</th>`).join('') + '<th>当月合计</th></tr></thead><tbody>';
    months.forEach(mo => {
      h += `<tr><td class="l"><b>${mo}</b></td>` + people.map(p => {
        const g = byKey[mo + '|' + p];
        if (!g || !g.plan) return '<td class="ach-mut">—</td>';
        return `<td class="${achRateStyle(g.ach)}" title="${esc(p)} ${mo}：计划 ${g.plan} / 按期 ${g.ontime} / 超期 ${g.late} / 未完成 ${g.undone}"><b>${g.ach}%</b><br><small>${g.ontime}/${g.plan}</small></td>`;
      }).join('') + `<td class="${achRateStyle(monthMap[mo].ach)}"><b>${monthMap[mo].ach}%</b><br><small>${monthMap[mo].ontime}/${monthMap[mo].plan}</small></td></tr>`;
    });
    h += '<tr class="sum"><td class="l">各人合计</td>' + people.map(p => {
      const g = personMap[p];
      return `<td><b>${g.ach}%</b><br><small>${g.ontime}/${g.plan}</small></td>`;
    }).join('') + `<td><b>${s.ach}%</b><br><small>${s.ontime}/${s.plan}</small></td></tr>`;
    if (!months.length) h += '<tr><td class="l ach-mut" colspan="' + (people.length + 2) + '">没有有效计划时间</td></tr>';
    pm.innerHTML = h + '</tbody>';
  }
  const ts = document.getElementById('achTableS');
  if(ts) ts.innerHTML = head('工序（工作站）', '<th>归属组</th>') + '<tbody>' +
    sRows.map(g => `<tr class="${g.plan?'clk':''} ${ACH.openKey==='s:'+g.key?'on':''}" ${g.plan?`data-click="achToggle" data-value="s:${esc(g.key)}"`:''}><td class="l"><b>${esc(g.label)}</b></td><td class="l ach-mut">${esc(g.role||'—')}</td>${cell(g)}</tr>`).join('')
    + sumRow(achSumOf(sRows), true) + '</tbody>';
  const det = document.getElementById('achDetail');
  if(det){
    let items = null, title = '';
    const kind = ACH.openKey.slice(0,2), k = ACH.openKey.slice(2);
    if (ACH.openKey && kind === 'm:') { items = s90.filter(it => it.month === k); title = k + ' · 试模打样明细（' + items.length + ' 副）'; }
    else if (ACH.openKey && kind === 'p:') { items = s90.filter(it => (it.person || '（未分配）') === k); title = k + ' · 试模打样明细（' + items.length + ' 副）'; }
    else if (ACH.openKey && kind === 's:') { items = f.filter(it => it.stage === k); const def = ACH.data.stageDefs[k] || {}; title = k + ' ' + (def.name||'') + ' · 工序明细（' + items.length + ' 条）'; }
    det.innerHTML = !items ? '' : `<div class="card"><h3><span>${esc(title)}</span><button class="btn gray" style="padding:5px 12px;font-size:12px" data-click="achToggle" data-value="${esc(ACH.openKey)}">收起</button></h3>
      <div style="overflow:auto;margin-top:8px"><table class="perm-table"><thead><tr><th>模具编码</th><th>机种</th><th>工序</th><th>责任人</th><th>计划时间</th><th>实际完成</th><th>判定</th><th>超期天数</th></tr></thead><tbody>` +
      items.map(it => `<tr><td class="l"><a href="#" data-click="openMold" data-value="${esc(it.moldId)}">${esc(it.code)}</a></td><td class="l">${esc(it.species)}</td><td class="l">${it.stage} ${esc(it.stageName)}</td><td class="l">${esc(it.person||'—')}</td><td>${it.plan}</td><td>${it.complete || '—'}</td><td class="${it.cls==='按期完成'?'ach-ok':(it.cls==='超期完成'?'ach-bad':'ach-mut')}">${it.cls}</td><td>${it.days>0?it.days+' 天':'—'}</td></tr>`).join('') +
      `</tbody></table></div></div>`;
  }
}
function achToggle(key){ ACH.openKey = ACH.openKey === key ? '' : key; achPaint(); }
function achYearChange(){ ACH.year = document.getElementById('achYear').value; ACH.month = ''; achFillMonths(); achPaint(); }
function achMonthChange(){ ACH.month = document.getElementById('achMonth').value; achPaint(); }
function achExport(kind){
  if(!ACH.data) return;
  const f = achFilterItems(ACH.data.items);
  const s90 = f.filter(it => it.stage === 'S90');
  let rows, name;
  if (kind === 'personMonth') {
    rows = achGroup(s90, it => it.month + '|' + (it.person || '（未分配）'), it => '',
      (a,b) => a.key.localeCompare(b.key));
    name = '逐月个人明细';
  } else if (kind === 'person') {
    rows = achGroup(s90, it => it.person || '（未分配）', it => it.person || '（未分配）',
      (a,b) => b.plan - a.plan || a.ach - b.ach || a.key.localeCompare(b.key));
    name = '按人员';
  } else if (kind === 'stage') {
    const all = achGroup(f, it => it.stage, it => it.stage);
    rows = STAGE_ROLE_ORDER.map(code => {
      const def = ACH.data.stageDefs[code] || { name: code, role: '' };
      const g = all.find(x => x.key === code);
      if (g) { g.label = code + ' ' + def.name; g.role = g.role || def.role; return g; }
      return { key:code, label:code + ' ' + def.name, role:def.role, plan:0, ontime:0, late:0, undone:0, overdue:0, done:0, ach:0, doneRate:0 };
    });
    name = '按工序';
  } else {
    rows = achGroup(s90, it => it.month, it => it.month, (a,b) => a.key.localeCompare(b.key));
    name = '按月';
  }
  const s = achSumOf(rows);
  const q = value => {
    const text = String(value);
    const safe = typeof value === 'string' && /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  };
  let head, line, sumVals;
  if (kind === 'personMonth') {
    head = ['月份（按计划时间）','人员（模钳工）','计划试模数','按期完成','超期完成','未完成','其中逾期','完成合计','计划达成率%','完成率%'];
    line = g => [g.key.split('|')[0], g.key.split('|')[1], g.plan, g.ontime, g.late, g.undone, g.overdue, g.done, g.ach, g.doneRate];
    sumVals = ['合计','', s.plan, s.ontime, s.late, s.undone, s.overdue, s.done, s.ach, s.doneRate];
  } else if (kind === 'stage') {
    head = ['工序（工作站）','归属组','计划数','按期完成','超期完成','未完成','其中逾期','完成合计','计划达成率%','完成率%'];
    line = g => [g.label, g.role||'', g.plan, g.ontime, g.late, g.undone, g.overdue, g.done, g.ach, g.doneRate];
    sumVals = ['合计','', s.plan, s.ontime, s.late, s.undone, s.overdue, s.done, s.ach, s.doneRate];
  } else {
    head = [kind === 'person' ? '人员（模钳工）' : '月份（按计划时间）','计划试模数','按期完成','超期完成','未完成','其中逾期','完成合计','计划达成率%','完成率%'];
    line = g => [g.label, g.plan, g.ontime, g.late, g.undone, g.overdue, g.done, g.ach, g.doneRate];
    sumVals = ['合计', s.plan, s.ontime, s.late, s.undone, s.overdue, s.done, s.ach, s.doneRate];
  }
  const lines = [head.map(q).join(',')].concat(rows.map(g => line(g).map(q).join(',')));
  lines.push(sumVals.map(q).join(','));
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type:'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '试模打样计划达成-' + name + '-' + (ACH.month || ACH.year || '全部') + '-' + todayStr() + '.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('已导出' + name + '统计表 CSV');
}

let allMolds = [];
const filters = { q: '', sp: '', st: '' };

async function loadList(){
  try{
    const panel = document.getElementById('list');
    const molds = await data.board(view === 'mine');
    if (!panel?.isConnected) return;
    allMolds = molds;
    const sel = document.getElementById('sp');
    if(sel){
      const species = [...new Set(allMolds.map(m=>m.species).filter(Boolean))].sort();
      sel.innerHTML = '<option value="">全部机种</option>' + species.map(s=>`<option value="${esc(s)}" ${filters.sp===s?'selected':''}>${esc(s)}</option>`).join('');
    }
    renderList();
  }catch(e){ reportError(e); }
}

function renderList(){
  const q = filters.q.trim().toLowerCase();
  const list = allMolds.filter(m=>{
    if(filters.st && m.status!==filters.st) return false;
    if(filters.sp && m.species!==filters.sp) return false;
    if(!q) return true;
    const hay = [m.species, m.code, m.partNo, m.productName, m.remark, m.category, (m.products||[]).join(' '),
      Object.values(m.assignments||{}).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q) > -1;
  });
  const total = list.length;
  const delayed = list.reduce((a,m)=>a+m.delayedCount,0);
  const avg = total? Math.round(list.reduce((a,m)=>a+m.progress,0)/total) : 0;
  const statsEl = document.getElementById('stats');
  if(statsEl) statsEl.innerHTML = `
      <div class="stat"><b>${total}</b><span>${view==='mine'?'我的模具':'模具数'}</span></div>
      <div class="stat"><b style="color:${delayed?'#A32D2D':'#0F6E56'}">${delayed}</b><span>延期工序</span></div>
      <div class="stat"><b>${avg}%</b><span>平均达成率</span></div>`;
  const cnt = document.getElementById('countline');
  if(cnt) cnt.textContent = (q||filters.sp||filters.st) ? `筛选出 ${total} 副（共 ${allMolds.length} 副）` : `共 ${allMolds.length} 副模具`;
  const box = document.getElementById('list');
  if(!box) return;
  if(!list.length){ box.innerHTML='<div class="empty">没有匹配的模具，换个机种号或关键词试试</div>'; return; }
  box.innerHTML = list.map(m=>{
    const owners = Object.entries(m.assignments).filter(([,v])=>v).map(([k,v])=>k+':'+v).join(' · ');
    const statusText = m.status || '进行中';
    const badge = m.delayedCount
      ? '<span class="badge bad">延期 ' + m.delayedCount + '</span>'
      : (m.progress >= 100
          ? '<span class="badge">已完成</span>'
          : '<span class="badge warn">' + esc(statusText) + '</span>');
    return '<div class="card" data-click="openMold" data-value="' + esc(m.id) + '">'
        + '<h3><span>' + esc(m.code) + '（' + esc(m.species) + '）</span>' + badge + '</h3>'
        + '<div class="meta">' + esc(m.category) + ' · 料号 ' + (esc(m.partNo) || '—') + (m.productName ? ' · 品名 ' + esc(m.productName) : '') + (m.remark ? ' · 备注: ' + esc(m.remark) : '') + '</div>'
        + '<div class="meta">' + (esc(owners) || '未分配责任') + '</div>'
        + '<div class="prog-bar"><i style="width:' + m.progress + '%"></i></div>'
        + '<div class="meta">完成 ' + m.doneCount + '/' + m.stages.length + ' · 达成率 ' + m.progress + '%</div>'
        + '</div>';
  }).join('');
}

function onFilter(){
  filters.q = document.getElementById('q').value;
  filters.sp = document.getElementById('sp').value;
  filters.st = document.getElementById('st').value;
  renderList();
}

/* ---------- 模具详情 ---------- */
async function openMold(id){
  try{
    const m = await data.getMold(id);
    activeMold = m;
    const today = todayStr();
    const mySup = me.supervisorRoles || [];
    const myFG = me.fieldGrants || {};
    const rows = STAGE_ROLE_ORDER.map(code=>{
      const s = m.stages.find(x=>x.code===code); if(!s) return '';
      const delayed = data.isOriginalStageDelayed(s, today);
      const ed = s.writableFields.length > 0;
      const cf = (field) => s.writableFields.includes(field);
      return `<div class="stage-row">
        <div class="stage-head"><span>${s.code} ${esc(s.name)}${TWO_TIME[code]?'（计划-完成）':'（计划-开始-完成）'}</span><span class="who">${s.role}·${esc(m.assignments[s.role]||'未分配')} ${s.updatedBy?('· 更新:'+esc(s.updatedBy)):''}</span></div>
        <div class="stage-inputs">
          <span class="fld"><input type="date" id="p_${code}" value="${s.planDate}" ${cf('planDate')?'':'disabled'} title="计划时间"><em>计划</em></span>
          ${TWO_TIME[code]?'':`<span class="fld"><input type="date" id="s_${code}" value="${s.startDate}" ${cf('startDate')?'':'disabled'} title="开始时间"><em>开始</em></span>`}
          <span class="fld"><input type="date" id="c_${code}" value="${s.completeDate}" ${cf('completeDate')?'':'disabled'} title="实际完成时间"><em>完成</em></span>
          <span class="fld pf"><input type="number" min="0" max="100" id="g_${code}" value="${s.progress}" ${cf('progress')?'':'disabled'} title="达成率%"><em>达成率%</em></span>
          ${ed?`<button class="btn" style="padding:6px 12px;font-size:13px;align-self:center" data-click="saveStage" data-value="${esc(id)}" data-extra="${esc(code)}">保存</button>`:''}
        </div>
        ${delayed?'<div class="dl">⚠ 已延期：计划 '+esc(data.originalDate(s, 'planDate'))+' 逾期未完成</div>':''}
        <span class="saved" id="ok_${code}"></span>
      </div>`;
    }).join('');
    const readOnly = !me.admin && mySup.length === 0 && Object.keys(myFG).length === 0;
    const infoRows = me.admin ? `
      <div class="grid2">
        <div class="field"><label>机种</label><input id="e_species" value="${esc(m.species)}"></div>
        <div class="field"><label>类别</label><input id="e_category" value="${esc(m.category)}"></div>
        <div class="field"><label>料号</label><input id="e_partNo" value="${esc(m.partNo)}"></div>
        <div class="field"><label>成型料</label><input id="e_material" value="${esc(m.material)}"></div>
        <div class="field"><label>品名</label><input id="e_pn" value="${esc(m.productName)}"></div>
        <div class="field" style="grid-column:1/-1"><label>备注</label><textarea id="e_remark" rows="3">${esc(m.remark)}</textarea></div>
        <div class="field"><label>状态</label><select id="e_status">${['在制','已交付','封存','报废'].map(x=>`<option ${m.status===x?'selected':''}>${x}</option>`).join('')}</select></div>
        <div class="field"><label>开发</label><input id="e_a1" value="${esc(m.assignments['开发'])}"></div>
        <div class="field"><label>模设计</label><input id="e_a2" value="${esc(m.assignments['模设计'])}"></div>
        <div class="field"><label>模编程</label><input id="e_a3" value="${esc(m.assignments['模编程'])}"></div>
        <div class="field"><label>模钳工</label><input id="e_a4" value="${esc(m.assignments['模钳工'])}"></div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn" data-click="saveMoldInfo" data-value="${esc(id)}">保存模具信息</button>
        <button class="btn gray" data-click="delMold" data-value="${esc(id)}">删除模具</button>
      </div>` : '';
    app.innerHTML = `<header><h1>${esc(m.code)}</h1><div class="u"><button data-click="render">返回</button></div></header>
    <div class="wrap">
      ${readOnly?'<div class="ro">👁 你当前是查看权限，工序时间由主管填写</div>':''}
      <div class="card">
        <h3><span>${esc(m.species)} · ${esc(m.category)}</span>${m.delayedCount?`<span class="badge bad">延期 ${m.delayedCount}</span>`:'<span class="badge">进度正常</span>'}</h3>
        <div class="meta">料号 ${esc(m.partNo)||'—'} · 成型料 ${esc(m.material)||'—'} ${m.productName?'· 品名 '+esc(m.productName):''}${m.remark?' · 备注: '+esc(m.remark):''} · 状态 ${esc(m.status)}${m.products&&m.products.length?' · 部件: '+esc(m.products.join('、')):''}</div>
        <div class="meta">责任：开发 ${esc(m.assignments['开发']||'—')} · 模设计 ${esc(m.assignments['模设计']||'—')} · 模编程 ${esc(m.assignments['模编程']||'—')} · 模钳工 ${esc(m.assignments['模钳工']||'—')}</div>
        <div class="prog-bar"><i style="width:${m.progress}%"></i></div>
        <div class="meta">整体达成率 ${m.progress}%</div>
      </div>
      <div class="card">
        <div class="meta legend">填写口径：各工序依次为 <b>计划时间 → 开始时间 → 实际完成时间 → 达成率%</b>；标题带（计划-完成）的工序（S10/S20/S21/S30/S35/S36）只需 计划 / 实际完成 两项</div>
        ${rows}
      </div>
      ${me.admin?`<div class="card"><h2 class="sec">模具信息（管理员）</h2>${infoRows}</div>`:''}
    </div>`;
  }catch(e){ reportError(e); }
}
async function saveStage(id, code){
  const mold = activeMold;
  if (mold?.id !== id || savingStage) return;
  const stage = mold.stages.find((item) => item.code === code);
  if (!stage) return;
  const body = {};
  for (const [field, prefix] of Object.entries({ planDate:'p', startDate:'s', completeDate:'c', progress:'g' })) {
    const input = document.getElementById(prefix + '_' + code);
    if (!input || input.disabled) continue;
    body[field] = field === 'progress' ? Math.round(Number(input.value || 0)) : input.value;
  }
  if (body.startDate === '' && body.completeDate && body.completeDate !== stage.completeDate) {
    body.startDate = body.completeDate;
  }
  savingStage = true;
  try {
    if (!await data.saveStage(mold, code, body)) return toast('内容无变化');
    const marker = activeMold === mold && document.getElementById('ok_' + code);
    if (marker) marker.textContent = '✓ 已保存 ' + new Date().toLocaleTimeString('zh-CN');
    const start = document.getElementById('s_' + code);
    if (marker && start && body.startDate) start.value = body.startDate;
    toast('已保存 ' + code);
  } finally { savingStage = false; }
}
async function saveMoldInfo(id){
  if (activeMold?.id !== id) return;
  const saved = await data.saveMold(activeMold, {
    species:v('e_species'),category:v('e_category'),partNo:v('e_partNo'),material:v('e_material'),
    productName:v('e_pn'),remark:v('e_remark'),status:v('e_status'),
    assignments:{'开发':v('e_a1'),'模设计':v('e_a2'),'模编程':v('e_a3'),'模钳工':v('e_a4')},
  });
  toast(saved ? '已保存' : '内容无变化');
  if (saved) await openMold(id);
}
async function delMold(id){
  if (activeMold?.id !== id || !confirm('确认删除该模具及其全部进度记录？此操作不可恢复。')) return;
  await data.removeMold(activeMold);
  toast('已删除');
  render();
}

/* ---------- 新增模具 ---------- */
async function showNewMold(){
  const people = await session.userOptions();
  const sel = (id,label)=>{
    const opts = ['<option value="">未分配</option>'].concat(people.sort(data.sourcePosition)
      .filter(x=>(x.legacyRole ?? x.roles[0]) === label).map(x=>`<option>${esc(x.displayName)}</option>`));
    return `<div class="field"><label>${label}</label><select id="n_${id}">${opts.join('')}</select></div>`;
  };
  app.innerHTML = `<header><h1>新增模具</h1><div class="u"><button data-click="render">返回</button></div></header>
  <div class="wrap"><div class="card">
    <div class="grid2">
      <div class="field"><label>机种 *</label><input id="n_species"></div>
      <div class="field"><label>财产编号 *</label><input id="n_code" placeholder="M-机种-类型-序号"></div>
      <div class="field"><label>类别</label><select id="n_category"><option>注塑</option><option>压铸</option><option>冲压</option><option>其他</option></select></div>
      <div class="field"><label>料号</label><input id="n_partNo"></div>
      <div class="field"><label>成型料</label><input id="n_material"></div>
      <div class="field"><label>品名</label><input id="n_pn"></div>
      <div class="field" style="grid-column:1/-1"><label>备注</label><textarea id="n_remark" rows="3" placeholder="可填写较长说明，自动换行"></textarea></div>
    </div>
    <h2 class="sec">责任分配（按工序自动匹配填报人）</h2>
    <div class="grid2">
      ${sel('a1','开发')}${sel('a2','模设计')}${sel('a3','模编程')}${sel('a4','模钳工')}
    </div>
    <button class="btn full" data-click="createMold">创建模具（自动生成 21 道标准工序）</button>
  </div></div>`;
}
async function createMold(){
  await data.createMold({
    code:v('n_code'),species:v('n_species'),category:v('n_category'),partNo:v('n_partNo'),
    material:v('n_material'),productName:v('n_pn'),remark:v('n_remark'),
    assignments:{'开发':v('n_a1'),'模设计':v('n_a2'),'模编程':v('n_a3'),'模钳工':v('n_a4')},
  });
  toast('创建成功');
  switchView('all');
}

function switchView(next){ view = next; render(); }

bindActions(app, {
  logout, switchView, exportWeekly, onFilter, render, showNewMold, createMold,
  achYearChange, achMonthChange, achExport, achToggle, openMold, saveStage, saveMoldInfo, delMold,
}, reportError);

async function init(){
  try { me = await session.restoreSession(); } catch (error) { reportError(error); }
  render();
}

void init();
