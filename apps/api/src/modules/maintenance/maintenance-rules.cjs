'use strict';

const crypto = require('node:crypto');
const xlsx = require('./maintenance-xlsx.cjs');

function digest(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function json(status, value) {
  return { status, headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(value) };
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function ledgerCsvLines(list, includeId = false) {
  const headers = ['单号', '模具编号', '品号', '品名', '报修部门', '异常分类', '优先级', '问题描述', '开单日期',
    '报修人', '维修人', '承接部门', '企划要求完成', '首次回复', '承诺完成', '到车间', '试模', '确认', '结论',
    '状态', '催办次数', '验收结论', '逾期天数'];
  if (includeId) headers.unshift('工单ID');
  return [headers.join(','), ...list.map((v) => {
    const row = [v.no, v.moldNo, v.partNo, v.partName, v.dept, v.abnormalType, v.priority, v.defect, v.openDate,
      v.reporter, v.repairer, v.repairDept, v.reqDate, v.firstReplyDate, v.replyDate, v.arriveDate, v.trialDate, v.confirmDate,
      v.result, v.status, v.urgeCount, v.acceptResult, v.sla.overdueClose || v.sla.overdueReply ? ((v.sla.ageDays ?? 0) + '') : ''];
    if (includeId) row.unshift(v.id);
    return row.map(csvCell).join(',');
  })];
}

/* 原版与新版共用请求内的业务规则。新版独立鉴权和查询，只调用展示与权限规则。
   policy（可选）：由调用方注入 TypeScript 域模块（domain/maintenance-status、domain/maintenance-policy），
   避免 CJS 直接加载未构建源码；未注入时退回本文件内置的同口径实现，旧页与单测可独立运行。 */
function createMaintenanceRules(db, businessDay, policy) {
  const REPAIR_STATUS = ['待接单', '已接单', '维修中', '待试模', '待确认', '待判定', '已结案', '待返修'];
  const REPAIR_ABNORMAL = ['生产异常', '末件报修', '模具改善', '投诉异常', '设变', '投诉报修'];
  const REPAIR_SITE = '赛肯';
  /* 双平台（2026-11-25）：注塑 / 压铸。repairs.site 标识归属（存量注塑单不带 site，repairSite 懒默认）；
     登录后按 me.sites 出平台选择页，API 全部带 site 参数过滤，两平台数据互不串 */
  const SITES = ['注塑', '压铸'];
  /* 单据归属平台：存量注塑单无 site 字段 → 默认注塑（不回填，保持 db 稳定） */
  function repairSite(r) { return (r && r.site) || '注塑'; }
  /* 用户可进的平台：管理员 → 双平台；显式 sites 数组优先（双平台人员如李浩钊/黎炎彬）；
     否则按 u.site 单平台（存量注塑账号未设置 → 默认注塑） */
  function userSites(u) {
    if (!u) return [];
    if (Array.isArray(u.sites) && (u.siteScopeExplicit || !u.admin)) return u.sites.filter((s) => SITES.indexOf(s) > -1);
    if (u.admin) return SITES.slice();
    const site = u.site || '注塑';
    return SITES.includes(site) ? [site] : [];
  }
  /* 本次请求生效的平台：带 site 参数且在权限内 → 用它；否则取第一个可进平台 */
  function activeSites(u, reqSite) {
    const sites = userSites(u);
    if (!sites.length || (reqSite && !sites.includes(reqSite))) {
      throw Object.assign(new Error('无权访问所选厂区'), { status: 403, code: 'SITE_FORBIDDEN' });
    }
    return reqSite || sites[0];
  }
  const SLA_REPLY_DAYS = 2, SLA_TRIAL_DAYS = 2, SLA_CONFIRM_DAYS = 1;
  /* 周计划口径：W1 的第一天。原始报表 W47＝11/13-11/19（周五→周四），反推 W1 起自 2025-12-26。
     若公司换年度起点，只改这一处即可，全平台周次跟着变 */
  const WEEK_ANCHOR = '2025-12-26';
  const REPAIR_DATE_FIELDS = ['openDate', 'reqDate', 'firstReplyDate', 'replyDate', 'arriveDate', 'trialDate', 'confirmDate', 'acceptDate', 'urgentDate'];
  const REPAIR_TEXT_FIELDS = ['no', 'moldNo', 'partNo', 'partName', 'abnormalType', 'priority', 'queueNo', 'defect', 'reporter', 'dept',
    'repairer', 'confirmer', 'result', 'cause', 'action', 'remark', 'acceptResult', 'acceptRemark'];
  const REPAIR_ALL_FIELDS = REPAIR_DATE_FIELDS.concat(REPAIR_TEXT_FIELDS);
  const LABEL = {
    no: '单号', moldNo: '模具编号', urgentDate: '特急时间点', queueNo: '修模顺序',
    partNo: '品号', partName: '品名', abnormalType: '异常分类', priority: '优先级', defect: '问题描述',
    openDate: '开单日期', reporter: '报修人', dept: '报修部门', repairer: '维修人', confirmer: '确认人',
    reqDate: '企划要求完成日', firstReplyDate: '模房首次回复', replyDate: '模房承诺完成', arriveDate: '模具到车间',
    trialDate: '实际试模', confirmDate: '试模确认', result: '模具状态', cause: '责任划分',
    action: '处理方式', remark: '备注', acceptDate: '验收日期', acceptResult: '验收结论', acceptRemark: '验收意见'
  };
  /* 部门主数据：来自账号 dept 字段（真实组织），可在人员管理里调整 */
  const DEPT_DEFAULT = ['模具维修', '模具制作', '模具加工', '设计开发', '模具试模', '模具治具', '制造工程', '前制程计划', '生产', '品质', '企划'];

  /* 写入权限矩阵：逐列照搬《各组人员的权限清单.xlsx》表1 —— 第 2 行是表头（原表列名），
     第 3 行写明该列归哪个组的人写。照抄结果（65 列）：
       制工 13 列：A 编号｜B 模具维修地点｜C 品号｜D 品名｜E 异常分类｜F 修模原因责任划分｜
                  G 建议维修方案｜H 开单日期｜O 实际试模日期｜P 试模确认时间｜Q 模具状态OK/NG｜
                  R 备注｜S 模具是否先生产后续再修模
       模房  3 列：I 模具维修人员｜L 模房回复修模完成日期｜M 模具到车间日期
       计划  9 列：J 企划要求完成日期｜K 修模顺序｜T 按企划要求时间修模是否按时｜
                  W 首次回复时间是否跳票｜X 模房首次回复日期｜Z 日期｜AA 起各周计划列（W47…W010203）
                  （第 3 行只标到 AA，AB–BM 留空，按同一块周计划口径视作计划负责）
       自动更新 4 列：N 按模房首次回复时间修模是否按时｜U 车间试模是否及时｜V 确认是否及时｜Y 引用
     落到平台字段时：原表没有的列（B 维修地点、S 先生产后续再修、Z 日期、AA–BM 周列）平台无对应字段；
     A 编号由系统生成不可改；N/U/V/T/W/Y 是公式列，平台按同一公式算，谁都不能写。
     平台自己加的列（原表没有）：问题描述、报修人、报修部门 → 记在制工（开单时必须填）；
     优先级 → 对应原表 K 修模顺序里的「特急」标记，记在计划；
     修模顺序（queueNo）→ 2026-11-24 按用户要求补上，对应原表 L 列数字顺序（1/2/3…）与「特急」插队，
       归计划写入：计划日期页按该顺序排特急先后，历史单也可回填（与 urgentDate 同口径，不受结案限制）。
     特急时间点（平台新增，原表没有独立列）：2026-11-24 按计划罗萍反馈，与「企划要求完成日」重复，
     已合并为同一日期——计划只填企划要求完成日，特急单的先后顺序即按它排；urgentDate 字段保留作兼容，
     在改企划要求日 / 标为特急时自动同步，页面不再单独展示或填写。 */
  const WR_BY_DEPT = { '制造工程': '制工', '模具维修': '模房', '前制程计划': '计划' };
  const WRITE_BY_ROLE = {
    '制工': ['no', 'moldNo', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'openDate',
      'trialDate', 'confirmDate', 'result', 'remark',
      'defect', 'reporter', 'dept'],
    '模房': ['repairer', 'replyDate', 'arriveDate'],
    '计划': ['reqDate', 'priority', 'queueNo', 'firstReplyDate', 'urgentDate']
  };
  /* 压铸平台字段归属（逐列照搬《压铸平台各组人员的权限清单.xlsx》sheet1「压铸修模平台人员权限」）：
     制工（陈财善/陈庆）：引用/编号/模具财产编号(可改)/品号/品名/异常分类/修模原因责任划分/建议维修方案/
                        开单日期/实际试模日期/试模确认时间/试模结果/备注 + 模房首次回复日期（AA 与模房共享）
     模房（李浩钊，黎炎彬同权限）：模具维修人员/企划要求完成日期/修模顺序/模房回复修模完成日期/模具到车间日期
                                  + 模房首次回复日期（共享）
     计划：压铸模板未分配写入列（刘七妹/罗萍/刘志维在册，查阅）
     自动列（按时/及时/跳票）平台公式计算，谁都不能写。
     ★ 与注塑的关键差异：企划要求完成日 / 修模顺序在压铸归模房（注塑归计划）；
       模房首次回复日期在压铸归制工+模房（注塑归计划）——两个平台的写入权限各自独立，不混用。 */
  const WRITE_BY_ROLE_YZ = {
    '制工': ['no', 'moldNo', 'partNo', 'partName', 'abnormalType', 'cause', 'action',
      'openDate', 'trialDate', 'confirmDate', 'result', 'remark', 'defect', 'reporter', 'dept',
      'firstReplyDate'],
    '模房': ['repairer', 'reqDate', 'priority', 'queueNo', 'replyDate', 'arriveDate', 'firstReplyDate', 'urgentDate'],
    '计划': []
  };
  /* 按平台取字段归属矩阵 */
  function writeMatrixOf(site) {
    return site === '压铸' ? WRITE_BY_ROLE_YZ : WRITE_BY_ROLE;
  }
  /* 原表 N/U/V/T/W/Y 六列是公式列，平台同名计算、不可手填，单列出来给界面解释 */
  const WRITE_COMPUTED = ['按模房首次回复是否按时', '按企划要求是否按时', '车间试模是否及时',
    '确认是否及时', '首次回复是否跳票', '引用'];
  /* 平台扩展列（清单里没有）：确认人 / 验收。这类管理动作只给主管（manage），查阅的人不能写。
     注意：I 列「模具维修人员」（派工）不在主管动作里 —— 该列归模房名单（李浩钊/黎炎彬）写 */
  const MGMT_FIELDS = ['confirmer', 'acceptDate', 'acceptResult', 'acceptRemark'];

  /* 名单制开关：
     true ＝ 绝对名单制（当前口径，来源：各组人员的权限清单.xlsx）
            只有名单里显式给了写入角色的人能写：制工 6 人 / 计划罗萍 / 模房李浩钊+黎炎彬（+管理员罗日斌）；
            名单内其余 51 人为「查阅」，只能登录看，不能接单、不能填报、不能开单；
            名单外的账号一律禁止登录。 */
  const WR_STRICT = true;

  function writeRoleOf(u, site) {
    if (!u) return '';
    /* 压铸平台写入角色按《压铸平台各组人员的权限清单.xlsx》独立配置（wrYz）：
       制工=陈财善/陈庆，模房=李浩钊/黎炎彬（黎炎彬权限同李浩钊），其余查阅。
       ★ 只认 wrYz 显式配置，不回退注塑 wr —— 注塑制工（李庆娜/何少平/杨姝兰/白鹏）、
         注塑计划（罗萍）不自动继承压铸同角色，两平台权限各自独立不混用（2026-11-25 口径）。
       wrYz 未配置的账号：管理员仍显「管理员」（凭 admin 标记全权），其余一律查阅。 */
    if (site === '压铸') {
      if (u.wrYz !== undefined) return u.wrYz;
      return u.admin ? '管理员' : '';
    }
    /* 显式写入角色优先：管理员若同时是业务岗（如维修经理），仍按业务角色显示、按业务角色填单 */
    if (u.wr) return u.wr;
    if (u.admin) return '管理员';
    if (WR_STRICT) return '';
    return WR_BY_DEPT[u.dept] || '';
  }
  /* 写入权限的两层口径（依据《各组人员的权限清单.xlsx》：第 2 行表头，第 3 行写该列归哪个组的组别人员名单写，
     人员名单在三张子表：制造工程 6 人＝制工、模具维修 李浩钊＝模房、前制程计划 罗萍＝计划）：
     · 名单内（账号带显式写入角色 u.wr）：该角色整列可写，可修正任何人经手的单；
     · 名单外同部门：只能填「自己经手的单」的本部门列 —— 模房=自己接的单（承诺/到车间）与接单本身；
       制工=自己报修的单。主管的管理动作（改派/确认人/验收）与管理员不受限。 */
  function canWriteField(user, field, r) {
    const caps = capabilities(user, r ? repairSite(r) : undefined);
    if (caps.admin) return true;                                   // 管理员不受限
    const site = r ? repairSite(r) : undefined;
    const role = writeRoleOf(user, site);
    /* I 列模具维修人员（派工）：只归模房名单的人写（注塑/压铸各自的模房写入人），主管也不代写 */
    if (field === 'repairer') return role === '模房';
    /* 单号 / 模具编号：不自动生成，归制工按原始报表补录（管理员在上面已放行） */
    if (field === 'no' || field === 'moldNo') return role === '制工';
    /* urgentDate 为兼容旧数据保留的可写权限；页面已不再单独填写（并入企划要求完成日）。
       压铸平台企划要求完成日/修模顺序归模房（注塑归计划），口径随平台矩阵走 */
    if (field === 'urgentDate') return site === '压铸' ? role === '模房' : role === '计划';
    if (caps.manage && MGMT_FIELDS.indexOf(field) > -1) return true; // 主管：确认人 / 验收（查阅的人不能写）
    /* 字段归属矩阵按单据所属平台取：压铸用 WRITE_BY_ROLE_YZ（计划组无写入列） */
    const own = writeMatrixOf(site)[role] || [];
    if (own.indexOf(field) < 0) return false;
    if (user.wr || user.wrYz !== undefined) return true;  // 名单内：整列可写
    /* 名单外（部门继承）：只放行本人经手的单据 */
    if (WR_STRICT || !r) return false;
    if (role === '模房') return r.repairer === user.name || (!r.repairer && field === 'repairer');
    if (role === '制工') return r.reporter === user.name || (!r.reporter && field === 'dept');
    return false;
  }


  /* 归集口径：模具编号优先，其次单号；两者都空（未补录）时按品名兜底，
     这样「按模具归集 / 高频返修模具 / 首次通过率」在编号补齐前仍然可用，且不伪造编号 */
  function moldKey(r) {
    if (r.moldNo) return r.moldNo;
    if (r.no) return r.no;
    return '（未编号）' + (r.partName ? '·' + r.partName : r.partNo ? '·' + r.partNo : '');
  }
  function today() {
    return businessDay;
  }
  function addDays(s, n) {
    const d = new Date(s + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function dayDiff(a, b) {
    return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
  }
  function publicUser(u) {
    const caps = capabilities(u);
    return {
      id: u.id, username: u.username, name: u.name, role: u.role, roles: u.roles,
      admin: !!u.admin, repairTeam: !!u.repairTeam, repairLeader: !!u.repairLeader,
      dept: u.dept || '', title: u.title || '', wr: writeRoleOf(u), wrYz: writeRoleOf(u, '压铸'), caps,
      site: u.site || '注塑', sites: userSites(u),
      mustChangePwd: !!u.mustChangePwd,
      ...(u.unifiedCredentials ? { unifiedCredentials: true } : {})
    };
  }

  /* ---------------- 部门与岗位能力 ---------------- */
  const MANAGER_TITLES = ['经理', '副理', '主管', '副主管', '组长', '总工程师', '厂长', '课长'];
  function capabilities(u, site) {
    if (policy && policy.capabilitiesOf) return policy.capabilitiesOf(u, site);
    const admin = !!u.admin;
    const wr = writeRoleOf(u, site);
    /* 名单制：接单 / 填承诺与到车间日期，只归模房写入角色（注塑：李浩钊 / 黎炎彬；压铸：同，按 wrYz） */
    const repairer = admin || wr === '模房';
    /* 试模确认（Q/R 列）按清单归制工（注塑：制造工程 6 人；压铸：陈财善/陈庆） */
    const confirm = admin || wr === '制工';
    /* 开单（B~I 列）同样归制工 */
    const reporter = admin || wr === '制工';
    /* 「确认人 / 验收」管理动作：清单口径归制造过程部 —— 只有制造工程部的主管/干部管理层有，
       模房名单（李浩钊/黎炎彬）、计划（罗萍）都不给。管理员不受限。 */
    const manager = admin || !!u.repairLeader
      || (u.dept === '制造工程' && MANAGER_TITLES.indexOf(u.title || '') > -1);
    return {
      dept: u.dept || '',
      report: !!reporter,           // 开单（清单里 B~I 列归制工）
      repair: !!repairer,           // 接单 / 派工 / 填承诺与到车间
      confirm: !!confirm,           // 试模、判定 OK/NG
      manage: !!manager,            // 确认人 / 验收等管理动作
      admin
    };
  }
  /* 某项能力是“凭哪一条”拿到的，供权限页展示，避免只看到一个 ✓ 不知道为什么 */
  function capsWhy(u, site) {
    const wr = writeRoleOf(u, site);
    const siteName = site === '压铸' ? '压铸' : '注塑';
    const w = { report: [], repair: [], confirm: [], manage: [], admin: [] };
    if (u.admin) {
      w.report.push('管理员'); w.repair.push('管理员'); w.confirm.push('管理员'); w.manage.push('管理员');
      w.admin.push('管理员标记（全权，仅管理员可授予）');
    }
    if (wr === '制工') { w.report.push(siteName + '平台写入角色=制工'); w.confirm.push(siteName + '平台写入角色=制工'); }
    if (wr === '模房') { w.repair.push(siteName + '平台写入角色=模房'); }
    if (!w.report.length && !w.repair.length && !w.confirm.length && !w.manage.length) {
      w.report.push('查阅（只读）');
    }
    /* 「确认人 / 验收」归制造工程部主管（与 capabilities 同口径） */
    if (u.dept === '制造工程'
      && MANAGER_TITLES.indexOf(u.title || '') > -1) { w.manage.push('岗位=「' + u.title + '」'); }
    return w;
  }

  function userByName(name) {
    return (db.users || []).find((x) => x.name === name) || null;
  }
  function deptOf(name) {
    const u = name ? userByName(name) : null;
    return u ? (u.dept || '待补') : '待补';
  }

  /* ---------------- 核心：状态派生 / SLA / 权限 ---------------- */
  function repairStatus(r) {
    if (policy && policy.statusOf) return policy.statusOf(r);
    if (r.result === 'OK') return '已结案';
    if (r.result === 'NG') return '待返修';
    if (r.confirmDate) return '待判定';
    if (r.trialDate) return '待确认';
    if (r.arriveDate) return '待试模';
    if (r.replyDate || r.firstReplyDate) return '维修中';
    if (r.repairer) return '已接单';
    return '待接单';
  }
  function repairSla(r) {
    const t = today();
    const o = {
      replyDue: '', replyOk: null, trialDue: '', trialOk: null, confirmDue: '', confirmOk: null,
      overdueReply: false, overdueClose: false, cycleDays: null, ageDays: null
    };
    if (r.openDate) {
      o.replyDue = addDays(r.openDate, SLA_REPLY_DAYS);
      const replied = r.firstReplyDate || r.replyDate;
      if (replied) o.replyOk = replied <= o.replyDue;
      else o.overdueReply = o.replyDue < t;
      if (r.replyDate) {
        const diff = dayDiff(r.openDate, r.replyDate);
        // 源表有回复早于开单、或填了 2027 占位日期的记录，不参与周期均值
        if (diff >= 0 && diff <= 365) o.cycleDays = diff;
      }
      o.ageDays = dayDiff(r.openDate, t);
    }
    if (r.arriveDate) {
      o.trialDue = addDays(r.arriveDate, SLA_TRIAL_DAYS);
      if (r.trialDate) o.trialOk = r.trialDate <= o.trialDue;
    }
    if (r.trialDate) {
      o.confirmDue = addDays(r.trialDate, SLA_CONFIRM_DAYS);
      if (r.confirmDate) o.confirmOk = r.confirmDate <= o.confirmDue;
    }
    const st = repairStatus(r);
    if (['已结案', '待返修'].indexOf(st) < 0 && r.reqDate && r.reqDate < t) o.overdueClose = true;
    return o;
  }
  /* 谁能写哪些字段：部门 + 岗位 + 是否该单的报修人/维修人/确认人 + 当前节点
     注入 TypeScript 策略时，节点、字段与角色文案全部由 domain/maintenance-policy 计算。 */
  function repairPerm(user, r) {
    const site = repairSite(r);
    if (policy && policy.policyFor) {
      const access = { personnel: user, site, permissions: capabilities(user, site), today: businessDay };
      return Object.assign({ dept: user.dept || '' }, policy.policyFor(access, r));
    }
    const caps = capabilities(user, site);
    const st = repairStatus(r);
    const isReporter = !!r.reporter && r.reporter === user.name;
    const sameDept = !!user.dept && r.dept === user.dept;
    const isRepairer = !!r.repairer && r.repairer === user.name;
    const isConfirmer = !!r.confirmer && r.confirmer === user.name;
    const open = ['已结案', '待返修'].indexOf(st) < 0;
    const f = new Set();

    if (caps.admin || caps.manage) {
      REPAIR_ALL_FIELDS.forEach((k) => f.add(k));
    } else {
      /* 报修方：本部门提的单，未受理前可补充信息 */
      if ((isReporter || (sameDept && caps.manage)) && st === '待接单') {
        ['partNo', 'partName', 'abnormalType', 'priority', 'reqDate', 'defect', 'remark'].forEach((k) => f.add(k));
      }
      /* 报修方：结案后验收（合格/不合格），不合格即退回待返修 */
      if ((isReporter || sameDept) && (st === '已结案' || st === '待返修')) {
        ['acceptDate', 'acceptResult', 'acceptRemark'].forEach((k) => f.add(k));
      }
      /* 维修方：接单与回复节点 */
      if (caps.repair && !r.repairer && open) f.add('repairer');
      if (isRepairer && ['已接单', '维修中', '待试模'].indexOf(st) > -1) {
        ['firstReplyDate', 'replyDate', 'arriveDate'].forEach((k) => f.add(k));
        /* 现场常在一次保存里把 回复→到车间→试模→判定 连着填完 */
        if (caps.confirm) ['trialDate', 'confirmDate', 'result', 'action'].forEach((k) => f.add(k));
      }
      /* 试模/品质：试模与判定；历史单无确认人时由具备确认能力者代填，系统留痕到人 */
      if (caps.confirm && (isConfirmer || !r.confirmer) && ['待试模', '待确认', '待判定'].indexOf(st) > -1) {
        ['trialDate', 'confirmDate', 'result', 'action'].forEach((k) => f.add(k));
      }
    }

    /* 附件口径：列归角色，不归单据归属人。制工/计划在自己角色负责的列上，不受“是否本人报修”限制
       角色/能力都按单据所属平台取（压铸走 wrYz 名单） */
    const wrRole = writeRoleOf(user, site);
    if (site === '压铸') {
      /* 压铸口径（2026-11-25 权限清单）：制工=陈财善/陈庆，模房=李浩钊（黎炎彬同权限），计划组无写入列。
         与注塑差异：企划要求完成日(reqDate)/修模顺序(queueNo) 归模房；模房首次回复日期制工+模房共享 */
      if (wrRole === '制工') { f.add('no'); f.add('moldNo'); f.add('firstReplyDate'); }
      if (open && wrRole === '制工') {
        ['openDate', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'remark',
          'defect', 'reporter', 'dept'].forEach((k) => f.add(k));
        if (['待试模', '待确认', '待判定'].indexOf(st) > -1) {
          ['trialDate', 'confirmDate', 'result'].forEach((k) => f.add(k));
        }
      }
      if (wrRole === '模房') { f.add('repairer'); f.add('firstReplyDate'); }
      if (open && wrRole === '模房') {
        ['reqDate', 'priority', 'queueNo', 'replyDate', 'arriveDate'].forEach((k) => f.add(k));
      }
    } else {
      /* 单号 / 模具编号（原表 A 列）：平台不自动生成，由制工按原始报表手填。
         补录可能发生在结案之后，所以不受“仅未结案可改”限制 */
      if (wrRole === '制工') { f.add('no'); f.add('moldNo'); }
      /* 计划可写字段：urgentDate 仅作旧数据兼容（2026-11-24 起并入 reqDate，页面不再单独填）。
         修模顺序（原表 L 列：1/2/3 或「特急」）归计划：历史单一并允许补录，顺序才排得出来。
         「特急」这个标记落在 priority，数字序号落在 queueNo，两者在计划日期页合成一格展示/编辑。 */
      if (wrRole === '计划') { f.add('urgentDate'); f.add('queueNo'); f.add('priority'); }
      if (open && wrRole === '制工') {
        ['openDate', 'partNo', 'partName', 'abnormalType', 'cause', 'action', 'remark',
          'defect', 'reporter', 'dept'].forEach((k) => f.add(k));
        if (['待试模', '待确认', '待判定'].indexOf(st) > -1) {
          ['trialDate', 'confirmDate', 'result'].forEach((k) => f.add(k));
        }
      }
      if (open && wrRole === '计划') {
        /* 原表 J 企划要求完成日、K 修模顺序（平台用优先级承接）、X 模房首次回复日期均归计划 */
        ['reqDate', 'priority', 'firstReplyDate', 'urgentDate'].forEach((k) => f.add(k));
      }
    }

    /* 第二关：字段归属。附件里每列只归一个角色，非本角色的列即使节点允许也不可写（管理员除外） */
    if (!caps.admin) {
      Array.from(f).forEach((k) => { if (!canWriteField(user, k, r)) f.delete(k); });
    }

    /* 管理员若同时挂业务写入角色（如维修经理=模房），标出业务身份，方便对账时知道这单是谁的口径 */
    const wrName = writeRoleOf(user, site);
    const role = caps.admin ? (wrName && wrName !== '管理员' ? '管理员·' + wrName : '管理员')
      : caps.manage ? '部门主管'
        : isRepairer ? '维修人'
          : isConfirmer ? '试模确认人'
            : isReporter ? '报修人'
              : sameDept ? '同部门同事' : '查看';
    /* 靠写入角色拿到权限的人，别显示成“查看”，否则底部提示自相矛盾 */
    const shownRole = (role === '查看' && f.size) ? (writeRoleOf(user, site) || '相关人') + '填单' : role;
    return { fields: Array.from(f), role: shownRole, status: st, dept: user.dept || '', caps };
  }
  /* ---------------- 原表判定（严格照搬附件报表 N/T/U/V/W 五列公式） ----------------
   * X=首次回复日期 x, L=模房承诺完成 l, M=模具到车间 m, J=企划要求 j, O=实际试模 o, P=试模确认 p
   * N 按模房首次回复时间修模是否按时：IF(X="",IF(M="","","否"),IF(M="",IF(X>=TODAY(),"","否"),IF(M<=X,"是","否")))
   * T 按企划要求时间修模是否按时：  IF(J="",IF(M="","","是"),IF(M="",IF(J>=TODAY(),"","否"),IF(M<=J,"是","否")))
   * U 车间试模是否及时：            IF(M="",IF(O="","","是"),IF(O="",IF(M+2>=TODAY(),"","否"),IF(O>M+2,"否","是")))
   * V 确认是否及时：                IF(P="",IF(O="","",IF(O+1>=TODAY(),"","否")),IF(P<=O+1,"是","否"))
   * W 首次回复时间是否跳票：        IF(X>=L,"",IF(AND(L<TODAY(),M=""),"跳票",IF(X<L,"跳票")))
   * PR 承诺是否达成（平台考核列，非原表五列）：到车间 ≤ 模房承诺完成日。
   *    IF(L="","",IF(M="",IF(L>=TODAY(),"","否"),IF(M<=L,"是","否")))
   * 空字符串代表「还不到判定时点」，统计时不进分母。
   */
  function repairJudge(r) {
    const t = today();
    const x = r.firstReplyDate || '', l = r.replyDate || '', m = r.arriveDate || '';
    const j = r.reqDate || '', o = r.trialDate || '', p = r.confirmDate || '';
    let n = '', tt = '', u = '', v = '', w = '', pr = '';
    if (!x) n = !m ? '' : '否';
    else if (!m) n = x >= t ? '' : '否';
    else n = m <= x ? '是' : '否';

    if (!j) tt = !m ? '' : '是';
    else if (!m) tt = j >= t ? '' : '否';
    else tt = m <= j ? '是' : '否';

    if (!m) u = !o ? '' : '是';
    else if (!o) u = addDays(m, SLA_TRIAL_DAYS) >= t ? '' : '否';
    else u = o > addDays(m, SLA_TRIAL_DAYS) ? '否' : '是';

    if (!p) v = !o ? '' : (addDays(o, SLA_CONFIRM_DAYS) >= t ? '' : '否');
    else if (o) v = p <= addDays(o, SLA_CONFIRM_DAYS) ? '是' : '否';

    if (x && l && x >= l) w = '';
    else if (l && l < t && !m) w = '跳票';
    else if (x && l && x < l) w = '跳票';

    /* 承诺达成（★考核重点）：模房承诺修模完成日 vs 实际到车间；没到期不算违约 */
    if (!l) pr = '';
    else if (!m) pr = l < t ? '否' : '';
    else pr = m <= l ? '是' : '否';
    return { n, t: tt, u, v, w, pr, jump: w === '跳票' };
  }
  /* 判定汇总：是/否/空 三态计数 + 各列按时率（分母排除空值）。pr 承诺达成排第一，考核重点 */
  function judgeSummary(rows) {
    const keys = ['pr', 'n', 't', 'u', 'v'];
    const out = { total: rows.length, jump: 0, jumpRate: null, byKey: {} };
    const judged = rows.map(repairJudge);
    judged.forEach((g) => { if (g.jump) out.jump++; });
    keys.forEach((k) => {
      let yes = 0, no = 0, blank = 0;
      judged.forEach((g) => { if (g[k] === '是') yes++; else if (g[k] === '否') no++; else blank++; });
      out.byKey[k] = { yes, no, blank, rate: yes + no ? rate(yes, yes + no) : null };
    });
    out.jumpRate = rows.length ? rate(out.jump, rows.length) : null;
    return out;
  }
  function rate(num, den) {
    return den ? Math.round(num / den * 1000) / 10 : null;
  }
  function median(arr) {
    if (!arr.length) return null;
    const s = arr.slice().sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2 * 10) / 10;
  }
  /* 四个率：
     承诺达成率（★考核重点）＝ 模具到车间 ≤ 模房承诺修模完成日（L 列）。
       分母只算「可判定」的单：有承诺日，且已到车间或承诺日已过 —— 没到期的单不算违约，不进分母；
       已过承诺日还没到车间的按未达成计入分母。
     计划达成率（企划口径，保留对照）＝ 确认日期 ≤ 企划要求完成日期 的单 / 已判定且有企划日期的单
     一次通过率 = 每副模首修单试模即 OK 的模具数 / 首修单已判定的模具数
     制工回复及时率 = 开单 ≤2 天给出首次回复的单 / 有回复记录的单 */
  function repairMetrics(rows, firstByMold) {
    const judged = rows.filter((r) => r.result === 'OK' || r.result === 'NG');
    const withReq = judged.filter((r) => r.reqDate && r.confirmDate);
    const planHit = withReq.filter((r) => r.confirmDate <= r.reqDate);
    const promised = rows.filter((r) => r.replyDate);
    const promiseDecided = promised.filter((r) => r.arriveDate || r.replyDate < today());
    const promiseHit = promiseDecided.filter((r) => r.arriveDate && r.arriveDate <= r.replyDate);
    const replied = rows.filter((r) => r.openDate && (r.firstReplyDate || r.replyDate));
    const replyOnTime = replied.filter((r) => (r.firstReplyDate || r.replyDate) <= addDays(r.openDate, SLA_REPLY_DAYS));
    const replyDays = replied.map((r) => dayDiff(r.openDate, r.firstReplyDate || r.replyDate)).filter((d) => d >= 0 && d <= 365);
    const firstJudged = judged.filter((r) => {
      const f = firstByMold[moldKey(r)];
      return f && f.id === r.id;
    });
    const firstPass = firstJudged.filter((r) => r.result === 'OK');
    const okCount = judged.filter((r) => r.result === 'OK').length;
    const openRows = rows.filter((r) => ['已结案', '待返修'].indexOf(repairStatus(r)) < 0);
    return {
      orders: rows.length, judged: judged.length, open: openRows.length,
      overdueReply: openRows.filter((r) => repairSla(r).overdueReply).length,
      overdueClose: openRows.filter((r) => repairSla(r).overdueClose).length,
      plan: { num: planHit.length, den: withReq.length, rate: rate(planHit.length, withReq.length) },
      firstPass: { num: firstPass.length, den: firstJudged.length, rate: rate(firstPass.length, firstJudged.length) },
      reply: { num: replyOnTime.length, den: replied.length, rate: rate(replyOnTime.length, replied.length), medianDays: median(replyDays) },
      promise: { num: promiseHit.length, den: promiseDecided.length, rate: rate(promiseHit.length, promiseDecided.length),
        promised: promised.length },
      okRate: rate(okCount, judged.length),
      /* 月产出套数（钳工日产出考核用）：该组单据里判定 OK 的套数，每单=1 套。
         考核汇总页会按「单月判定为 OK」的口径覆盖此值（见 assessData），此处为同源默认值 */
      okSets: okCount,
      avgCycleDays: replyDays.length ? Math.round(replyDays.reduce((a, b) => a + b, 0) / replyDays.length * 10) / 10 : null
    };
  }
  function firstByMoldMap(site) {
    const m = {};
    (db.repairs || []).forEach((r) => {
      if (site && repairSite(r) !== site) return;
      const k = moldKey(r);
      const o = r.openDate || '9999-12-31';
      if (!m[k] || o < (m[k].openDate || '9999-12-31')) m[k] = r;
    });
    return m;
  }
  /* 考核汇总：按维修人 × 月份 / 年度，指标与工作台「按维修人」完全同一口径（repairMetrics）。
     basis=open：按开单日期归月（与「期间报表」一致，默认）；basis=confirm：按试模确认日期归月（当月完成口径）。
     没有对应日期的单不进任何月份；年度＝该年 1~12 月合计（截止今天，未来月份自然为 0）。
     一次通过率的分母沿用全量「每副模首修单」，与现有报表保持一致。 */
  function assessData(year, basis, site) {
    const fbm = firstByMoldMap(site);
    const all = (db.repairs || []).filter((r) => !site || repairSite(r) === site);
    const t = today();
    const y = /^\d{4}$/.test(String(year)) ? String(year) : t.slice(0, 4);
    const dateOf = (r) => (basis === 'confirm' ? (r.confirmDate || '') : (r.openDate || ''));
    const names = Array.from(new Set(all.map((r) => r.repairer || '未派单')));
    const byOrders = (a, b) => b.orders - a.orders;
    const personRow = (n, rows, okSets) => Object.assign(
      { name: n, dept: deptOf(n === '未派单' ? '' : n) }, repairMetrics(rows, fbm),
      okSets === undefined ? {} : { okSets }
    );
    /* 月产出套数＝单月判定为 OK 的套数（每单=1 套，与《修模组出勤与日产出计算器》的「注塑OK/压铸OK」同口径）。
       按「判定所属月」独立统计，不受归集口径 basis 影响：优先试模确认日期，缺失回退实际试模日期、再回退开单日期。
       这样配合当月考勤工时算日产出时，分子就是当月真正完成产出的套数，而不是当月开单、日后才 OK 的单。 */
    const judgeYm = (r) => (r.confirmDate || r.trialDate || r.openDate || '').slice(0, 7);
    const okAll = all.filter((r) => r.result === 'OK');
    const okCountBy = (list) => {
      const g = {};
      list.forEach((r) => { const k = r.repairer || '未派单'; g[k] = (g[k] || 0) + 1; });
      return g;
    };

    const monthly = {};
    for (let m = 1; m <= 12; m++) {
      const ym = y + '-' + String(m).padStart(2, '0');
      const rows = all.filter((r) => dateOf(r).slice(0, 7) === ym);
      const grp = {};
      rows.forEach((r) => { const k = r.repairer || '未派单'; (grp[k] = grp[k] || []).push(r); });
      const counts = {};
      Object.keys(grp).forEach((k) => { counts[k] = grp[k].length; });
      const okRows = okAll.filter((r) => judgeYm(r) === ym);
      const okGrp = okCountBy(okRows);
      monthly[ym] = {
        ym, label: (+m) + ' 月', orders: rows.length, counts, okSets: okRows.length,
        /* 归集口径有单、或判定月有 OK 产出的人都列出来，避免合计与明细对不上 */
        rows: names.filter((n) => grp[n] || okGrp[n])
          .map((n) => personRow(n, grp[n] || [], okGrp[n] || 0)).sort(byOrders),
        total: Object.assign(repairMetrics(rows, fbm), { okSets: okRows.length })
      };
    }
    const yearRows = all.filter((r) => dateOf(r).slice(0, 4) === y);
    const grpY = {};
    yearRows.forEach((r) => { const k = r.repairer || '未派单'; (grpY[k] = grpY[k] || []).push(r); });
    const okYear = okAll.filter((r) => judgeYm(r).slice(0, 4) === y);
    const okGrpY = okCountBy(okYear);
    const yearly = {
      orders: yearRows.length, okSets: okYear.length,
      rows: names.filter((n) => grpY[n] || okGrpY[n])
        .map((n) => personRow(n, grpY[n] || [], okGrpY[n] || 0)).sort(byOrders),
      total: Object.assign(repairMetrics(yearRows, fbm), { okSets: okYear.length })
    };
    const years = Array.from(new Set(all.map((r) => (r.openDate || '').slice(0, 4))
      .filter((x) => /^\d{4}$/.test(x)))).sort();
    const noDate = all.filter((r) => !r.openDate).length;
    const otherYear = all.filter((r) => r.openDate && r.openDate.slice(0, 4) !== y).length;
    return {
      year: y, basis, site: site || '全部', today: t, years, names,
      months: Object.keys(monthly).map((k) => monthly[k]),
      monthly, yearly,
      excluded: all.length - yearRows.length,
      note: (basis === 'confirm'
        ? '按试模确认日期归集：只统计已有确认日期的单，未结案/未判定的单不计入当月'
        : '按开单日期归集：无开单日期的单不计入任何月份（在册 ' + all.length + ' 单，其中 ' +
          noDate + ' 单无开单日、' + otherYear + ' 单属于其它年份）') +
        '；月产出套数按「判定/确认日期所在月」独立统计（每单=1 套，与上方归集口径无关），便于配合当月考勤工时考核钳工日产出'
    };
  }
  /* 期间归集：日/周/月/年 */
  function weekInfo(dstr) {
    const d = new Date(dstr + 'T00:00:00Z');
    const offset = (d.getUTCDay() + 6) % 7;
    const mon = new Date(d); mon.setUTCDate(d.getUTCDate() - offset);
    const sun = new Date(mon); sun.setUTCDate(mon.getUTCDate() + 6);
    const thu = new Date(mon); thu.setUTCDate(mon.getUTCDate() + 3);
    const yearStart = Date.UTC(thu.getUTCFullYear(), 0, 1);
    const wk = Math.ceil(((thu.getTime() - yearStart) / 86400000 + 1) / 7);
    const mmdd = (x) => x.toISOString().slice(5, 10).replace('-', '/');
    return {
      key: thu.getUTCFullYear() + '-W' + String(wk).padStart(2, '0'),
      label: thu.getUTCFullYear() + ' W' + String(wk).padStart(2, '0') + '（' + mmdd(mon) + '-' + mmdd(sun) + '）'
    };
  }
  function bucketOf(dstr, gran) {
    if (!dstr) return null;
    if (gran === 'day') return { key: dstr, label: dstr };
    if (gran === 'week') return weekInfo(dstr);
    if (gran === 'month') return { key: dstr.slice(0, 7), label: dstr.slice(0, 7) };
    if (gran === 'year') return { key: dstr.slice(0, 4), label: dstr.slice(0, 4) + ' 年' };
    return null;
  }
  function repairView(user, r) {
    r = { ...r, version: Number(r.version) || 1 };
    const p = repairPerm(user, r);
    return {
      id: r.id, version: r.version, reporterId: r.reporterId, repairerId: r.repairerId, confirmerId: r.confirmerId,
      no: r.no, moldNo: r.moldNo, partNo: r.partNo, partName: r.partName,
      site: repairSite(r),
      abnormalType: r.abnormalType, priority: r.priority, queueNo: r.queueNo, defect: r.defect,
      openDate: r.openDate, reporter: r.reporter, dept: r.dept || '', repairer: r.repairer,
      repairDept: r.repairer ? deptOf(r.repairer) : '', confirmer: r.confirmer,
      reqDate: r.reqDate, firstReplyDate: r.firstReplyDate, replyDate: r.replyDate,
      arriveDate: r.arriveDate, trialDate: r.trialDate, confirmDate: r.confirmDate,
      result: r.result, cause: r.cause, action: r.action, remark: r.remark,
      acceptDate: r.acceptDate || '', acceptResult: r.acceptResult || '', acceptRemark: r.acceptRemark || '',
      urgentDate: r.urgentDate || '',
      urgeCount: r.urgeCount || 0, lastUrgeAt: r.lastUrgeAt || '',
      source: r.source, updatedAt: r.updatedAt, updatedBy: r.updatedBy,
      status: p.status, sla: repairSla(r), judge: repairJudge(r), perms: p.fields, myRole: p.role
    };
  }
  /* 台账筛选口径统一：列表分页与 CSV 导出共用同一套条件，避免「筛了但导出还是全部」。
     qs 为 URLSearchParams：scope / status / type / dept / judge / pri / repairer / moldNo / q / from / to / mine / accept。
     返回排序后的完整列表（已 repairView），调用方自行分页或导出。 */
  function filteredRepairs(qs, user) {
    const scope = qs.get('scope') || 'all';
    const site = activeSites(user, qs.get('site') || '');
    const status = qs.get('status') || '';
    const type = qs.get('type') || '';
    const repairer = qs.get('repairer') || '';
    const moldNo = qs.get('moldNo') || '';
    const kw = (qs.get('q') || '').trim().toLowerCase();
    const from = qs.get('from') || '', to = qs.get('to') || '';

    let list = (db.repairs || []).map((r) => repairView(user, r));
    if (site) list = list.filter((v) => v.site === site);
    if (status) { const set = status.split(','); list = list.filter((v) => set.indexOf(v.status) > -1); }
    if (type) list = list.filter((v) => (v.abnormalType || '待补') === type);
    if (repairer) list = list.filter((v) => (v.repairer || '未派单') === repairer);
    if (moldNo) list = list.filter((v) => (v.moldNo || v.no) === moldNo);
    const dept = qs.get('dept') || '';
    if (dept) list = list.filter((v) => v.dept === dept || v.repairDept === dept);
    if (qs.get('mine') === '1') list = list.filter((v) => v.reporter === user.name);
    if (qs.get('accept') === '1') list = list.filter((v) => !v.acceptResult && (v.status === '已结案' || v.status === '待返修'));
    if (from) list = list.filter((v) => v.openDate && v.openDate >= from);
    if (to) list = list.filter((v) => v.openDate && v.openDate <= to);
    const pri = qs.get('pri') || '';
    if (pri) list = list.filter((v) => (v.priority || '普通') === pri);
    if (kw) {
      list = list.filter((v) => [v.no, v.moldNo, v.partNo, v.partName, v.defect, v.remark,
        v.repairer, v.reporter, v.confirmer, v.dept, v.repairDept].join(' ').toLowerCase().indexOf(kw) > -1);
    }
    const judge = qs.get('judge') || '';
    /* 待补信息筛选：单号 / 品号品名 / 模具编号 任一未填。报修部门与报修人原表无此列，不计入待补。
       missing=no|part|mold|any（其它值视为不过滤） */
    const missing = qs.get('missing') || '';
    if (missing) {
      const blank = (v) => !(v || '').trim();
      list = list.filter((v) => {
        if (missing === 'no') return blank(v.no);
        if (missing === 'part') return blank(v.partNo) && blank(v.partName);
        if (missing === 'mold') return blank(v.moldNo);
        if (missing === 'any') return blank(v.no) || blank(v.moldNo) || blank(v.partNo) || blank(v.partName);
        return true;
      });
    }
    if (judge === 'jump') list = list.filter((v) => v.judge.jump);
    else if (judge === 'n_no') list = list.filter((v) => v.judge.n === '否');
    else if (judge === 't_no') list = list.filter((v) => v.judge.t === '否');
    else if (judge === 'u_no') list = list.filter((v) => v.judge.u === '否');
    else if (judge === 'v_no') list = list.filter((v) => v.judge.v === '否');
    else if (judge === 'bad') list = list.filter((v) => v.judge.jump || v.judge.n === '否' || v.judge.t === '否' || v.judge.u === '否' || v.judge.v === '否');
    if (scope === 'open') list = list.filter((v) => v.status !== '已结案' && v.status !== '待返修');
    else if (scope === 'overdue') list = list.filter((v) => v.status !== '已结案' && (v.sla.overdueReply || v.sla.overdueClose));
    const rank = { 特急: 0, 普通: 1 };
    list.sort((a, b) => {
      const ca = a.status === '已结案' ? 1 : 0, cb = b.status === '已结案' ? 1 : 0;
      if (ca !== cb) return ca - cb;
      const pa = rank[a.priority] ?? 2, pb = rank[b.priority] ?? 2;
      if (pa !== pb) return pa - pb;
      /* 特急之间按「企划要求完成日」排——时间早的先做（特急时间点已并入该列）；历史单回退旧字段 */
      if (a.priority === '特急' && b.priority === '特急') {
        const ua = a.reqDate || a.urgentDate || '', ub = b.reqDate || b.urgentDate || '';
        if (ua && ub) return ua.localeCompare(ub);
        if (ua) return -1;
        if (ub) return 1;
      }
      return (b.openDate || '').localeCompare(a.openDate || '');
    });
    return list;
  }
  /* 我的待办：按当前用户在流程中的位置归集，点开就能直接办。
     site：只归集当前平台的单（双平台改造 2026-11-25） */
  async function loadTodo(user, site, countsOnly, queries) {
    if (!queries) return todoOf(user, site);
    const caps = capabilities(user, site), role = writeRoleOf(user, site);
    const { counts, groups } = await queries.todo({
      site, today: today(), reporter: user.name, dept: user.dept || '',
      canClaim: role === '模房' || caps.admin, canConfirm: caps.confirm,
      canReport: caps.report, canPlan: role === '计划' || caps.admin,
    }, countsOnly);
    if (!groups) return { counts, today: today() };
    return { counts, today: today(), ...Object.fromEntries(
      Object.entries(groups).map(([name, rows]) => [name, rows.map((r) => repairView(user, r))])
    ) };
  }
  function todoOf(user, site) {
    const caps = capabilities(user, site);
    const wrNow = writeRoleOf(user, site);
    /* 派工（接单）只归模房名单：李浩钊 / 黎炎彬（管理员不限） */
    const canClaim = wrNow === '模房' || caps.admin;
    const out = { claim: [], fill: [], confirm: [], accept: [], mine: [], plan: [] };
    const t = today();
    (db.repairs || []).forEach((r) => {
      if (site && repairSite(r) !== site) return;
      const st = repairStatus(r);
      const v = repairView(user, r);
      if (['已结案', '待返修'].indexOf(st) > -1) {
        // 报修方验收：结案 30 天内、未验收的单，落到「待我验收」
        if (caps.report && (r.reporter === user.name || (!r.reporter && r.dept && r.dept === user.dept))
          && !r.acceptResult && r.confirmDate && dayDiff(r.confirmDate, t) <= 30) out.accept.push(v);
        if (r.result === 'NG' && r.repairer === user.name) out.fill.push(v);
        return;
      }
      if (st === '待接单' && !r.repairer && canClaim) out.claim.push(v);
      else if (r.repairer === user.name && ['已接单', '维修中'].indexOf(st) > -1) out.fill.push(v);
      else if (['待试模', '待确认', '待判定'].indexOf(st) > -1 && (!r.confirmer || r.confirmer === user.name)
        && caps.confirm) out.confirm.push(v);
      if ((r.reporter === user.name || r.repairer === user.name) && v.sla.overdueClose) out.mine.push(v);
      /* 计划的工作清单：制工开了单，计划才有的填 —— 企划要求完成日缺就算一条待办。
         2026-11-24 反馈：特急时间点已并入企划要求完成日，不再单独列为待填项。
         已结案/待返修在上面已 return，不会混进来；历史单需要回填时走台账筛选，不塞进日常待办 */
      if ((wrNow === '计划' || caps.admin) && !r.reqDate) out.plan.push(v);
    });
    const byAge = (a, b) => (b.sla.ageDays || 0) - (a.sla.ageDays || 0);
    out.claim.sort(byAge); out.fill.sort(byAge); out.confirm.sort(byAge); out.mine.sort(byAge);
    out.plan.sort(byAge);
    return {
      claim: out.claim.slice(0, 100), fill: out.fill.slice(0, 100),
      confirm: out.confirm.slice(0, 100), accept: out.accept.slice(0, 100), mine: out.mine.slice(0, 100),
      plan: out.plan.slice(0, 100),
      counts: { claim: out.claim.length, fill: out.fill.length, confirm: out.confirm.length,
        accept: out.accept.length, mine: out.mine.length, plan: out.plan.length },
      today: t
    };
  }

  async function dispatch(req, credentials, revokeSessions, queries, identity, res, saveDb) {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    try {
      /* 登录 / 登出 */
      if (p === '/api/login' && req.method === 'POST') {
        const bodyLogin = req.body;
        const { username, password } = bodyLogin;
        const key = String(username || '').trim();
        const low = key.toLowerCase();
        /* 账号、姓名、工号三者都能登（工号不区分大小写），现场不用记到底该填哪个 */
        const matches = db.users.filter((x) => !db.retired?.includes(x.id) && typeof x.passwordHash === 'string'
          && (x.username === key || x.name === key || (x.empNo && String(x.empNo).toLowerCase() === low)));
        const user = matches.length === 1 ? matches[0] : null;
        if (!user || !await credentials.verify(String(password || ''), user.passwordHash, user.salt || null)) {
          return json(401, { error: '用户名或密码错误' });
        }
        if (user.disabled) {
          return json(403, { error: '账号未开通：不在登录名单内，请联系管理员', code: 'ACCOUNT_DISABLED' });
        }
        const token = crypto.randomBytes(24).toString('hex');
        if (user.salt) {
          user.passwordHash = await credentials.hash(String(password || ''));
          delete user.salt;
        }
        db.sessions[digest(token)] = { userId: user.id, createdAt: Date.now() };
        saveDb();
        return json(200, { token, user: publicUser(user) });
      }
      if (p === '/api/logout' && req.method === 'POST') {
        const h = req.headers['authorization'] || '';
        const token = h.startsWith('Bearer ') ? h.slice(7) : '';
        if (token) { delete db.sessions[digest(token)]; saveDb(); }
        return json(200, { ok: true });
      }

      const h = req.headers['authorization'] || '';
      const token = h.startsWith('Bearer ') ? h.slice(7) : '';
      const session = token && db.sessions[digest(token)];
      const personnel = db.users.find((x) => x.id === (identity?.id ?? session?.userId) && !x.disabled);
      const user = personnel && identity ? { ...personnel, username: identity.username,
        mustChangePwd: identity.mustChangePassword, unifiedCredentials: true } : personnel;

      if (!user) return json(401, { error: '未登录' });
      if (user.mustChangePwd && !['/api/me', '/api/changepwd', '/api/logout'].includes(p)) {
        return json(403, { error: '首次登录请先修改密码', code: 'PWD_CHANGE_REQUIRED' });
      }
      if (!['/api/me', '/api/changepwd'].includes(p)) activeSites(user, u.searchParams.get('site'));

      if (p === '/api/me') return json(200, { user: publicUser(user), today: today() });

      if (p === '/api/changepwd' && req.method === 'POST') {
        const b = req.body;
        const np = String(b.newPassword || '');
        if (!b.oldPassword || !await credentials.verify(String(b.oldPassword), user.passwordHash, user.salt || null)) {
          return json(400, { error: '旧密码不正确' });
        }
        if (np.length < 6) return json(400, { error: '新密码至少 6 位' });
        if (np === '123456') return json(400, { error: '新密码不能是初始密码 123456' });
        if (np === String(b.oldPassword)) return json(400, { error: '新密码不能与旧密码相同' });
        user.passwordHash = await credentials.hash(np);
        delete user.salt;
        user.mustChangePwd = false;
        saveDb();
        return json(200, { ok: true, user: publicUser(user) });
      }

      if (p === '/api/bootstrap') {
        const site = activeSites(user, u.searchParams.get('site') || '');
        const onSite = (x) => userSites(x).indexOf(site) > -1;
        const team = db.users.filter((x) => x.repairTeam).map((x) => x.name);
        const leaders = db.users.filter((x) => x.repairLeader).map((x) => x.name);
        const depts = Array.from(new Set(DEPT_DEFAULT.concat(db.users.map((x) => x.dept).filter(Boolean))));
        return json(200, {
          statuses: REPAIR_STATUS, abnormalTypes: REPAIR_ABNORMAL, site: REPAIR_SITE,
          sites: SITES, curSite: site,
          team, leaders, labels: LABEL, depts,
          caps: capabilities(user, site), me: publicUser(user),
          sla: { replyDays: SLA_REPLY_DAYS, trialDays: SLA_TRIAL_DAYS, confirmDays: SLA_CONFIRM_DAYS },
          /* 界面直接按这份清单渲染「谁能改哪一栏」，与后端判权同源，不会各说各话。
             按当前平台取矩阵：压铸用 WRITE_BY_ROLE_YZ（计划组无写入列，过滤掉空角色组） */
          writeMatrix: Object.keys(writeMatrixOf(site)).map((r) => ({
            role: r,
            fields: writeMatrixOf(site)[r].map((k) => ({ k, label: LABEL[k] || k })),
            count: writeMatrixOf(site)[r].length
          })).filter((g) => g.count > 0),
          writeComputed: WRITE_COMPUTED,
          writeStrict: WR_STRICT,
          myWriteRole: writeRoleOf(user, site),
          /* 派工权人（模房名单）与可派给的维修人员（维修组 + 模房名单本人）——按当前平台过滤 */
          dispatchers: db.users.filter((x) => writeRoleOf(x, site) === '模房' && onSite(x) && !x.disabled).map((x) => x.name),
          repairers: db.users.filter((x) => (x.repairTeam || writeRoleOf(x, site) === '模房') && onSite(x) && !x.disabled).map((x) => x.name),
          repairerOptions: db.users.filter((x) => (x.repairTeam || writeRoleOf(x, site) === '模房') && onSite(x) && !x.disabled).map((x) => ({ id: x.id, name: x.name })),
          today: today()
        });
      }

      // 分页查询按厂区取数；其余单号路由在业务处理前先核对工单所属厂区。
      const repairRoute = p.match(/^\/api\/repairs\/([\w-]+)(?:\/|$)/);
      if (repairRoute && !queries) {
        const repair = db.repairs.find((item) => item.id === repairRoute[1]);
        if (!repair || repairSite(repair) !== activeSites(user, u.searchParams.get('site'))) {
          return json(404, { error: '修模单不存在' });
        }
      }

      /* 工作台统计 */
      if (p === '/api/stats') {
        const t = today();
        const site = activeSites(user, u.searchParams.get('site') || '');
        if (queries) db.repairs = await queries.statsRows(site);
        const month = t.slice(0, 7);
        const weekStart = addDays(t, -6);
        const fbm = firstByMoldMap(site);
        const all = (db.repairs || []).filter((r) => repairSite(r) === site);
        const byStatus = {};
        REPAIR_STATUS.forEach((s) => { byStatus[s] = 0; });
        all.forEach((r) => { byStatus[repairStatus(r)]++; });
        const byType = {};
        all.forEach((r) => { const k = r.abnormalType || '待补'; byType[k] = (byType[k] || 0) + 1; });
        const trend = {};
        for (let i = 13; i >= 0; i--) trend[addDays(t, -i)] = { open: 0, close: 0 };
        all.forEach((r) => {
          if (r.openDate && trend[r.openDate]) trend[r.openDate].open++;
          if (r.result === 'OK' && r.confirmDate && trend[r.confirmDate]) trend[r.confirmDate].close++;
        });

        const openRows = all.filter((r) => ['已结案', '待返修'].indexOf(repairStatus(r)) < 0);
        // 按维修人
        const groups = {};
        all.forEach((r) => { const k = r.repairer || '未派单'; (groups[k] = groups[k] || []).push(r); });
        const byRepairer = Object.keys(groups).map((k) => Object.assign({ name: k }, repairMetrics(groups[k], fbm)))
          .sort((a, b) => b.orders - a.orders);
        // 按异常类型：看是设计问题还是生产损坏
        const typeStats = Object.keys(byType).map((k) => {
          const rows = all.filter((r) => (r.abnormalType || '待补') === k);
          const m = repairMetrics(rows, fbm);
          return { name: k, orders: rows.length, open: m.open, okRate: m.okRate, firstPass: m.firstPass.rate };
        }).sort((a, b) => b.orders - a.orders);
        // 近 6 个月趋势
        const byMonth = [];
        for (let i = 5; i >= 0; i--) {
          const dt = new Date(t.slice(0, 4), parseInt(t.slice(5, 7), 10) - 1 - i, 1);
          const mm = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
          const rows = all.filter((r) => (r.openDate || '').slice(0, 7) === mm);
          byMonth.push(Object.assign({ month: mm }, repairMetrics(rows, fbm)));
        }
        // 高频返修模具
        const moldMap = {};
        all.forEach((r) => {
          const k = moldKey(r);
          const g = moldMap[k] || (moldMap[k] = { moldNo: k, partName: r.partName || '', orders: 0, ng: 0, open: 0, repairers: [] });
          g.orders++;
          if (r.result === 'NG') g.ng++;
          if (['已结案', '待返修'].indexOf(repairStatus(r)) < 0) g.open++;
          if (r.repairer && g.repairers.indexOf(r.repairer) < 0) g.repairers.push(r.repairer);
          if (!g.partName && r.partName) g.partName = r.partName;
        });
        const topMolds = Object.values(moldMap).sort((a, b) => b.orders - a.orders).slice(0, 10);
        // 超期最久的在修单：工作台直接可跟进，不必再去台账筛
        const overdueTop = openRows
          .filter((r) => r.reqDate && r.reqDate < t)
          .map((r) => ({ r, days: dayDiff(r.reqDate, t) }))
          .sort((a, b) => b.days - a.days)
          .slice(0, 5)
          .map((o) => ({
            id: o.r.id, no: o.r.no, moldNo: o.r.moldNo, partNo: o.r.partNo || '', partName: o.r.partName || '',
            status: repairStatus(o.r), result: o.r.result || '', repairer: o.r.repairer || '未派单', days: o.days, reqDate: o.r.reqDate
          }));

        // 特急模具：按「企划要求完成日」排先后（时间早的排在前面＝急忙顺序），没填的排最后
        const planDateOf = (r) => r.reqDate || r.urgentDate || '';
        const urgentList = openRows
          .filter((r) => r.priority === '特急')
          /* 2026-11-24 反馈：特急时间点并入企划要求完成日；历史单无企划日时回退到旧字段 */
          .sort((a, b) => {
            const ua = planDateOf(a), ub = planDateOf(b);
            if (ua && ub) return ua.localeCompare(ub) || (a.openDate || '').localeCompare(b.openDate || '');
            if (ua) return -1;
            if (ub) return 1;
            return (a.openDate || '').localeCompare(b.openDate || '');
          })
          .slice(0, 12)
          .map((r) => ({
            id: r.id, no: r.no, moldNo: r.moldNo, partNo: r.partNo || '', partName: r.partName || '',
            status: repairStatus(r), result: r.result || '', repairer: r.repairer || '未派单',
            planDate: planDateOf(r), urgentDate: r.urgentDate || '', reqDate: r.reqDate || '',
            daysLeft: planDateOf(r) ? dayDiff(t, planDateOf(r)) : null,
            ageDays: r.openDate ? dayDiff(r.openDate, t) : null
          }));

        // 部门协同：同时看「承接」（维修人所属部门）与「报修」（单据报修部门），两侧都按事实统计
        const deptNames = Array.from(new Set(
          db.users.map((x) => x.dept).filter(Boolean)
            .concat(all.map((r) => r.dept).filter(Boolean))
        ));
        const byDept = deptNames.map((d) => {
          const fixRows = all.filter((r) => r.repairer && deptOf(r.repairer) === d);
          const repRows = all.filter((r) => r.dept === d);
          const fm = repairMetrics(fixRows, fbm);
          const rm = repairMetrics(repRows, fbm);
          const acc = repRows.filter((r) => r.acceptResult);
          return {
            dept: d,
            headcount: db.users.filter((x) => x.dept === d).length,
            fixOrders: fixRows.length, fixOpen: fm.open, fixOverdue: fm.overdueClose,
            reply: fm.reply.rate, promise: fm.promise.rate, plan: fm.plan.rate,
            ng: fixRows.filter((r) => r.result === 'NG').length,
            repOrders: repRows.length, repOpen: rm.open,
            acceptRate: acc.length ? rate(acc.filter((r) => r.acceptResult === '合格').length, acc.length) : null,
            acceptCover: rate(acc.length, repRows.filter((r) => r.result === 'OK').length)
          };
        }).sort((a, b) => (b.fixOrders + b.repOrders) - (a.fixOrders + a.repOrders));
        // 未派单单独一行，避免被算进任何部门
        const unassigned = all.filter((r) => !r.repairer);

        // 报修来源部门（新单才有 dept，历史导入单为空，不推算）
        const byReportDept = {};
        all.forEach((r) => { const k = r.dept || '待补（历史单）'; byReportDept[k] = (byReportDept[k] || 0) + 1; });

        return json(200, {
          today: t, site, total: all.length,
          byStatus, byType, typeStats, trend,
          weekNew: all.filter((r) => r.openDate && r.openDate >= weekStart).length,
          monthNew: all.filter((r) => (r.openDate || '').slice(0, 7) === month).length,
          closedThisMonth: all.filter((r) => r.result === 'OK' && (r.confirmDate || '').slice(0, 7) === month).length,
          openNow: openRows.length,
          overdueReply: openRows.filter((r) => repairSla(r).overdueReply).length,
          overdueClose: openRows.filter((r) => repairSla(r).overdueClose).length,
          urged: openRows.filter((r) => (r.urgeCount || 0) > 0).length,
          metrics: repairMetrics(all, fbm),
          byRepairer, byMonth, topMolds, overdueTop, urgentList, byDept, byReportDept,
          unassigned: unassigned.length,
          todoCounts: (await loadTodo(user, site, true, queries)).counts
        });
      }

      /* 考核汇总：一次返回所选年份的逐月 + 年度累计，前端切换视图不重复取数 */
      if (p === '/api/assess') {
        const y = /^\d{4}$/.test(u.searchParams.get('year') || '') ? u.searchParams.get('year') : today().slice(0, 4);
        const basis = u.searchParams.get('basis') === 'confirm' ? 'confirm' : 'open';
        const site = activeSites(user, u.searchParams.get('site') || '');
        return json(200, assessData(y, basis, site));
      }

      /* 原表口径：逐日开单/按时回复/按时回复率 + 按周在修 + 五列判定汇总 */
      if (p === '/api/native-report') {
        const days = Math.min(parseInt(u.searchParams.get('days') || '30', 10) || 30, 180);
        const site = activeSites(user, u.searchParams.get('site') || '');
        const all = (db.repairs || []).filter((r) => repairSite(r) === site);
        const t = today();
        /* 逐日（照搬第二张表：按开单日期归集，按时＝N 为「是」） */
        const daily = [];
        for (let i = days - 1; i >= 0; i--) {
          const d = addDays(t, -i);
          const rows = all.filter((r) => r.openDate === d);
          const judged = rows.map(repairJudge).filter((g) => g.n !== '');
          const yes = judged.filter((g) => g.n === '是').length;
          daily.push({ date: d, open: rows.length, judged: judged.length, onTime: yes,
            rate: judged.length ? rate(yes, judged.length) : null });
        }
        /* 按周在修（原表 Y 列右侧的 W01…W47 甘特区，这里做等价汇总） */
        const weekly = [];
        for (let i = 11; i >= 0; i--) {
          const ref = addDays(t, -i * 7);
          const wk = weekInfo(ref);
          const start = (function () {
            const dt = new Date(ref + 'T00:00:00Z');
            const off = (dt.getUTCDay() + 6) % 7;
            return addDays(ref, -off);
          })();
          const end = addDays(start, 6);
          const opened = all.filter((r) => r.openDate && r.openDate >= start && r.openDate <= end).length;
          const closed = all.filter((r) => r.confirmDate && r.confirmDate >= start && r.confirmDate <= end && r.result === 'OK').length;
          const backlog = all.filter((r) => r.openDate && r.openDate <= end
            && (!r.confirmDate || r.confirmDate > end) && ['已结案'].indexOf(repairStatus(r)) < 0).length;
          weekly.push({ key: wk.key, label: wk.label, start, end, opened, closed, backlog });
        }
        const sum = judgeSummary(all);
        /* 分部门判定（承接部门） */
        const dmap = {};
        all.forEach((r) => { const k = r.repairer ? deptOf(r.repairer) : '未派单'; (dmap[k] = dmap[k] || []).push(r); });
        const byDeptJudge = Object.keys(dmap).map((k) => Object.assign({ dept: k }, judgeSummary(dmap[k])))
          .sort((a, b) => b.total - a.total);
        return json(200, {
          today: t, days, site, daily, weekly, summary: sum, byDeptJudge,
          labels: { pr: '承诺是否达成（到车间≤模房承诺完成日）★考核重点', n: '按模房首次回复时间是否按时',
            t: '按企划要求时间是否按时', u: '车间试模是否及时', v: '确认是否及时', w: '首次回复是否跳票' }
        });
      }

      /* 按期间汇总 */
      if (p === '/api/summary') {
        const qs = u.searchParams;
        const g = qs.get('gran') || 'month';
        const gran = ['day', 'week', 'month', 'year'].indexOf(g) > -1 ? g : 'month';
        const limit = Math.min(parseInt(qs.get('limit') || '0', 10) || 0, 200);
        const from = qs.get('from') || '', to = qs.get('to') || '';
        const site = activeSites(user, qs.get('site') || '');
        if (queries) {
          const summary = await queries.ledgerSummary(site);
          return json(200, { ...summary, today: today(), site, granularity: 'month' });
        }
        const fbm = firstByMoldMap(site);
        const groups = {}, labels = {};
        (db.repairs || []).forEach((r) => {
          if (site && repairSite(r) !== site) return;
          if (!r.openDate) return;
          if (from && r.openDate < from) return;
          if (to && r.openDate > to) return;
          const b = bucketOf(r.openDate, gran);
          if (!b) return;
          (groups[b.key] = groups[b.key] || []).push(r);
          labels[b.key] = b.label;
        });
        let keys = Object.keys(groups).sort().reverse();
        const bucketCount = keys.length;
        if (limit) keys = keys.slice(0, limit);
        const buckets = keys.map((k) => Object.assign({ key: k, label: labels[k] }, repairMetrics(groups[k], fbm)));
        const all = [];
        Object.keys(groups).forEach((k) => { all.push.apply(all, groups[k]); });
        return json(200, { today: today(), site, granularity: gran, bucketCount, buckets, totals: repairMetrics(all, fbm) });
      }

      /* 我的待办 */
      if (p === '/api/todo') {
        const site = activeSites(user, u.searchParams.get('site') || '');
        return json(200, await loadTodo(user, site, u.searchParams.get('countsOnly') === '1', queries));
      }

      /* 按模具归集 */
      if (p === '/api/repair-molds') {
        const qs = u.searchParams;
        const site = activeSites(user, qs.get('site') || '');
        const kw = (qs.get('q') || '').trim().toLowerCase();
        const onlyOpen = qs.get('open') === '1';
        const map = {};
        (db.repairs || []).forEach((r) => {
          if (site && repairSite(r) !== site) return;
          const k = moldKey(r);
          const g = map[k] || (map[k] = {
            moldNo: k, partNo: r.partNo || '', partName: r.partName || '',
            orders: 0, open: 0, ng: 0, lastOpen: '', lastStatus: '', repairers: [], lastNo: ''
          });
          g.orders++;
          const st = repairStatus(r);
          if (['已结案', '待返修'].indexOf(st) < 0) g.open++;
          if (r.result === 'NG') g.ng++;
          if ((r.openDate || '') >= (g.lastOpen || '')) { g.lastOpen = r.openDate || ''; g.lastStatus = st; g.lastNo = r.no; }
          if (r.partName && !g.partName) g.partName = r.partName;
          if (r.repairer && g.repairers.indexOf(r.repairer) < 0) g.repairers.push(r.repairer);
        });
        let list = Object.values(map);
        if (onlyOpen) list = list.filter((g) => g.open > 0);
        if (kw) list = list.filter((g) => [g.moldNo, g.partNo, g.partName].join(' ').toLowerCase().indexOf(kw) > -1);
        list.sort((a, b) => (b.open - a.open) || (b.lastOpen || '').localeCompare(a.lastOpen || ''));
        return json(200, { site, total: list.length, molds: list.slice(0, 300) });
      }

      /* 周在修：按周看哪些模具在修（等效原表 AA 起 W47… 的周计划列）
         周期口径：W1 起自 2025-12-26（周五），每周 周五→周四，与原始报表 W47=11/13-11/19 对齐。
         在修区间＝开单日期 →（模具到车间 或 试模确认 或 今天），落在哪周就显示在哪周。 */
      if (p === '/api/week-plan') {
        const qs = u.searchParams;
        const site = activeSites(user, qs.get('site') || '');
        /* 计划日期视图（2026-11-24 按原始报表批注改版：去掉周的显示，以计划要求的日期显示，由计划写入）。
           每行一张修模单，不再返回 Wxx 周列；「企划要求完成日」「修模顺序」由计划在行内直接填。
           2026-11-24 反馈：「特急时间点」列已并入「企划要求完成日」，不再单独显示。
           修模顺序＝原表 L 列：一格「特急」或 1/2/3，平台上拆成 priority（特急标记）+ queueNo（数字序号），
           展示与编辑合成一格；排序＝特急最前，然后 1→2→3，同一顺序内按欠料日期排
           （2026-11-24 页面文案按计划罗萍批注改为「按欠料日期排序」；平台目前以「企划要求完成日」
            作为该日期字段，原表 W* 周列下的欠料日期尚未导入，若需按周列日期排需另做）。 */
        if (qs.get('mode') === 'date') {
          const dept = qs.get('dept') || '';
          const repairer = qs.get('repairer') || '';
          const kw = (qs.get('q') || '').trim().toLowerCase();
          const onlyOpen = qs.get('open') === '1';
          const sort0 = qs.get('sort') || 'req';
          /* 2026-11-24 罗萍反馈：特急时间点并入企划要求完成日，旧的「按特急时间点」排序等价按企划要求日 */
          const sort = sort0 === 'urgent' ? 'req' : sort0;
          const canPlan = capabilities(user, site).admin || writeRoleOf(user, site) === '计划';
          const t = today();
          const list = [];
          (db.repairs || []).forEach((r) => {
            if (site && repairSite(r) !== site) return;
            if (dept && (r.dept || '') !== dept) return;
            if (repairer && (r.repairer || '') !== repairer) return;
            const st = repairStatus(r);
            if (onlyOpen && ['已结案', '待返修'].indexOf(st) > -1) return;
            if (kw && [r.no, r.moldNo, r.partNo, r.partName, r.defect].join(' ').toLowerCase().indexOf(kw) < 0) return;
            const open = ['已结案', '待返修'].indexOf(st) < 0;
            const seq = r.priority === '特急' ? '特急' : (r.queueNo === 0 || r.queueNo ? String(r.queueNo) : '');
            list.push({
              id: r.id, no: r.no || '', moldNo: r.moldNo || '', partNo: r.partNo || '', partName: r.partName || '',
              dept: r.dept || '', repairer: r.repairer || '', status: st, priority: r.priority || '',
              queueNo: r.queueNo === 0 || r.queueNo ? r.queueNo : '', seq,
              /* 模具状态＝原表红色 R 列（模具报试 OK-NG），只有 OK / NG / 空白 三种，下标制工 */
              result: r.result || '',
              /* 前端判定能否填模具状态：没有试模/确认日期时下拉禁用（与服务端校验同口径） */
              trialDate: r.trialDate || '', confirmDate: r.confirmDate || '',
              urgentDate: r.urgentDate || '', reqDate: r.reqDate || '', openDate: r.openDate || '',
              overdue: !!(open && r.reqDate && r.reqDate < t),
              canUrgent: canPlan, canReq: canPlan && open, canSeq: canPlan
            });
          });
          const EMPTY = '\uffff';
          const seqRank = (x) => x.priority === '特急' ? 0 : (/^\d+$/.test(String(x.queueNo)) ? 1 + Number(x.queueNo) : 99);
          if (sort === 'seq') {
            /* 特急 → 1 → 2 → 3 → 未排；同一顺序内按「企划要求完成日」先后排
               （2026-11-24 反馈：原「特急时间点」已并入企划要求完成日，历史单回退到旧字段） */
            const planDate = (x) => x.reqDate || x.urgentDate || EMPTY;
            list.sort((a, b) => (seqRank(a) - seqRank(b)) ||
              planDate(a).localeCompare(planDate(b)) ||
              (a.no || a.id).localeCompare(b.no || b.id));
          } else {
            list.sort((a, b) => {
              const ka = (a[sort] || EMPTY) + ' ' + (a.no || a.id);
              const kb = (b[sort] || EMPTY) + ' ' + (b.no || b.id);
              return sort === 'open' ? kb.localeCompare(ka) : ka.localeCompare(kb);
            });
          }
          /* canResult 逐单按 repairPerm 判（试模/品质在待试模·待确认·待判定节点、制工同节点、管理员），
             只算最终返回的前 600 行，避免对全量 2000+ 单重复算权限 */
          const rows = list.slice(0, 600);
          const rawById = new Map((db.repairs || []).map((r) => [r.id, r]));
          rows.forEach((row) => {
            const r = rawById.get(row.id);
            row.canResult = !!(r && repairPerm(user, r).fields.indexOf('result') > -1);
          });
          return json(200, { mode: 'date', site, rows, total: list.length, today: t, canPlan });
        }
        const w1 = Math.max(1, Math.min(60, parseInt(qs.get('w1') || '1', 10) || 1));
        const w2 = Math.max(w1, Math.min(60, parseInt(qs.get('w2') || String(w1), 10) || w1));
        if (w2 - w1 > 52) return json(400, { error: '一次最多查看 53 周（整年）' });
        const weeks = [];
        for (let i = w1; i <= w2; i++) {
          const start = addDays(WEEK_ANCHOR, (i - 1) * 7);
          const end = addDays(start, 6);
          weeks.push({ w: i, start, end, label: 'W' + i, range: start.slice(5).replace('-', '/') + '-' + end.slice(5).replace('-', '/') });
        }
        const dept = qs.get('dept') || '';
        const repairer = qs.get('repairer') || '';
        const kw = (qs.get('q') || '').trim().toLowerCase();
        const onlyOpen = qs.get('open') === '1';
        const t = today();
        const rowsMap = new Map();
        (db.repairs || []).forEach((r) => {
          if (site && repairSite(r) !== site) return;
          if (dept && (r.dept || '') !== dept) return;
          if (repairer && (r.repairer || '') !== repairer) return;
          const st = repairStatus(r);
          if (onlyOpen && ['已结案', '待返修'].indexOf(st) > -1) return;
          if (kw && [r.no, r.moldNo, r.partNo, r.partName, r.defect].join(' ').toLowerCase().indexOf(kw) < 0) return;
          /* 周占用全自动推算：开单日期 →（模具到车间 / 试模确认 / 今天），落在哪周就显示在哪周。
             周块不做人工填写 —— 计划只需要在单上给「几号要」（特急时间点）与企划要求完成日 */
          if (!r.openDate) return;
          const close = r.confirmDate || r.arriveDate || t;
          if (close < r.openDate) return;
          const hit = weeks.filter((w) => r.openDate <= w.end && close >= w.start);
          if (!hit.length) return;
          const key = moldKey(r);
          let row = rowsMap.get(key);
          if (!row) {
            row = { key, moldNo: r.moldNo || '', partNo: r.partNo || '', partName: r.partName || '', orders: 0, cells: {} };
            rowsMap.set(key, row);
          }
          row.orders++;
          hit.forEach((w) => {
            const state = r.arriveDate && w.start > r.arriveDate ? '待试模' : '在修';
            const cur = row.cells[w.w];
            if (!cur || (cur.state === '待试模' && state === '在修')) {
              row.cells[w.w] = { state, id: r.id, repairer: r.repairer || '', status: st };
            }
          });
        });
        const rows = Array.from(rowsMap.values())
          .sort((a, b) => (b.orders - a.orders) || a.key.localeCompare(b.key));
        return json(200, { weeks, site, rows: rows.slice(0, 400), total: rows.length, anchor: WEEK_ANCHOR, today: t });
      }

      /* 台账列表：筛选口径见 filteredRepairs（与 CSV 导出共用） */
      if (p === '/api/repairs' && req.method === 'GET') {
        if (queries) {
          const site = activeSites(user, u.searchParams.get('site'));
          const page = await queries.page(u.searchParams, site, user.name, today());
          return json(200, { ...page, repairs: page.repairs.map((r) => repairView(user, r)), today: today() });
        }
        const limit = Math.min(parseInt(u.searchParams.get('limit') || '60', 10) || 60, 300);
        const offset = Math.max(parseInt(u.searchParams.get('offset') || '0', 10) || 0, 0);
        const list = filteredRepairs(u.searchParams, user);
        return json(200, { total: list.length, offset, limit, repairs: list.slice(offset, offset + limit), today: today() });
      }

      /* 开单：各部门人员都可以提报修 */
      if (p === '/api/repairs' && req.method === 'POST') {
        const b0 = req.body;
        /* 双平台：开单跟随请求 site（须在本人可进平台内），默认注塑 */
        const site = activeSites(user, String(b0.site || '').trim());
        const caps0 = capabilities(user, site);
        const wr0 = writeRoleOf(user, site);
        /* 清单口径：开单（B~I 列）归制工组，管理员不受限 */
        if (wr0 !== '制工' && !caps0.admin) {
          return json(403, {
            error: '开单（新增维修单）的写入权归「制工」。你在「' + site + '」平台的写入角色：' + (wr0 || '未分配（查阅）') + '，如需开单请联系管理员。'
          });
        }
        const b = b0;
        const partNo = String(b.partNo || '').trim();
        const partName = String(b.partName || '').trim();
        const defect = String(b.defect || '').trim();
        if (!partNo && !partName && !defect) return json(400, { error: '请至少填写品号 / 品名 / 问题描述' });
        if (b.abnormalType && REPAIR_ABNORMAL.indexOf(b.abnormalType) < 0) return json(400, { error: '异常分类不在可选范围' });
        const t = today();
        /* 单号 / 模具编号：由制工按原始报表手填，允许留空（后续在原单里补录）。
           平台不再自动编号——自动生成的 Z年月-序号 与原始报表对不上，反而误导。 */
        const no = String(b.no || '').trim();
        const moldNo = String(b.moldNo || '').trim();
        if (no && db.repairs.some((x) => x.no === no && repairSite(x) === site)) {
          return json(400, { error: '单号 ' + no + ' 已存在，请核对后重填（或留空）' });
        }
        const r = {
          id: 'r_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
          no, moldNo, site,
          partNo, partName, abnormalType: b.abnormalType || '', priority: b.priority === '特急' ? '特急' : '普通',
          queueNo: null, defect, openDate: /^\d{4}-\d{2}-\d{2}$/.test(b.openDate || '') ? b.openDate : t,
          reporter: String(b.reporter || user.name).trim(), repairer: String(b.repairer || '').trim(), confirmer: '',
          reqDate: /^\d{4}-\d{2}-\d{2}$/.test(b.reqDate || '') ? b.reqDate : '',
          /* 特急时间点归计划出；制工开单只标特急，时间点留空等计划补 */
          urgentDate: (caps0.admin || wr0 === '计划') && /^\d{4}-\d{2}-\d{2}$/.test(b.urgentDate || '') ? b.urgentDate : '',
          firstReplyDate: '', replyDate: '', arriveDate: '', trialDate: '', confirmDate: '',
          result: '', cause: '', action: '', remark: String(b.remark || '').trim(),
          reporter: String(b.reporter || user.name).trim(), dept: String(b.dept || user.dept || '').trim(),
          acceptDate: '', acceptResult: '', acceptRemark: '', urgeCount: 0, lastUrgeAt: '',
          status: '待接单', source: 'web', srcRow: 0, createdAt: t, updatedAt: t, updatedBy: user.name,
          log: [{ at: new Date().toISOString(), by: user.name, action: '开单（' + (user.dept || '部门待补') + '）' }]
        };
        r.status = repairStatus(r);
        db.repairs.push(r);
        saveDb();
        return json(200, { repair: repairView(user, r) });
      }

      /* 接单 */
      const rClaim = p.match(/^\/api\/repairs\/([\w-]+)\/claim$/);
      if (rClaim && req.method === 'POST') {
        const r = db.repairs.find((x) => x.id === rClaim[1]);
        if (!r) return json(404, { error: '修模单不存在' });
        if (r.repairer) return json(400, { error: '该单已由 ' + r.repairer + ' 接单' });
        /* 派工权归模房名单（wr=模房 的人），管理员不限；角色按该单所属平台取 */
        const rSite = repairSite(r);
        if (writeRoleOf(user, rSite) !== '模房' && !capabilities(user, rSite).admin) {
          const dsp = db.users.filter((x) => writeRoleOf(x, rSite) === '模房' && !x.disabled).map((x) => x.name).join('、');
          return json(403, { error: '「模具维修人员」由模房名单（' + dsp + '）填写，如需代接请联系管理员' });
        }
        r.repairer = user.name;
        r.status = repairStatus(r);
        r.updatedAt = today(); r.updatedBy = user.name;
        (r.log = r.log || []).push({ at: new Date().toISOString(), by: user.name, action: '接单' });
        saveDb();
        return json(200, { repair: repairView(user, r) });
      }

      /* 催办：报修方对在修单按一次，模房待办里会排在前面 */
      const rUrge = p.match(/^\/api\/repairs\/([\w-]+)\/urge$/);
      if (rUrge && req.method === 'POST') {
        const r = db.repairs.find((x) => x.id === rUrge[1]);
        if (!r) return json(404, { error: '修模单不存在' });
        const st = repairStatus(r);
        if (['已结案', '待返修'].indexOf(st) > -1) return json(400, { error: '该单已结束，无需催办' });
        const mine = r.reporter === user.name || (user.dept && r.dept === user.dept) || capabilities(user).manage;
        if (!mine) return json(403, { error: '只有报修人/报修部门可以催办' });
        r.urgeCount = (r.urgeCount || 0) + 1;
        r.lastUrgeAt = new Date().toISOString();
        r.updatedAt = today(); r.updatedBy = user.name;
        (r.log = r.log || []).push({ at: r.lastUrgeAt, by: user.name, action: '催办（第 ' + r.urgeCount + ' 次）' });
        saveDb();
        return json(200, { repair: repairView(user, r), log: (r.log || []).slice(-30).reverse() });
      }

      /* 验收：报修部门对已修完的单做「合格/不合格」，不合格退回待返修 */
      const rAccept = p.match(/^\/api\/repairs\/([\w-]+)\/accept$/);
      if (rAccept && req.method === 'POST') {
        const r = db.repairs.find((x) => x.id === rAccept[1]);
        if (!r) return json(404, { error: '修模单不存在' });
        const b = req.body;
        const result = String(b.result || '').trim();
        if (['合格', '不合格'].indexOf(result) < 0) return json(400, { error: '验收结论只能是 合格 / 不合格' });
        const st = repairStatus(r);
        const mine = r.reporter === user.name || (user.dept && r.dept === user.dept) || capabilities(user).manage;
        if (!mine) return json(403, { error: '只有报修人/报修部门可以验收' });
        if (st === '已结案' && r.acceptResult === '合格') return json(400, { error: '该单已验收合格，无需重复验收' });
        if (['待接单', '已接单', '维修中', '待试模', '待确认', '待判定'].indexOf(st) > -1) {
          return json(400, { error: '该单尚未修完（当前 ' + st + '），不能验收' });
        }
        r.acceptResult = result;
        r.acceptDate = /^\d{4}-\d{2}-\d{2}$/.test(b.acceptDate || '') ? b.acceptDate : today();
        r.acceptRemark = String(b.remark || '').trim();
        if (result === '不合格') {
          // 退回：结论置 NG，状态自然回到「待返修」，由模房重新接单
          r.result = 'NG';
          r.cause = String(b.cause || r.cause || '').trim();
        }
        r.updatedAt = today(); r.updatedBy = user.name;
        (r.log = r.log || []).push({
          at: new Date().toISOString(), by: user.name,
          action: '验收' + result + (r.acceptRemark ? '：' + r.acceptRemark : '')
        });
        saveDb();
        return json(200, { repair: repairView(user, r), log: (r.log || []).slice(-30).reverse() });
      }

      /* 人员与部门：主管/管理员可维护，普通人员只读。
         权限按平台独立展示：?site=压铸 看压铸写入角色（wrYz），不传看注塑（wr）——两平台口径不混用 */
      if (p === '/api/users' && req.method === 'GET') {
        const caps = capabilities(user);
        const site = activeSites(user, u.searchParams.get('site') || '');
        /* 一次性扫单，给每个人算 报单/承接/在修 三个工作量（只算当前平台的单），避免前端 N 次请求 */
        const work = {};
        const slot = (k) => (work[k] = work[k] || { report: 0, carry: 0, open: 0, late: 0 });
        db.repairs.forEach((r) => {
          if (repairSite(r) !== site) return;
          if (r.reporter) slot(r.reporter).report++;
          if (r.repairer) {
            const st = repairStatus(r);
            slot(r.repairer).carry++;
            if (st !== '已结案' && st !== '待返修') {
              slot(r.repairer).open++;
              if (repairSla(r).overdueClose) slot(r.repairer).late++;
            }
          }
        });
        const list = db.users.map((x) => ({
          id: x.id, username: x.username, name: x.name, dept: x.dept || '', title: x.title || '',
          empNo: x.empNo || '', role: x.role, roles: x.roles || [],
          site: x.site || '注塑', sites: userSites(x),
          admin: !!x.admin, repairTeam: !!x.repairTeam, repairLeader: !!x.repairLeader,
          /* wr = 当前平台的写入角色（压铸取 wrYz）；wrRaw = 当前平台原始配置；wrZs/wrYz 保留双平台原始值供编辑 */
          wr: writeRoleOf(x, site), wrRaw: site === '压铸' ? (x.wrYz || '') : (x.wr || ''),
          wrZs: x.wr || '', wrYz: x.wrYz || '', mustChangePwd: !!x.mustChangePwd,
          disabled: !!x.disabled,
          caps: capabilities(x, site), why: capsWhy(x, site),
          work: work[x.name] || { report: 0, carry: 0, open: 0, late: 0 }
        }));
        return json(200, {
          users: list, canManage: caps.manage, canAdmin: caps.admin,
          sites: SITES, curSite: site,
          depts: Array.from(new Set(DEPT_DEFAULT.concat(list.map((x) => x.dept).filter(Boolean))))
        });
      }

      /* 新建账号：主管可建普通人员，管理员标记只有管理员能给 */
      if (p === '/api/users' && req.method === 'POST') {
        if (!capabilities(user).manage) return json(403, { error: '只有主管/管理员可以新增人员' });
        const b = req.body;
        const name = String(b.name || '').trim();
        const dept = String(b.dept || '').trim();
        if (!name) return json(400, { error: '请填写姓名（姓名即登录账号）' });
        if (db.users.some((x) => x.username === name || x.name === name)) {
          return json(400, { error: '账号「' + name + '」已存在' });
        }
        if (b.admin && !capabilities(user).admin) return json(403, { error: '只有管理员可以授予管理员权限' });
        const nu = {
          id: 'u_' + crypto.randomBytes(4).toString('hex'),
          username: name, name,
          role: '员工', roles: [], empNo: String(b.empNo || '').trim(),
          dept, title: String(b.title || '').trim(),
          site: SITES.indexOf(String(b.site || '').trim()) > -1 ? String(b.site).trim() : '注塑',
          wr: ['', '制工', '模房', '计划'].indexOf(String(b.wr || '').trim()) > -1 ? String(b.wr).trim() : '',
          wrYz: ['', '制工', '模房', '计划'].indexOf(String(b.wrYz || '').trim()) > -1 ? String(b.wrYz).trim() : '',
          admin: !!b.admin, repairTeam: !!b.repairTeam, repairLeader: !!b.repairLeader,
          canCreateMolds: false, mustChangePwd: true,
          ...(db.retired?.length ? { disabled: true, pendingIdentityReview: true } : { passwordHash: await credentials.hash('123456') })
        };
        db.users.push(nu);
        saveDb();
        return json(200, { ok: true, user: publicUser(nu) });
      }

      const rUser = p.match(/^\/api\/users\/([\w-]+)$/);
      if (rUser && req.method === 'PUT') {
        if (!capabilities(user).manage) return json(403, { error: '只有主管/管理员可以维护人员与部门' });
        const t = db.users.find((x) => x.id === rUser[1]);
        if (!t) return json(404, { error: '人员不存在' });
        const b = req.body;
        const changed = [];
        if (b.dept !== undefined) { t.dept = String(b.dept).trim(); changed.push('部门'); }
        if (b.title !== undefined) { t.title = String(b.title).trim(); changed.push('岗位'); }
        if (b.wr !== undefined) {
          const wr = String(b.wr || '').trim();
          if (['', '制工', '模房', '计划'].indexOf(wr) < 0) return json(400, { error: '写入角色只能是 制工 / 模房 / 计划 或留空' });
          t.wr = wr; changed.push('写入角色' + (wr ? '=' + wr : '（清空）'));
        }
        if (b.site !== undefined) {
          const s = String(b.site || '').trim();
          if (SITES.indexOf(s) < 0) return json(400, { error: '所属平台只能是 注塑 / 压铸' });
          t.site = s; changed.push('所属平台=' + s);
        }
        if (b.wrYz !== undefined) {
          const wrYz = String(b.wrYz || '').trim();
          if (['', '制工', '模房', '计划'].indexOf(wrYz) < 0) return json(400, { error: '压铸写入角色只能是 制工 / 模房 / 计划 或留空' });
          t.wrYz = wrYz; changed.push('压铸写入角色' + (wrYz ? '=' + wrYz : '（清空·查阅）'));
        }
        if (b.sites !== undefined) {
          /* 双平台进出名单：数组或逗号分隔，均须是已知平台 */
          const arr = (Array.isArray(b.sites) ? b.sites : String(b.sites).split(','))
            .map((s) => String(s).trim()).filter((s) => SITES.indexOf(s) > -1);
          if (!arr.length) return json(400, { error: '可进平台至少要有一个（注塑 / 压铸）' });
          t.sites = arr;
          t.siteScopeExplicit = true;
          if (arr.length === 1 && !b.site) t.site = arr[0];
          changed.push('可进平台=' + arr.join('/'));
        }
        if (b.repairTeam !== undefined) { t.repairTeam = !!b.repairTeam; changed.push('维修组'); }
        if (b.repairLeader !== undefined) { t.repairLeader = !!b.repairLeader; changed.push('模房主管'); }
        if (b.admin !== undefined) {
          if (!capabilities(user).admin) return json(403, { error: '只有管理员可以授予管理员权限' });
          if (t.id === user.id && !b.admin) return json(400, { error: '不能取消自己的管理员权限' });
          t.admin = !!b.admin; changed.push('管理员');
        }
        if (b.resetPwd) {
          if (db.retired?.length) return json(403, { error: '请由统一凭据管理员重置密码' });
          if (!capabilities(user).admin) return json(403, { error: '只有管理员可以重置密码' });
          delete t.salt;
          t.passwordHash = await credentials.hash('123456');
          revokeSessions.add(t.id);
          t.mustChangePwd = true;
          changed.push('密码重置为 123456');
        }
        if (changed.length) {
          saveDb();
          return json(200, { ok: true, changed, user: { id: t.id, name: t.name, dept: t.dept || '', title: t.title || '' } });
        }
        return json(200, { ok: true, changed: [] });
      }

      const rDetail = p.match(/^\/api\/repairs\/([\w-]+)$/);
      if (rDetail && req.method === 'GET') {
        const r = queries
          ? await queries.detail(activeSites(user, u.searchParams.get('site')), rDetail[1])
          : db.repairs.find((x) => x.id === rDetail[1]);
        if (!r) return json(404, { error: '修模单不存在' });
        return json(200, { repair: repairView(user, r), log: (r.log || []).slice(-30).reverse(), today: today() });
      }
      if (rDetail && req.method === 'PUT') {
        const r = db.repairs.find((x) => x.id === rDetail[1]);
        if (!r) return json(404, { error: '修模单不存在' });
        const b = req.body;
        const perm = repairPerm(user, r);
        const dateRe = /^\d{4}-\d{2}-\d{2}$/;
        /* 第一遍：全部校验，通过后才落库，避免半截写入 */
        const pending = [];
        for (const k of REPAIR_ALL_FIELDS) {
          if (b[k] === undefined) continue;
          if (perm.fields.indexOf(k) < 0) {
            return json(403, {
              error: '当前节点（' + perm.status + '）你无权修改「' + (LABEL[k] || k) + '」',
              can: perm.fields, blocked: k
            });
          }
          const v = b[k] === null ? '' : (typeof b[k] === 'string' ? b[k].trim() : String(b[k]));
          if (REPAIR_DATE_FIELDS.indexOf(k) > -1 && v && !dateRe.test(v)) {
            return json(400, { error: (LABEL[k] || k) + ' 格式应为 YYYY-MM-DD' });
          }
          if (k === 'priority' && v && ['特急', '普通'].indexOf(v) < 0) return json(400, { error: '优先级只能是 特急 / 普通' });
          /* 修模顺序＝原表 L 列：数字 1~99 或留空；「特急」用 priority 表示，这里不重复存 */
          if (k === 'queueNo' && v && !/^\d{1,2}$/.test(v)) return json(400, { error: '修模顺序只能是 1~99 的数字或留空' });
          /* 序号统一存数字（与 Excel 导入的 number 一致），避免同值写入被判为修改、也避免类型混杂 */
          const to = k === 'queueNo' && /^\d{1,2}$/.test(v) ? Number(v) : v;
          if (k === 'result' && v && ['OK', 'NG'].indexOf(v) < 0) return json(400, { error: '模具状态只能是 OK / NG（空白即未判定）' });
          /* 2026-11-24 罗萍反馈加固：模具状态 OK/NG 是试模结果，没有「实际试模 / 试模确认」日期
             就没有判定依据，不允许填写（防止误填 OK 被联动成「已结案」）。历史已填数据不回改；
             原表导入不走此接口，不受影响；清空（空白）始终允许。 */
          if (k === 'result' && v && !r.trialDate && !r.confirmDate) {
            return json(400, { error: '该单还没有「实际试模」或「试模确认」日期，暂不能判定模具状态 OK/NG' });
          }
          if (k === 'acceptResult' && v && ['合格', '不合格'].indexOf(v) < 0) return json(400, { error: '验收结论只能是 合格 / 不合格' });
          if (k === 'abnormalType' && v && REPAIR_ABNORMAL.indexOf(v) < 0) return json(400, { error: '异常分类不在可选范围' });
          if (k === 'no' && v && db.repairs.some((x) => x.id !== r.id && x.no === v && repairSite(x) === repairSite(r))) {
            return json(400, { error: '单号 ' + v + ' 已被其他单据占用' });
          }
          pending.push({ field: k, label: LABEL[k] || k, from: r[k] || '', to });
        }
        /* 前后约束：时间不得早于开单日；回复不得晚于承诺；到车间不得早于回复 */
        const probe = Object.assign({}, r);
        pending.forEach((c) => { probe[c.field] = c.to; });
        if (probe.firstReplyDate && probe.openDate && probe.firstReplyDate < probe.openDate) {
          return json(400, { error: '首次回复不能早于开单日期' });
        }
        if (probe.replyDate && probe.openDate && probe.replyDate < probe.openDate) {
          return json(400, { error: '承诺完成日不能早于开单日期' });
        }
        if (probe.confirmDate && probe.trialDate && probe.confirmDate < probe.trialDate) {
          return json(400, { error: '试模确认不能早于实际试模' });
        }
        if (probe.trialDate && probe.arriveDate && probe.trialDate < probe.arriveDate) {
          return json(400, { error: '实际试模不能早于模具到车间' });
        }
        /* 第二遍：落库 */
        const changed = [];
        pending.forEach((c) => {
          if ((r[c.field] || '') !== c.to) {
            r[c.field] = c.to;
            changed.push(c);
          }
        });
        /* 2026-11-24 罗萍反馈：特急时间点与企划要求完成日重复，两列合一。
           改企划要求完成日（或把单标为特急）时同步 urgentDate，
           让工作台「特急模具·急忙顺序」仍按同一日期排；页面不再单独填第二列。 */
        if (r.priority === '特急' &&
            (pending.some((c) => c.field === 'reqDate') || pending.some((c) => c.field === 'priority'))) {
          const v = r.reqDate || '';
          if ((r.urgentDate || '') !== v) {
            changed.push({ field: 'urgentDate', label: '特急时间点(随企划要求完成日)', from: r.urgentDate || '', to: v });
            r.urgentDate = v;
          }
        }
        if (!changed.length) return json(200, { repair: repairView(user, r), changed: [] });
        r.status = repairStatus(r);
        r.updatedAt = today();
        r.updatedBy = user.name;
        r.log = r.log || [];
        changed.forEach((c) => r.log.push({ at: new Date().toISOString(), by: user.name, field: c.field, label: c.label, from: c.from, to: c.to }));
        if (r.log.length > 200) r.log = r.log.slice(-200);
        saveDb();
        return json(200, { repair: repairView(user, r), changed });
      }
      if (rDetail && req.method === 'DELETE') {
        if (!user.admin) return json(403, { error: '仅管理员可删除修模单' });
        const i = db.repairs.findIndex((x) => x.id === rDetail[1]);
        if (i < 0) return json(404, { error: '修模单不存在' });
        db.repairs.splice(i, 1);
        saveDb();
        return json(200, { ok: true });
      }

      /* 导出 Excel 报表（4 表：总览 / 期间汇总 / 责任组 / 逾期明细） */
      if (p === '/api/report.xlsx') {
        const gran = ['day', 'week', 'month', 'year'].indexOf(u.searchParams.get('gran')) > -1 ? u.searchParams.get('gran') : 'month';
        const site = activeSites(user, u.searchParams.get('site') || '');
        const t = today();
        const fbm = firstByMoldMap(site);
        const all = (db.repairs || []).filter((r) => repairSite(r) === site);
        const openRows = all.filter((r) => ['已结案', '待返修'].indexOf(repairStatus(r)) < 0);
        const mAll = repairMetrics(all, fbm);
        const month = t.slice(0, 7);

        const ov = openRows
          .filter((r) => r.reqDate && r.reqDate < t)
          .map((r) => ({ r, days: dayDiff(r.reqDate, t) }))
          .sort((a, b) => b.days - a.days);

        const pct = (v) => (v === null || v === undefined ? '—' : v.toFixed(1) + '%');

        const s1 = {
          name: '总览',
          title: '生产模具维护平台 · ' + site + ' · 总览（' + t + '）',
          header: ['指标', '数值', '说明'],
          widths: [24, 18, 52],
          rows: [
            ['统计截止日', t, '按北京时间'],
            ['返修单总量', { t: 'n', v: all.length }, '平台在册全部修模单'],
            ['当前在修', { t: 'n', v: openRows.length }, '状态非「已结案」「待返修」'],
            ['本月开单', { t: 'n', v: all.filter((r) => (r.openDate || '').slice(0, 7) === month).length }, month + ' 开单'],
            ['本月结案', { t: 'n', v: all.filter((r) => r.result === 'OK' && (r.confirmDate || '').slice(0, 7) === month).length }, '试模 OK 且已确认'],
            ['超期未回复', { t: 'n', v: openRows.filter((r) => repairSla(r).overdueReply).length }, '开单超 2 天未给首次回复'],
            ['超期未结案', { t: 'n', v: openRows.filter((r) => repairSla(r).overdueClose).length }, '已过企划要求完成日仍未结案'],
            ['被催办在修单', { t: 'n', v: openRows.filter((r) => (r.urgeCount || 0) > 0).length }, '报修部门点过催办且仍未结案的单'],
            ['验收合格率', (function () {
              const acc = all.filter((r) => r.acceptResult);
              return acc.length ? pct(rate(acc.filter((r) => r.acceptResult === '合格').length, acc.length)) : '—';
            })(), '平台内验收记录口径，历史导入单无验收数据'],
            ['承诺达成率（考核重点）', pct(mAll.promise.rate), mAll.promise.num + ' / ' + mAll.promise.den
              + '（到车间 ≤ 模房承诺完成日；未到期的单不进分母，另有 ' + mAll.promise.promised + ' 单已承诺）'],
            ['计划达成率（企划口径）', pct(mAll.plan.rate), mAll.plan.num + ' / ' + mAll.plan.den + '（确认日 ≤ 企划要求完成日，保留对照）'],
            ['一次通过率', pct(mAll.firstPass.rate), mAll.firstPass.num + ' / ' + mAll.firstPass.den + '（首修单试模即 OK，返修单不计入分母）'],
            ['制工回复及时率', pct(mAll.reply.rate), mAll.reply.num + ' / ' + mAll.reply.den + '（开单 2 天内回复）'],
            ['回复中位天数', mAll.reply.medianDays === null ? '—' : mAll.reply.medianDays + ' 天', '剔除早于开单及占位日期'],
            ['判定 OK 率', pct(mAll.okRate), '试模结论 OK ÷ 已判定单']
          ]
        };

        const groups = {}, labels = {};
        all.forEach((r) => {
          if (!r.openDate) return;
          const b = bucketOf(r.openDate, gran); if (!b) return;
          (groups[b.key] = groups[b.key] || []).push(r); labels[b.key] = b.label;
        });
        const keys = Object.keys(groups).sort().reverse();
        const s2rows = keys.map((k) => {
          const m = repairMetrics(groups[k], fbm);
          return [labels[k], { t: 'n', v: m.orders }, { t: 'n', v: m.judged }, { t: 'n', v: m.open },
            { t: 'n', v: m.overdueReply }, { t: 'n', v: m.overdueClose },
            pct(m.promise.rate), pct(m.plan.rate), pct(m.firstPass.rate), pct(m.reply.rate),
            m.reply.medianDays === null ? '—' : m.reply.medianDays + ' 天'];
        });
        /* 合计行单独构造（行对象带 _total 供样式识别） */
        const totalRow = ['合计', { t: 'n', v: mAll.orders }, { t: 'n', v: mAll.judged }, { t: 'n', v: mAll.open },
          { t: 'n', v: mAll.overdueReply }, { t: 'n', v: mAll.overdueClose },
          pct(mAll.promise.rate), pct(mAll.plan.rate), pct(mAll.firstPass.rate), pct(mAll.reply.rate),
          mAll.reply.medianDays === null ? '—' : mAll.reply.medianDays + ' 天'];
        totalRow._total = true;
        const s2 = {
          name: '期间汇总',
          title: '期间汇总（按开单日期归集，粒度：' + ({ day: '日', week: '周', month: '月', year: '年' }[gran]) +
            '）。承诺达成率＝到车间≤模房承诺完成日，是考核重点；计划达成率＝确认日≤企划要求完成日，保留对照',
          header: ['期间', '开单', '已判定', '在修', '超期未回复', '超期未结案', '承诺达成率', '计划达成率', '一次通过率', '回复及时率', '回复中位'],
          widths: [24, 8, 8, 8, 11, 11, 11, 11, 11, 11, 10],
          rows: s2rows.concat([totalRow])
        };

        /* 按部门：承接（维修人所属部门）与报修（单据报修部门）双侧 */
        const dNames = Array.from(new Set(db.users.map((x) => x.dept).filter(Boolean).concat(all.map((r) => r.dept).filter(Boolean))));
        const s3rows = dNames.map((d) => {
          const fixRows = all.filter((r) => r.repairer && deptOf(r.repairer) === d);
          const repRows = all.filter((r) => r.dept === d);
          const fm = repairMetrics(fixRows, fbm);
          const acc = repRows.filter((r) => r.acceptResult);
          return [d, { t: 'n', v: db.users.filter((x) => x.dept === d).length },
            { t: 'n', v: fixRows.length }, { t: 'n', v: fm.open }, { t: 'n', v: fm.overdueClose },
            fixRows.length ? pct(fm.reply.rate) : '—', fixRows.length ? pct(fm.promise.rate) : '—',
            fixRows.length ? pct(fm.plan.rate) : '—',
            { t: 'n', v: fixRows.filter((r) => r.result === 'NG').length },
            { t: 'n', v: repRows.length }, { t: 'n', v: repRows.filter((r) => ['已结案', '待返修'].indexOf(repairStatus(r)) < 0).length },
            acc.length ? pct(rate(acc.filter((r) => r.acceptResult === '合格').length, acc.length)) : '—'];
        }).sort((a, b) => b[2].v - a[2].v);
        const s3 = {
          name: '按部门',
          title: '部门协同（承接＝维修人所属部门；报修＝单据报修部门，历史导入单无报修部门）',
          header: ['部门', '在册人数', '承接单量', '承接在修', '超期未结案', '回复及时率', '承诺达成率', '计划达成率', 'NG 单数', '报修单量', '报修在修', '验收合格率'],
          widths: [16, 9, 9, 9, 11, 10, 10, 10, 8, 9, 9, 11],
          rows: s3rows
        };

        const grp = {};
        all.forEach((r) => { const k = r.repairer || '未派单'; (grp[k] = grp[k] || []).push(r); });
        const s4rows = Object.keys(grp)
          .map((k) => ({ k, m: repairMetrics(grp[k], fbm), dept: deptOf(k === '未派单' ? '' : k) }))
          .sort((a, b) => b.m.orders - a.m.orders)
          .map((o) => [o.k, o.dept, { t: 'n', v: o.m.orders }, { t: 'n', v: o.m.open }, { t: 'n', v: o.m.overdueReply },
            { t: 'n', v: o.m.overdueClose }, pct(o.m.reply.rate), o.m.reply.medianDays === null ? '—' : o.m.reply.medianDays + ' 天',
            pct(o.m.promise.rate), pct(o.m.firstPass.rate), pct(o.m.plan.rate)]);
        const s4 = {
          name: '责任组',
          title: '按维修人（责任人）分解。承诺达成率＝到车间≤本人承诺完成日，考核重点',
          header: ['维修人', '所属部门', '单量', '在修', '超期未回复', '超期未结案', '回复及时率', '回复中位', '承诺达成率', '一次通过率', '计划达成率'],
          widths: [13, 13, 7, 7, 11, 11, 10, 9, 10, 10, 10],
          rows: s4rows
        };

        const s5rows = ov.slice(0, 300).map((o) => [
          o.r.no, o.r.moldNo, o.r.partName || '', o.r.dept || '待补（历史单）',
          o.r.abnormalType || '待补', o.r.priority || '普通',
          repairStatus(o.r), o.r.openDate || '', o.r.reqDate || '', { t: 'n', v: o.days },
          o.r.repairer || '未派单', o.r.repairer ? deptOf(o.r.repairer) : '—', (o.r.defect || '').slice(0, 120)
        ]);
        const s5 = {
          name: '逾期明细',
          title: '逾期未结案明细（共 ' + ov.length + ' 条，按逾期天数降序）',
          header: ['单号', '模具编号', '品名', '报修部门', '异常分类', '优先级', '状态', '开单日期', '要求完成日', '逾期天数', '维修人', '承接部门', '问题描述'],
          widths: [16, 14, 12, 14, 12, 9, 10, 12, 12, 10, 11, 12, 50],
          rows: s5rows
        };

        /* 原表口径：判定明细（N/T/U/V/W 五列 + 承诺达成考核列 PR） */
        const s6rows = all.map((r) => {
          const g = repairJudge(r);
          return [r.no, r.moldNo, r.partName || '', r.dept || '待补', r.repairer || '未派单',
            r.openDate || '', r.firstReplyDate || '', r.replyDate || '', r.arriveDate || '',
            r.trialDate || '', r.confirmDate || '', r.result || '', repairStatus(r),
            g.pr, g.n, g.t, g.u, g.v, g.w || '未跳票'];
        }).sort((a, b) => (b[5] || '').localeCompare(a[5] || ''));
        const s6 = {
          name: '原表判定',
          title: '原表口径判定明细（N/T/U/V/W 五列 + PR 承诺达成考核列；空＝未到判定时点）',
          header: ['单号', '模具编号', '品名', '报修部门', '维修人', '开单日期', '首次回复', '承诺完成', '到车间',
            '实际试模', '试模确认', '结论', '状态',
            'PR 承诺是否达成', 'N 回复是否按时', 'T 企划是否按时', 'U 试模是否及时', 'V 确认是否及时', 'W 是否跳票'],
          widths: [15, 13, 11, 13, 10, 11, 11, 11, 11, 11, 11, 7, 9, 12, 13, 13, 13, 13, 11],
          rows: s6rows
        };

        /* 逐日及时率（照搬第二张表） */
        const s7rows = [];
        for (let i = 59; i >= 0; i--) {
          const d = addDays(t, -i);
          const rows = all.filter((r) => r.openDate === d);
          const judged = rows.map(repairJudge).filter((g) => g.n !== '');
          const yes = judged.filter((g) => g.n === '是').length;
          s7rows.push([d, { t: 'n', v: rows.length }, { t: 'n', v: judged.length }, { t: 'n', v: yes },
            judged.length ? pct(rate(yes, judged.length)) : '—']);
        }
        const s7 = {
          name: '逐日及时率',
          title: '逐日开单与按时回复（近 60 天，按开单日期归集）',
          header: ['开单日期', '开单数', '可判定数', '按时回复数', '按时回复率'],
          widths: [14, 10, 10, 12, 12],
          rows: s7rows
        };

        const buf = xlsx.build([s1, s2, s3, s4, s5, s6, s7]);
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(site + '模具维护报表-' + t + '.xlsx')
        });
        return res.end(buf);
      }

      /* 考核汇总导出：4 表 = 所选月考核 / 年度累计 / 逐月×维修人单量矩阵 / 各月汇总 */
      if (p === '/api/assess.xlsx') {
        const y = /^\d{4}$/.test(u.searchParams.get('year') || '') ? u.searchParams.get('year') : today().slice(0, 4);
        const basis = u.searchParams.get('basis') === 'confirm' ? 'confirm' : 'open';
        const ym = /^\d{4}-\d{2}$/.test(u.searchParams.get('month') || '') ? u.searchParams.get('month') : today().slice(0, 7);
        const site = activeSites(user, u.searchParams.get('site') || '');
        const A = assessData(y, basis, site);
        const M = A.monthly[y + '-' + ym.slice(5)] || A.monthly[Object.keys(A.monthly)[0]];
        const pct = (v) => (v === null || v === undefined ? '—' : v.toFixed(1) + '%');
        const n = (v) => ({ t: 'n', v: v === null || v === undefined ? 0 : v });
        const md = (m) => (m.medianDays === null ? '—' : m.medianDays + ' 天');
        const cols = ['维修人', '所属部门', '单量', '在修', '超期未回复', '超期未结案', '回复及时率', '回复中位',
          '承诺达成率', '一次通过率', '计划达成率', '判定OK率', '月产出套数(OK)'];
        const line = (o) => [o.name || '合计', o.dept || '', n(o.orders), n(o.open), n(o.overdueReply), n(o.overdueClose),
          pct(o.reply.rate), md(o.reply), pct(o.promise.rate), pct(o.firstPass.rate), pct(o.plan.rate), pct(o.okRate),
          n(o.okSets || 0)];
        const totalRow = (tot) => line(Object.assign({ name: '合计', dept: '' }, tot));
        const widths = [13, 13, 8, 8, 11, 11, 10, 10, 11, 11, 11, 11, 14];
        const basisName = basis === 'confirm' ? '按试模确认日期' : '按开单日期';
        const s1 = {
          name: '月度考核',
          title: site + ' · ' + A.year + ' 年 ' + M.label + ' · 按维修人考核（' + basisName + '归集）',
          header: cols, widths,
          rows: M.rows.map(line).concat([totalRow(M.total)])
        };
        const s2 = {
          name: '年度累计',
          title: A.year + ' 年 1~12 月累计 · 按维修人（' + basisName + '归集，截止 ' + A.today + '）',
          header: cols, widths,
          rows: A.yearly.rows.map(line).concat([totalRow(A.yearly.total)])
        };
        const s3 = {
          name: '逐月单量',
          title: '各维修人每月单量矩阵（' + basisName + '归集）',
          header: ['维修人'].concat(A.months.map((m) => m.label)).concat(['全年']),
          widths: [13].concat(A.months.map(() => 7)).concat([9]),
          rows: A.names.map((nm) => [nm].concat(A.months.map((m) => n(m.counts[nm] || 0)))
            .concat([n(A.months.reduce((s, m) => s + (m.counts[nm] || 0), 0))]))
        };
        const s4 = {
          name: '各月汇总',
          title: A.year + ' 年各月汇总（' + basisName + '归集）',
          header: ['月份', '单量', '已判定', '在修', '超期未回复', '超期未结案', '承诺达成率', '计划达成率',
            '一次通过率', '回复及时率', '回复中位', '判定OK率', '月产出套数(OK)'],
          widths: [10, 8, 9, 8, 11, 11, 11, 11, 11, 11, 10, 11, 14],
          rows: A.months.map((m) => [m.label, n(m.orders), n(m.total.judged), n(m.total.open),
            n(m.total.overdueReply), n(m.total.overdueClose), pct(m.total.promise.rate), pct(m.total.plan.rate),
            pct(m.total.firstPass.rate), pct(m.total.reply.rate), md(m.total.reply), pct(m.total.okRate),
            n(m.okSets || 0)])
            .concat([['合计', n(A.yearly.orders), n(A.yearly.total.judged), n(A.yearly.total.open),
              n(A.yearly.total.overdueReply), n(A.yearly.total.overdueClose), pct(A.yearly.total.promise.rate),
              pct(A.yearly.total.plan.rate), pct(A.yearly.total.firstPass.rate), pct(A.yearly.total.reply.rate),
              md(A.yearly.total.reply), pct(A.yearly.total.okRate), n(A.yearly.okSets || 0)]])
        };
        const buf = xlsx.build([s1, s2, s3, s4]);
        res.writeHead(200, {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(site + '维修人考核汇总-' + M.ym + '.xlsx')
        });
        return res.end(buf);
      }
      /* 考核汇总当前视图导出 CSV（UTF-8 BOM，Excel 直接打开不乱码） */
      if (p === '/api/assess.csv') {
        const y = /^\d{4}$/.test(u.searchParams.get('year') || '') ? u.searchParams.get('year') : today().slice(0, 4);
        const basis = u.searchParams.get('basis') === 'confirm' ? 'confirm' : 'open';
        const ym = /^\d{4}-\d{2}$/.test(u.searchParams.get('month') || '') ? u.searchParams.get('month') : today().slice(0, 7);
        const view = u.searchParams.get('view') === 'year' ? 'year' : 'month';
        /* 与页面同口径：按当前平台导出（此前漏了 site，压铸页会导出两个平台混在一起的数据） */
        const site = activeSites(user, u.searchParams.get('site') || '');
        const A = assessData(y, basis, site);
        const M = A.monthly[y + '-' + ym.slice(5)] || A.monthly[Object.keys(A.monthly)[0]];
        const pct = (v) => (v === null || v === undefined ? '' : v.toFixed(1));
        const cell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
        const rows = view === 'year' ? A.yearly.rows : M.rows;
        const tot = view === 'year' ? A.yearly.total : M.total;
        const lines = [['维修人', '所属部门', '单量', '在修', '超期未回复', '超期未结案', '回复及时率%', '回复中位天数',
          '承诺达成率%', '一次通过率%', '计划达成率%', '判定OK率%', '月产出套数(OK)'].join(',')];
        const ln = (o) => [o.name || '合计', o.dept || '', o.orders, o.open, o.overdueReply, o.overdueClose,
          pct(o.reply.rate), o.reply.medianDays === null ? '' : o.reply.medianDays, pct(o.promise.rate),
          pct(o.firstPass.rate), pct(o.plan.rate), pct(o.okRate), o.okSets || 0].map(cell).join(',');
        rows.forEach((o) => lines.push(ln(o)));
        lines.push(ln(Object.assign({ name: '合计', dept: '' }, tot)));
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(site + '维修人考核-' + (view === 'year' ? A.year + '年度' : M.ym) + '.csv')
        });
        return res.end('\ufeff' + lines.join('\r\n'));
      }

      /* 修模组考勤（日产出绩效用）：按月存档。月底把考勤系统的《出勤统计表》Excel 导进来，
         与平台自动统计的注塑/压铸 OK 套数配合算日产出。考勤属修模组整体（跨注塑/压铸两平台）。
         ★ 名单制（2026-11-25 用户口径）：只有罗日斌、李浩钊可查看/导入，其他人（含其他主管/管理员）暂不开放；
           要放开时改 DP_USERS 名单即可，前后端同源。 */
      const DP_USERS = ['罗日斌', '李浩钊'];
      const dpAllowed = (x) => !!x && DP_USERS.indexOf(x.name) > -1;
      if (p === '/api/attendance' && req.method === 'GET') {
        if (!dpAllowed(user)) return json(403, { error: '日产出绩效仅限罗日斌 / 李浩钊查看' });
        const ym = /^\d{4}-\d{2}$/.test(u.searchParams.get('ym') || '') ? u.searchParams.get('ym') : today().slice(0, 7);
        const rec = (db.attendance || {})[ym] || null;
        /* 跨平台 OK 套数：按判定/确认日期所在月统计（与考核汇总「月产出套数」同口径），注塑/压铸分开给 */
        const judgeYm = (r) => (r.confirmDate || r.trialDate || r.openDate || '').slice(0, 7);
        const ins = {}, die = {};
        (db.repairs || []).forEach((r) => {
          if (!userSites(user).includes(repairSite(r))) return;
          if (r.result !== 'OK' || judgeYm(r) !== ym) return;
          const k = r.repairer || '未派单';
          const t = repairSite(r) === '压铸' ? die : ins;
          t[k] = (t[k] || 0) + 1;
        });
        return json(200, {
          ym, rows: rec ? rec.rows : [],
          meta: rec ? { importedAt: rec.importedAt, by: rec.by } : null,
          okBy: { ins, die }, canEdit: dpAllowed(user), today: today()
        });
      }
      if (p === '/api/attendance' && req.method === 'POST') {
        if (!dpAllowed(user)) return json(403, { error: '只有罗日斌 / 李浩钊可以导入考勤' });
        const b = req.body;
        const ym = /^\d{4}-\d{2}$/.test(String(b.ym || '')) ? String(b.ym) : '';
        if (!ym) return json(400, { error: '月份格式应为 YYYY-MM' });
        const raw = Array.isArray(b.rows) ? b.rows : [];
        /* rows=[] ＝ 清空当月考勤（页面的「清空当月考勤」按钮） */
        if (!raw.length) {
          db.attendance = db.attendance || {};
          delete db.attendance[ym];
          saveDb();
          return json(200, { ok: true, ym, count: 0 });
        }
        const num = (v) => { if (typeof v === 'number') return v; const n = parseFloat(String(v).replace(/[^\d.\-]/g, '')); return isNaN(n) ? 0 : n; };
        const clean = raw.map((x) => ({
          name: String(x.name || '').trim(), empNo: String(x.empNo || '').trim(),
          dept: String(x.dept || '').trim(), post: String(x.post || '').trim(),
          ying: num(x.ying), guo: num(x.guo), kao: num(x.kao), que: num(x.que),
          youxin: num(x.youxin), shijia: num(x.shijia), injury: num(x.injury)
        })).filter((x) => x.name);
        if (!clean.length) return json(400, { error: '没有解析到有效行（每行需含「姓名」）' });
        db.attendance = db.attendance || {};
        db.attendance[ym] = { rows: clean, importedAt: new Date().toISOString(), by: user.name };
        saveDb();
        return json(200, { ok: true, ym, count: clean.length });
      }

      /* 导出当前视图为 CSV（UTF-8 BOM，Excel 直接打开不乱码） */
      if (p === '/api/export.csv') {
        const qs = u.searchParams;
        const kind = qs.get('kind') || 'ledger';
        const lines = [];
        if (kind === 'summary') {
          const g = ['day', 'week', 'month', 'year'].indexOf(qs.get('gran')) > -1 ? qs.get('gran') : 'month';
          const site = activeSites(user, qs.get('site') || '');
          const fbm = firstByMoldMap(site);
          const groups = {}, labels = {};
          (db.repairs || []).forEach((r) => {
            if (site && repairSite(r) !== site) return;
            if (!r.openDate) return;
            const b = bucketOf(r.openDate, g); if (!b) return;
            (groups[b.key] = groups[b.key] || []).push(r); labels[b.key] = b.label;
          });
          lines.push(['期间', '开单数', '已判定', '在修', '超期未回复', '超期未结案', '承诺达成率%', '计划达成率%', '一次通过率%', '回复及时率%', '回复中位天数'].join(','));
          Object.keys(groups).sort().reverse().forEach((k) => {
            const m = repairMetrics(groups[k], fbm);
            lines.push([labels[k], m.orders, m.judged, m.open, m.overdueReply, m.overdueClose,
              m.promise.rate ?? '', m.plan.rate ?? '', m.firstPass.rate ?? '', m.reply.rate ?? '', m.reply.medianDays ?? ''].map(csvCell).join(','));
          });
          const all = []; Object.keys(groups).forEach((k) => { all.push.apply(all, groups[k]); });
          const t = repairMetrics(all, fbm);
          lines.push(['合计', t.orders, t.judged, t.open, t.overdueReply, t.overdueClose,
            t.promise.rate ?? '', t.plan.rate ?? '', t.firstPass.rate ?? '', t.reply.rate ?? '', t.reply.medianDays ?? ''].map(csvCell).join(','));
        } else {
          /* 导出跟随当前台账筛选（与列表同一口径），否则会出现「筛了但导出还是全部」 */
          const list = queries
            ? (await queries.exportLedger(qs, activeSites(user, qs.get('site')), user.name, today())).map((r) => repairView(user, r))
            : filteredRepairs(qs, user).slice().sort((a, b) => (b.openDate || '').localeCompare(a.openDate || ''));
          for (const line of ledgerCsvLines(list)) lines.push(line);
        }
        const body = '\ufeff' + lines.join('\r\n');
        const fname = encodeURIComponent('修模' + (kind === 'summary' ? '期间汇总' : '台账') + '-' + today() + '.csv');
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': "attachment; filename*=UTF-8''" + fname
        });
        return res.end(body);
      }

      return json(404, { error: '接口不存在' });
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) throw e;
      return json(status, { error: e.message || '服务器错误', ...(e.code === 'SITE_FORBIDDEN' ? { code: e.code } : {}) });
    }
  }

  return { dispatch, capabilities, repairView };
}

module.exports = async function handleMaintenance(req, db, credentials, revokeSessions, queries, identity, policy) {
  let changed = false;
  const businessDay = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const saveDb = () => { changed = true; };
  let download;
  const response = {
    writeHead(status, headers) { download = { status, headers }; },
    end(body) { return { ...download, body }; }
  };
  const rules = createMaintenanceRules(db, businessDay, policy);
  const result = await rules.dispatch(req, credentials, revokeSessions, queries, identity, response, saveDb);
  return { ...result, changed: changed && result.status < 400 };
};

module.exports.createMaintenanceRules = createMaintenanceRules;
module.exports.ledgerCsvLines = ledgerCsvLines;
