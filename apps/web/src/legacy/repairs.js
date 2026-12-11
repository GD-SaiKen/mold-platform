import './repairs.css'
import * as session from './client'
import { createAuthView } from './auth-view'
import * as data from './repair-data'
import { escapeHtml as esc, inputValue as v, bindActions } from './presentation'
import { RequestError } from '@/utils/request'

const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
let me = null;
let activeRepair = null;
let listRequest = 0;
let view = 'mine';
let listState = { items: [], total: 0, limit: 60 };
const filters = { q: '', status: '', type: '', repairer: '' };
let meta = { abnormalTypes: [], statuses: [], team: [], site: '赛肯' };
let peopleNames = [];
let metadataRequest;

function toast(m){ toastEl.textContent = m; toastEl.classList.add('show'); setTimeout(()=>toastEl.classList.remove('show'), 2400); }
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
  metadataRequest = undefined;
  render();
}

const authView = createAuthView(app, {
  title: '旧模维修 · 台账与填报',
  usernameHint: '姓名（如：杨洪飞）',
  loginHint: '与新模进度平台同一账号 · 初始密码 123456',
  passwordHint: '新密码（至少 8 位）',
  onUser(user){ me = user; render(); },
  onError: reportError,
  toast,
});

/* ---------- 主界面 ---------- */
async function render(){
  activeRepair = null;
  if (authView(me)) return;
  const roleTag = me.admin ? '管理员' : me.repairLeader ? '模房主管' : me.repairTeam ? '维修组' : '报修/查看';
  app.innerHTML = `<header>
      <h1>旧模维修台账<small>${esc(meta.site)} · ${esc(roleTag)}</small></h1>
      <div class="u"><span>${esc(me.name)}</span><a href="/" style="color:#fff;text-decoration:none;background:rgba(255,255,255,.16);padding:5px 11px;border-radius:6px">新模平台</a><button data-click="logout">退出</button></div>
    </header>
    <div class="wrap">
      <div class="tabs">
        <button class="${view==='mine'?'on':''}" data-click="switchView" data-value="mine">我的待办</button>
        <button class="${view==='all'?'on':''}" data-click="switchView" data-value="all">全部台账</button>
        <button class="${view==='mold'?'on':''}" data-click="switchView" data-value="mold">模具履历</button>
        <button class="${view==='stats'?'on':''}" data-click="switchView" data-value="stats">数据看板</button>
      </div>
      <div id="body"><div class="empty">加载中…</div></div>
    </div>`;
  if(view==='stats') return renderStats();
  if(view==='mold') return renderMolds();
  await loadList(true);
}

function switchView(x){ view = x; render(); }

async function loadMeta(){
  if (!metadataRequest) {
    metadataRequest = data.metadata().catch((error) => {
      metadataRequest = undefined;
      throw error;
    });
  }
  const result = await metadataRequest;
  meta = { ...meta, ...result };
  peopleNames = result.people.map((person) => person.displayName);
}

async function loadList(reset){
  const request = ++listRequest;
  const panel = document.getElementById('body');
  try {
    await loadMeta();
    if (!panel?.isConnected || request !== listRequest) return;
    const result = await data.list(me, { ...filters, scope: view === 'mine' ? 'mine' : 'all',
      limit: listState.limit, offset: reset ? 0 : listState.items.length });
    if (!panel.isConnected || request !== listRequest) return;
    listState.items = reset ? result.repairs : listState.items.concat(result.repairs);
    listState.total = result.total;
    renderListBody();
  } catch (error) { reportError(error); }
}

function statusBadge(s){
  const cls = s==='已结案' ? '' : s==='待返修' ? 'bad' : (s==='已接单'||s==='维修中') ? 'info' : 'warn';
  return `<span class="badge ${cls}">${esc(s)}</span>`;
}

function renderListBody(){
  const box = document.getElementById('body');
  if(!box) return;
  const items = listState.items;
  const open = items.filter(x=>x.status!=='已结案' && x.status!=='待返修').length;
  const overdue = items.filter(x=>x.status!=='已结案' && (x.sla.overdueReply || x.sla.overdueClose)).length;
  const mineTodo = items.filter(x=>x.perms && x.perms.length).length;
  const head = `<div class="stats">
      <div class="stat"><b>${listState.total}</b><span>${view==='mine'?'我的待办':'筛选结果'}</span></div>
      <div class="stat"><b>${open}</b><span>未闭环</span></div>
      <div class="stat"><b style="color:${overdue?'#A32D2D':'#0F6E56'}">${overdue}</b><span>超期</span></div>
      <div class="stat"><b>${mineTodo}</b><span>我可填报</span></div>
    </div>
    <div class="searchbar">
      <input type="search" id="q" placeholder="单号 / 品号 / 品名 / 问题" value="${esc(filters.q)}">
      <select id="fst">
        <option value="">全部状态</option>
        <option value="待接单,已接单,维修中" ${filters.status==='待接单,已接单,维修中'?'selected':''}>维修中(未到车间)</option>
        <option value="待试模" ${filters.status==='待试模'?'selected':''}>待试模</option>
        <option value="待确认,待判定" ${filters.status==='待确认,待判定'?'selected':''}>待确认</option>
        <option value="已结案" ${filters.status==='已结案'?'selected':''}>已结案</option>
        <option value="待返修" ${filters.status==='待返修'?'selected':''}>待返修(NG)</option>
      </select>
      <select id="fty"><option value="">全部异常</option>${meta.abnormalTypes.map(t=>`<option ${filters.type===t?'selected':''}>${esc(t)}</option>`).join('')}</select>
      <select id="fre"><option value="">全部维修人</option><option ${filters.repairer==='未派单'?'selected':''}>未派单</option>${meta.team.map(n=>`<option ${filters.repairer===n?'selected':''}>${esc(n)}</option>`).join('')}</select>
      <button class="btn line" style="flex:0 0 auto" data-click="applyFilter">筛选</button>
    </div>
    <div class="result-line">${view==='mine'?'只显示当前节点轮到你的单':'共 '+listState.total+' 张修模单'}${filters.q||filters.status||filters.type||filters.repairer?' · 已按条件过滤':''}</div>
    <button class="btn full" style="margin-bottom:10px" data-click="showNewRepair">＋ 新开修模单</button>`;
  let cards = '';
  if(!items.length){
    cards = `<div class="empty">${view==='mine'?'当前没有轮到你填写的单':'没有匹配的修模单'}</div>`;
  } else {
    cards = items.map(x=>{
      const dl = x.sla.overdueReply ? `<span class="badge bad">超2天未回复</span>`
        : x.sla.overdueClose ? `<span class="badge bad">超企划日期</span>`
        : x.priority==='特急' ? `<span class="badge warn">特急</span>` : '';
      const who = [x.repairer?('维修 '+x.repairer):'未派单', x.reporter?('报修 '+x.reporter):''].filter(Boolean).join(' · ');
      return `<div class="card" data-click="openRepair" data-value="${esc(x.id)}">
        <h3><span>${esc(x.no)} ${x.priority==='特急'?'<span class="badge warn">特急</span>':''}</span>
          <span style="display:flex;gap:6px;align-items:center">${dl}${statusBadge(x.status)}</span></h3>
        <div class="meta">${esc(x.partName||'—')} · 品号 ${esc(x.partNo||'—')}${x.abnormalType?' · '+esc(x.abnormalType):''}</div>
        <div class="meta">开单 ${esc(x.openDate||'—')}${x.reqDate?' · 企划要求 '+esc(x.reqDate):''} · ${esc(who||'—')}</div>
        <div class="meta" style="color:#3B4A5F">${esc((x.defect||'').slice(0,60))}${(x.defect||'').length>60?'…':''}</div>
        ${x.perms && x.perms.length ? `<div class="meta ok">✎ 你可以填写：${x.perms.length} 个字段（${esc(x.myRole)}）</div>` : ''}
      </div>`;
    }).join('');
    if(listState.items.length < listState.total){
      cards += `<button class="btn line full" data-click="loadMore">加载更多（已显示 ${listState.items.length}/${listState.total}）</button>`;
    }
  }
  box.innerHTML = head + cards;
  const q = document.getElementById('q');
  if(q) q.onkeydown = (e)=>{ if(e.key==='Enter') applyFilter(); };
}
function applyFilter(){
  filters.q = v('q'); filters.status = v('fst'); filters.type = v('fty'); filters.repairer = v('fre');
  loadList(true);
}
function loadMore(){ loadList(false); }

/* ---------- 看板 ---------- */
let statsPeriod = 'year';
let sumGran = 'month';
const SUM_LABEL = { day: '按日', week: '按周', month: '按月', year: '按年' };
const SUM_LIMIT = { day: 14, week: 12, month: 12, year: 5 };
const PERIOD_LABEL = { month: '本月', '30d': '近30天', year: '今年', all: '全部' };
function pctText(o){ return (o && o.rate!==null && o.rate!==undefined) ? o.rate+'%' : '—'; }
function rateColor(v, good){
  if(v===null||v===undefined) return '#888780';
  return v>=good ? '#0F6E56' : v>=good-15 ? '#854F0B' : '#A32D2D';
}
async function renderStats(){
  const box = document.getElementById('body');
  try{
    const { stats: s, summary: sum } = await data.dashboard(statsPeriod, sumGran, SUM_LIMIT[sumGran]);
    if (!box?.isConnected) return;
    const m = s.metrics;
    const maxTrend = Math.max(1, ...Object.values(s.trend));
    const maxType = Math.max(1, ...Object.values(s.byType));
    const bars = (obj, max, color) => Object.entries(obj).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([k,n])=>
      `<div class="bar"><span class="lab" title="${esc(k)}">${esc(k)}</span><span class="track"><i style="width:${Math.round(n/max*100)}%;background:${color}"></i></span><span class="val">${n}</span></div>`).join('');
    const days = Object.keys(s.trend);
    const perRow = s.byRepairer.map(p=>`<tr>
        <td>${esc(p.name)}</td>
        <td>${p.orders}</td>
        <td class="${p.open?'bad':''}">${p.open}</td>
        <td>${pctText(p.reply)}<span class="den">${p.reply.num}/${p.reply.den}</span></td>
        <td>${pctText(p.plan)}<span class="den">${p.plan.num}/${p.plan.den}</span></td>
        <td>${pctText(p.firstPass)}<span class="den">${p.firstPass.num}/${p.firstPass.den}</span></td>
      </tr>`).join('');
    const monthRow = s.byMonth.map(x=>`<tr><td>${x.month}</td><td>${x.orders}</td>
        <td>${pctText(x.reply)}</td><td>${pctText(x.plan)}</td><td>${pctText(x.firstPass)}</td></tr>`).join('');
    const sumRows = sum.buckets.map(x=>`<tr>
        <td>${esc(x.label)}</td><td>${x.orders}</td><td>${x.judged}</td><td class="${x.open?'bad':''}">${x.open}</td>
        <td>${pctText(x.reply)}<span class="den">${x.reply.num}/${x.reply.den}</span></td>
        <td>${pctText(x.plan)}<span class="den">${x.plan.num}/${x.plan.den}</span></td>
        <td>${pctText(x.firstPass)}<span class="den">${x.firstPass.num}/${x.firstPass.den}</span></td>
        <td>${x.avgCycleDays===null?'—':x.avgCycleDays}</td>
      </tr>`).join('');
    const st2 = sum.totals;
    const sumFoot = `<tr class="sum-total"><td>合计 ${sum.bucketCount} 期</td><td>${st2.orders}</td><td>${st2.judged}</td><td>${st2.open}</td>
        <td>${pctText(st2.reply)}<span class="den">${st2.reply.num}/${st2.reply.den}</span></td>
        <td>${pctText(st2.plan)}<span class="den">${st2.plan.num}/${st2.plan.den}</span></td>
        <td>${pctText(st2.firstPass)}<span class="den">${st2.firstPass.num}/${st2.firstPass.den}</span></td>
        <td>${st2.avgCycleDays===null?'—':st2.avgCycleDays}</td></tr>`;
    box.innerHTML = `
      <div class="tabs" style="margin-top:0">
        ${['month','30d','year','all'].map(k=>`<button class="${statsPeriod===k?'on':''}" style="font-size:13px;padding:8px" data-click="setPeriod" data-value="${k}">${PERIOD_LABEL[k]}</button>`).join('')}
      </div>
      <div class="card">
        <h2 class="sec">三大达成率 · ${s.from?('开单 ≥ '+s.from):'全部单据'}（${s.periodOrders} 单）</h2>
        <div class="rate3">
          <div class="rate-box"><b style="color:${rateColor(m.plan.rate,90)}">${pctText(m.plan)}</b><span>计划达成率</span><em>实际完成≤企划 ${m.plan.num}/${m.plan.den}</em></div>
          <div class="rate-box"><b style="color:${rateColor(m.firstPass.rate,85)}">${pctText(m.firstPass)}</b><span>一次通过率</span><em>模具首修即OK ${m.firstPass.num}/${m.firstPass.den}</em></div>
          <div class="rate-box"><b style="color:${rateColor(m.reply.rate,80)}">${pctText(m.reply)}</b><span>制工回复及时率</span><em>开单≤2天回复 ${m.reply.num}/${m.reply.den}</em></div>
        </div>
        <div class="meta" style="margin-top:10px">制工回复中位 <b>${m.reply.medianDays===null?'—':m.reply.medianDays+' 天'}</b> · 模房承诺达成率 ${pctText(m.promise)}（承诺≤企划 ${m.promise.num}/${m.promise.den}）· 整体OK率 ${pctText({rate:m.okRate})}</div>
      </div>
      <div class="stats">
        <div class="stat"><b>${m.orders}</b><span>期间开单</span></div>
        <div class="stat"><b style="color:${m.open?'#A32D2D':'#0F6E56'}">${m.open}</b><span>未闭环</span></div>
        <div class="stat"><b>${m.judged}</b><span>已判定</span></div>
        <div class="stat"><b>${m.avgCycleDays===null?'—':m.avgCycleDays}</b><span>平均回复天数</span></div>
      </div>
      <div class="card">
        <h2 class="sec">汇总 · 可切 日 / 周 / 月 / 年</h2>
        <div class="tabs" style="margin:0 0 8px">
          ${['day','week','month','year'].map(k=>`<button class="${sumGran===k?'on':''}" style="font-size:12px;padding:7px" data-click="setGranularity" data-value="${k}">${SUM_LABEL[k]}</button>`).join('')}
        </div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>期间</th><th>开单</th><th>判定</th><th>未闭环</th><th>回复及时</th><th>计划达成</th><th>一次通过</th><th>回复天</th></tr></thead>
          <tbody>${sumRows||'<tr><td colspan="8">暂无数据</td></tr>'}${sumFoot}</tbody>
        </table></div>
        <div class="meta">按开单日期归集；周为 ISO 周（周一起）；回复天为开单→首次回复的平均天数。</div>
      </div>
      <div class="card">
        <h2 class="sec">按维修人（期间内，责任到人）</h2>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>维修人</th><th>单量</th><th>未闭环</th><th>回复及时</th><th>计划达成</th><th>一次通过</th></tr></thead>
          <tbody>${perRow||'<tr><td colspan="6">暂无数据</td></tr>'}</tbody>
        </table></div>
        <div class="meta">比率下方小字为 分子/分母；样本少于 10 单时仅供参考。</div>
      </div>
      <div class="card">
        <h2 class="sec">月度趋势（最近 6 个月）</h2>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>月份</th><th>开单</th><th>回复及时</th><th>计划达成</th><th>一次通过</th></tr></thead>
          <tbody>${monthRow}</tbody>
        </table></div>
      </div>
      <div class="card"><h2 class="sec">状态分布（全量）</h2>${bars(s.byStatus, Math.max(1,...Object.values(s.byStatus)), '#185FA5')}</div>
      <div class="card"><h2 class="sec">异常分类分布（全量）</h2>${bars(s.byType, maxType, '#0F6E56')}</div>
      <div class="card">
        <h2 class="sec">近 14 天开单量</h2>
        <div class="trend">${days.map(d=>`<i class="${s.trend[d]===maxTrend&&maxTrend>0?'hi':''}" style="height:${Math.max(2,Math.round(s.trend[d]/maxTrend*100))}%" title="${d}: ${s.trend[d]} 张"></i>`).join('')}</div>
        <div class="trend-lbl"><span>${days[0]}</span><span>${days[days.length-1]}</span></div>
      </div>
      <div class="meta" style="text-align:center;padding:4px 0 16px">数据来源：仅「2026年注塑修模」明细表 ${s.total} 条单据，全部按原始日期实时计算；原「模房回复时间及时率」手工表未纳入。</div>`;
  }catch(e){ reportError(e); if (box?.isConnected) box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

/* ---------- 模具履历 ---------- */
let moldQuery = '', moldOnlyOpen = false;
async function renderMolds(){
  const box = document.getElementById('body');
  try{
    const r = await data.moldHistory(moldQuery, moldOnlyOpen);
    if (!box?.isConnected) return;
    const cards = r.molds.map(g=>`<div class="card" data-click="openMoldHistory" data-value="${esc(g.moldNo)}">
      <h3><span>${esc(g.moldNo)}</span>${g.open?`<span class="badge bad">未闭环 ${g.open}</span>`:`<span class="badge">已结案</span>`}</h3>
      <div class="meta">${esc(g.partName||'—')} · 品号 ${esc(g.partNo||'—')} · 累计维修 ${g.orders} 次${g.ng?` · NG ${g.ng} 次`:''}</div>
      <div class="meta">最近开单 ${esc(g.lastOpen||'—')} · ${esc(g.lastStatus)} · 维修人 ${esc((g.repairers||[]).join('、')||'—')}</div>
    </div>`).join('');
    box.innerHTML = `
      <div class="searchbar">
        <input id="mq" placeholder="模具号 / 品号 / 品名" value="${esc(moldQuery)}">
        <button class="btn line" style="flex:0 0 auto" data-click="findMolds">查询</button>
        <button class="btn ${moldOnlyOpen?'':'line'}" style="flex:0 0 auto" data-click="toggleOpen">只看未闭环</button>
      </div>
      <div class="result-line">共 ${r.total} 副模具（按未闭环数、最近开单排序，最多显示 200 副）</div>
      ${cards||'<div class="empty">没有匹配的模具</div>'}`;
    const el = document.getElementById('mq');
    if(el) el.onkeydown = e=>{ if(e.key==='Enter'){ moldQuery=v('mq'); renderMolds(); } };
  }catch(e){ reportError(e); if (box?.isConnected) box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
async function openMoldHistory(moldNo){
  try{
    const r = await data.list(me, { moldNo, limit: 100 });
    const rows = r.repairs.slice().sort((a,b)=>(b.openDate||'').localeCompare(a.openDate||'')).map(x=>`<div class="card" data-click="openRepair" data-value="${esc(x.id)}">
      <h3><span>${esc(x.no)}</span>${statusBadge(x.status)}</h3>
      <div class="meta">开单 ${esc(x.openDate||'—')} · 维修 ${esc(x.repairer||'未派单')} · ${esc(x.abnormalType||'—')}${x.result?' · 试模 '+esc(x.result):''}</div>
      <div class="meta" style="color:#3B4A5F">${esc((x.defect||'').slice(0,60))}</div>
    </div>`).join('');
    app.innerHTML = `<header><h1>${esc(moldNo)}<small>维修履历</small></h1><div class="u"><button data-click="switchView" data-value="mold">返回</button></div></header>
      <div class="wrap">
        <div class="card"><h2 class="sec">累计 ${r.total} 次维修</h2><div class="meta">同一副模的每张单按开单日期倒排；点开可填报或查看变更记录。</div></div>
        ${rows||'<div class="empty">无记录</div>'}
      </div>`;
  }catch(e){ reportError(e); }
}

/* ---------- 详情 / 填报 ---------- */
async function openRepair(id){
  try{
    await loadMeta();
    const r = await data.getRepair(id, me);
    const x = activeRepair = r.repair;
    const can = f => (x.perms||[]).includes(f);
    const dIn = (f,label,ph) => `<div class="field"><label>${label}${can(f)?'':' <span style="color:#B9B7AD">（无权限）</span>'}</label>
      <input type="date" id="f_${f}" value="${esc(x[f]||'')}" ${can(f)?'':'disabled'}></div>`;
    const tIn = (f,label) => `<div class="field"><label>${label}${can(f)?'':' <span style="color:#B9B7AD">（无权限）</span>'}</label>
      <input id="f_${f}" value="${esc(x[f]||'')}" ${can(f)?'':'disabled'}></div>`;
    const selAb = `<div class="field"><label>异常分类</label><select id="f_abnormalType" ${can('abnormalType')?'':'disabled'}>
        <option value="">待补</option>${meta.abnormalTypes.map(t=>`<option ${x.abnormalType===t?'selected':''}>${esc(t)}</option>`).join('')}</select></div>`;
    const selPri = `<div class="field"><label>优先级</label><select id="f_priority" ${can('priority')?'':'disabled'}>
        ${['普通','特急'].map(t=>`<option ${x.priority===t?'selected':''}>${t}</option>`).join('')}</select></div>`;
    const selRep = `<div class="field"><label>维修人</label><select id="f_repairer" ${can('repairer')?'':'disabled'}>
        <option value="">未派单</option>${[...new Set([...(x.repairer ? [x.repairer] : []), ...meta.team])].map(n=>`<option ${x.repairer===n?'selected':''}>${esc(n)}</option>`).join('')}</select></div>`;
    const selConf = `<div class="field"><label>确认人（品保/工程）</label><input id="f_confirmer" list="people" value="${esc(x.confirmer||'')}" ${can('confirmer')?'':'disabled'}></div>`;
    const selResult = `<div class="field"><label>试模结论</label><select id="f_result" ${can('result')?'':'disabled'}>
        <option value="">未判定</option><option ${x.result==='OK'?'selected':''}>OK</option><option ${x.result==='NG'?'selected':''}>NG</option></select></div>`;
    const selCause = `<div class="field"><label>责任划分（主管判定）</label><select id="f_cause" ${can('cause')?'':'disabled'}>
        ${['','客户/设变','设计','加工','装配','生产使用','模具老化'].map(t=>`<option value="${t}" ${x.cause===t?'selected':''}>${t||'待补'}</option>`).join('')}</select></div>`;
    const selAction = `<div class="field"><label>处理方式</label><select id="f_action" ${can('action')?'':'disabled'}>
        ${['','结案','补单','重开单','先生产后修模'].map(t=>`<option value="${t}" ${x.action===t?'selected':''}>${t||'—'}</option>`).join('')}</select></div>`;
    const editable = (x.perms||[]).length > 0;
    const nodeCls = (has, isNow) => 'node' + (has ? ' done' : '') + (isNow ? ' now' : '');
    const logs = r.log.slice().reverse().slice(0, 20).map(l =>
      `<div class="logline">${esc((l.at||'').replace('T',' ').slice(0,16))} · ${esc(l.by||'')} · ${esc(l.action||'')}${l.field?(' · '+esc(l.label||l.field)+' '+(l.from?esc(l.from)+' → ':'')+esc(l.to)):''}</div>`).join('');
    app.innerHTML = `<header><h1>${esc(x.no)}<small>${esc(x.partName||'')}</small></h1><div class="u"><button data-click="render">返回列表</button></div></header>
    <div class="wrap">
      ${editable?'':`<div class="ro">👁 当前节点（${esc(x.status)}）你不负责填写，仅可查看${x.repairer?'；维修人：'+esc(x.repairer):''}</div>`}
      <div class="card">
        <h3><span>${esc(x.partName||'—')} · ${esc(x.partNo||'—')}</span>${statusBadge(x.status)}</h3>
        <div class="meta">单号 ${esc(x.no)} · 模具号 ${esc(x.moldNo||'—')} · 开单 ${esc(x.openDate||'—')} · 企划要求 ${esc(x.reqDate||'—')}</div>
        <div class="meta">报修 ${esc(x.reporter||'待补')} · 维修 ${esc(x.repairer||'未派单')} · 确认 ${esc(x.confirmer||'待补')}</div>
        <div class="meta">${x.sla.overdueReply?'<span class="bad">⚠ 已超 2 天未回复</span>':''}${x.sla.overdueClose?' <span class="bad">⚠ 已超企划要求日期</span>':''}${(x.sla.cycleDays!==null)?' · 开单到回复 '+x.sla.cycleDays+' 天':''}</div>
        ${x.canClaim?`<button class="btn" style="margin-top:8px" data-click="claim" data-value="${esc(x.id)}">我来接这张单</button>`:''}
      </div>

      <div class="card">
        <h2 class="sec">节点时间轴</h2>
        <div class="${nodeCls(x.openDate, !x.openDate)}"><h4>① 报修开单 <span>${esc(x.reporter||'—')}</span></h4><div class="row"><span class="chip ${x.openDate?'ok':''}">${esc(x.openDate||'待开单')}</span>${x.abnormalType?`<span class="chip">${esc(x.abnormalType)}</span>`:''}${x.priority==='特急'?'<span class="chip bad">特急</span>':''}</div></div>
        <div class="${nodeCls(x.replyDate||x.firstReplyDate, x.repairer && !x.replyDate)}"><h4>② 模房回复与维修 <span>${esc(x.repairer||'未派单')}</span></h4>
          <div class="row"><span class="chip ${x.firstReplyDate?'ok':''}">首次回复 ${esc(x.firstReplyDate||'—')}</span><span class="chip ${x.replyDate?'ok':''}">承诺完成 ${esc(x.replyDate||'—')}</span></div></div>
        <div class="${nodeCls(x.arriveDate, (x.replyDate||x.firstReplyDate) && !x.arriveDate)}"><h4>③ 模具到车间 <span>车间</span></h4><div class="row"><span class="chip ${x.arriveDate?'ok':''}">${esc(x.arriveDate||'—')}</span></div></div>
        <div class="${nodeCls(x.trialDate, x.arriveDate && !x.trialDate)}"><h4>④ 试模验证 <span>注塑车间</span></h4><div class="row"><span class="chip ${x.trialDate?'ok':''}">${esc(x.trialDate||'—')}</span></div></div>
        <div class="${nodeCls(x.confirmDate, x.trialDate && !x.confirmDate)}"><h4>⑤ 确认结论 <span>${esc(x.confirmer||'品保/工程')}</span></h4><div class="row"><span class="chip ${x.confirmDate?'ok':''}">${esc(x.confirmDate||'—')}</span>${x.result?`<span class="chip ${x.result==='OK'?'ok':'bad'}">${x.result}</span>`:'<span class="chip">未判定</span>'}</div></div>
      </div>

      <div class="card">
        <h2 class="sec">报修信息${can('partNo')||can('defect')?'（当前节点你可以修改）':''}</h2>
        <div class="grid2">
          ${tIn('partNo','品号')}
          ${tIn('partName','品名')}
          ${selAb}
          ${selPri}
          ${dIn('reqDate','企划要求完成日期')}
          ${selRep}
        </div>
        <div class="field"><label>问题描述 / 建议维修方案${can('defect')?'':' <span style="color:#B9B7AD">（无权限）</span>'}</label>
          <textarea id="f_defect" rows="4" ${can('defect')?'':'disabled'}>${esc(x.defect||'')}</textarea></div>
      </div>

      <div class="card">
        <h2 class="sec">模房节点（维修人填写）</h2>
        <div class="grid2">
          ${dIn('firstReplyDate','模房首次回复日期')}
          ${dIn('replyDate','承诺完成日期')}
          ${dIn('arriveDate','模具到车间日期')}
          ${dIn('trialDate','实际试模日期')}
          ${dIn('confirmDate','试模确认日期')}
          ${selResult}
        </div>
        <div class="meta">口径：开单后 2 天内回复；到车间后 2 天内试模；试模后 1 天内确认。</div>
      </div>

      <div class="card">
        <h2 class="sec">责任判定与备注（主管）</h2>
        <div class="grid2">
          ${selCause}
          ${selAction}
          ${selConf}
          ${tIn('remark','备注')}
        </div>
      </div>

      ${editable?`<button class="btn full" style="margin-bottom:10px" data-click="saveRepair" data-value="${esc(x.id)}">保存我负责的字段</button>`:''}

      <div class="card">
        <h2 class="sec">变更记录（最近 20 条）</h2>
        ${logs||'<div class="meta">暂无记录</div>'}
      </div>
      <datalist id="people">${peopleNames.map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist>
    </div>`;
  }catch(e){ reportError(e); }
}

async function saveRepair(id){
  const item = activeRepair;
  if (item?.id !== id) return;
  const body = {};
  for (const field of item.perms) {
    const input = document.getElementById('f_' + field);
    if (input && !input.disabled) body[field] = input.value.trim();
  }
  const changes = await data.saveRepair(item, body);
  toast(changes ? '已保存 ' + changes + ' 项修改' : '内容无变化');
  if (item === activeRepair) await openRepair(id);
}

async function claim(id){
  const item = activeRepair;
  if (item?.id !== id) return;
  await data.claim(item);
  toast('已接单');
  if (item === activeRepair) await openRepair(id);
}

/* ---------- 新建修模单 ---------- */
async function showNewRepair(){
  await loadMeta();
  app.innerHTML = `<header><h1>新开修模单</h1><div class="u"><button data-click="render">返回</button></div></header>
  <div class="wrap"><div class="card">
    <div class="grid2">
      <div class="field"><label>品号</label><input id="n_partNo" placeholder="如 100271-001"></div>
      <div class="field"><label>品名</label><input id="n_partName" placeholder="如 主体"></div>
      <div class="field"><label>异常分类</label><select id="n_abnormalType"><option value="">待补</option>${meta.abnormalTypes.map(t=>`<option>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label>优先级</label><select id="n_priority"><option>普通</option><option>特急</option></select></div>
      <div class="field"><label>企划要求完成日期</label><input type="date" id="n_reqDate"></div>
      <div class="field"><label>模具维修人（可留空由模房接单）</label><select id="n_repairer"><option value="">未派单</option>${meta.team.map(n=>`<option>${esc(n)}</option>`).join('')}</select></div>
    </div>
    <div class="field"><label>问题描述 / 建议维修方案 *</label><textarea id="n_defect" rows="5" placeholder="1. 具体不良现象与实测值 2. 期望修到什么程度 3. 是否附样"></textarea></div>
    <div class="field"><label>备注</label><input id="n_remark" placeholder="可留空"></div>
    <button class="btn full" data-click="createRepair">提交开单（自动编号，状态=待接单）</button>
    <div class="hint" style="text-align:left">提交后由模房维修组接单；维修人/主管可修改，其他人只能查看。</div>
  </div></div>`;
}
async function createRepair(){
  try{
    const b = { partNo:v('n_partNo'), partName:v('n_partName'), abnormalType:v('n_abnormalType'),
      priority:v('n_priority'), reqDate:v('n_reqDate'), repairer:v('n_repairer'), defect:v('n_defect'), remark:v('n_remark') };
    if(!b.partNo && !b.partName && !b.defect) return toast('请至少填写品号 / 品名 / 问题描述');
    const repair = await data.createRepair(b, me);
    toast('已开单：'+repair.no);
    openRepair(repair.id);
  }catch(e){ reportError(e); }
}

bindActions(app, {
  logout, switchView, applyFilter, loadMore, openRepair, openMoldHistory, render,
  setPeriod(period){ statsPeriod = period; return renderStats(); },
  setGranularity(granularity){ sumGran = granularity; return renderStats(); },
  findMolds(){ moldQuery = v('mq'); return renderMolds(); },
  toggleOpen(){ moldOnlyOpen = !moldOnlyOpen; return renderMolds(); },
  claim, saveRepair, showNewRepair, createRepair,
}, reportError);

async function init(){
  try { me = await session.restoreSession(); } catch (error) { reportError(error); }
  render();
}

void init();
