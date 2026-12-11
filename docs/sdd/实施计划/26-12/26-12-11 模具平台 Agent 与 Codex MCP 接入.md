# 模具平台 Agent 与 Codex MCP 接入实施计划

> **执行要求**。评审通过后，按选定方式使用 `subagent-driven-development` 或 `executing-plans`。逐任务先写失败测试，再实现、复测和独立提交。用 `- [ ]` 跟踪进度。

**目标**　在 Codex 桌面端完成新模查询、分析、工序草稿、人工确认和工序完成提醒。

**架构**　在现有 NestJS 中新增 `modules/agent`，内分 MCP 接入、草稿和订阅，复用新模公开服务。Vue 通过现有会话与请求层提供确认及通知入口，PostgreSQL 保存草稿、事件和通知。

**技术栈**　Node.js 24、pnpm workspace、NestJS、官方 MCP TypeScript SDK 2.x（服务端与验收客户端分别使用 `@modelcontextprotocol/server` 和 `@modelcontextprotocol/client`）、Vue 3、Prisma、PostgreSQL、Vitest。

**状态**　工程实现和自动化验收通过，待真实 Codex 桌面端联调。

## 实施记录

| 任务 | 自动化覆盖 | 环境验收 |
| --- | --- | --- |
| 1　MCP 接入 | SDK 2.5.0、`2025-11-25` 握手、OAuth 保护资源挑战、合成内省和每次调用的账号复查 | 组织 OAuth 客户端注册、授权回调、撤销及协议版本 |
| 2　定位和分析 | 精确定位、候选和软删过滤、延期、达成率与平台证据链接 | 在 Codex 与平台对照同一模具和报表 |
| 3–5　写入 | 草稿、字段授权、本人确认、版本冲突、审计回滚、确认页和登录回跳 | 两个验收账号通过浏览器确认和核对结果 |
| 6　通知 | 普通填报和草稿确认触发、订阅竞争、取消、到期、失效账号、分批消费与重放去重 | 关闭 Codex 后触发通知并恢复查询 |
| 7　目录与流程 | 官方 SDK 通过实际 HTTP 连接发现 9 项工具、3 项提示词和 3 项资源，两项 Skill 通过结构校验 | 桌面端的提示词、资源和两个 Skill 工作流 |

2026-12-11 的自动化验证通过 `lint`、`test`、`build`、API E2E 与迁移检查，共 22 项单测、26 项 API E2E。旧库导入用例在独立合成旧库单跑。前端构建报告入口资源超过 500 kB。任务的工程部分按依赖顺序交付为一个本地提交。下文保留原执行清单，真实客户端部分按「Codex 手工验收」记录。

**规格**　[模具平台 Agent 与 Codex MCP 接入](../../规格文档/26-12/26-12-11%20模具平台%20Agent%20与%20Codex%20MCP%20接入.md)

## 全局约束

- 首版以内网可达的 Codex 桌面端本机环境验收。HTTPS 和 OAuth 使用专用测试账号、数据及客户端。REST 沿用项目的响应信封与分页，MCP 与资源元数据按协议直接返回。
- 精确模具编码或内部 ID 才能唯一定位模具。工序用编码或唯一标准名称。模糊结果必须由用户核对编码后转为明确目标。
- 日期使用北京时间业务日和 `YYYY-MM-DD`，`null` 清空，缺省保留；进度为 0–100 整数。草稿默认 30 分钟有效，发起人本人确认，领域变更、审计和确认结果同事务。
- 订阅仅面向本人。默认 7 天，最长 30 天。触发条件为指定工序的完成日期从空变为有效值。
- Nest 模块间调用公开领域服务，数据库访问复用 `PrismaService`。Vue 使用 `src/api`、统一 `request`、现有 CRUD 和基础覆盖层。Prisma 结构修改走版本化迁移。
- **范围边界**。新模单工序写入与站内提醒在本期。维修、跨模具批量写入、代他人审批或提醒及外部通知沿用各自规格。普通登录、工序 PATCH 和报表契约继续运行。
- 命令从仓库根执行。后端单测使用模块 `spec/*.spec.ts`，E2E 使用包根 `test/*.e2e-spec.ts` 和 `TEST_DATABASE_URL` 专用库；Vue 新增测试在 `src/__test__/` 镜像被测路径。

## 文件职责与依赖

| 路径 | 职责 | 任务 |
| --- | --- | --- |
| `apps/api/src/modules/agent/agent.module.ts`、`mcp/` | 模块装配、传输、OAuth、工具、资源和提示词 | 1–3、6–7 |
| `apps/api/src/modules/molds/`、`apps/api/src/modules/users/` | 现有权限、精确查询、统计和工序事务的公开接口 | 1–4、6 |
| `apps/api/src/modules/agent/write-proposals/` | 草稿、事务确认、DTO/VO 与状态查询 | 3–4 |
| `apps/api/src/modules/agent/watches/`、`notifications/` | 订阅、事件消费和站内通知 | 6 |
| `prisma/schema.prisma`、`prisma/migrations/` | OAuth 身份绑定、草稿、工序事件、订阅和通知 | 1、3、6 |
| `apps/web/src/views/agent-write-proposal/`、`agent-notifications/`、`apps/web/src/api/agent.ts` | 人工确认和站内通知页面 | 5–6 |
| `.agents/skills/`、`deploy/README.md` | Codex 工作流和内网演练 | 7 |

顺序为 1 → 2 → 3 → 4 → 5 → 6 → 7。任务 6 使用任务 4 建立的工序事务接口。任务 7 在前六项通过后联调。

## 评审重点

- 授权撤销、账号停用或令牌受众错误时能否及时阻止 MCP 调用。任务 1。
- 一条模糊候选、已软删模具和混合越权字段能否阻止草稿。任务 2–3。
- 同一草稿并发确认或确认响应丢失时是否只提交一次，审计故障是否整体回滚。任务 4。
- 非发起人打开确认链接、工序版本冲突或草稿过期时，页面是否显示正确状态。任务 4–5。
- 创建订阅与工序写入并发、取消与命中竞争、后台重启或重放事件时是否漏报或重复。任务 6。

## 阶段一　MCP 查询与分析

### 任务 1　远程 MCP 接入及 OAuth 身份绑定

**文件**　新增 `apps/api/src/modules/agent/agent.module.ts`、`apps/api/src/modules/agent/mcp/mcp.controller.ts`、同目录的 `mcp-http.service.ts`、`mcp-oauth.service.ts`、`persistence/mcp-identity.repository.ts`、`mcp-identity.service.ts`、`mcp-identity.controller.ts`、`dto/bind-mcp-identity.dto.ts`，以及 `apps/api/test/agent-mcp-auth.e2e-spec.ts`。修改 `apps/api/src/app.module.ts`、`apps/api/src/configure-app.ts`、现有 SessionGuard 与 UsersService、`apps/api/package.json`、`pnpm-lock.yaml`、`.env.example`、`prisma/schema.prisma`。新增 OAuth 身份绑定迁移。

**接口**　`McpOAuthService.authenticate(bearer: string): Promise<McpPrincipal>`，其中返回当前 `actor: CurrentUserVo` 和 `scopes: ReadonlySet<McpScope>`，取值 `molds:read | molds:propose | molds:watch`。`UsersService.getActiveActor(userId: string): Promise<CurrentUserVo | null>` 供 MCP 和通知处理读取当前授权。对外提供 `/api/mcp` 和 `/.well-known/oauth-protected-resource/api/mcp`。平台管理员通过同源 Cookie 接口 `POST /api/agent/mcp-identities` 核验且登记 `{ issuer, subject, userId }`，只接受配置的签发方和有效账号。登记动作留审计，首版通过受控管理接口使用。

- [ ] 在认证 E2E 写 `discovers resource metadata and initializes an authorized MCP client`、`rejects invalid audience, missing binding and revoked consent`、`reloads actor state on each request`。断言缺令牌为 401 且挑战头包含资源元数据 URI，错误 Origin 拒绝，正确令牌可握手并调用 `tools/list`，JSON-RPC/SSE 保持原协议格式。仅有 `molds:read` 的令牌可查询，但调用草稿和订阅变更工具时被拒绝。停用或强制改密账号在下一次请求失败。普通账号无法登记绑定，重复的 `(issuer, subject)` 不能改绑。
- [ ] 运行 `pnpm --filter @mold-platform/api run test:e2e agent-mcp-auth`，观察接入路径未实现的失败。
- [ ] 选择并固定能经当前 Node 24 和 Nest CommonJS 构建运行的官方 SDK 2.x 及校验依赖。SDK 负责 Streamable HTTP 和版本协商。协议入口使用 Bearer 鉴权，日常 REST 使用原 Cookie 守卫。Swagger 记录协议例外。
- [ ] 用兼容提供方的令牌内省校验授权实时有效性、签发方、目标资源、过期时间、主体和 scope。平台按 `(issuer, subject)` 唯一绑定账号，并读当前账号权限。管理员核验后登记测试绑定，元数据和资源 ID 取固定 HTTPS 公共源。内省暂时不可用时返回可重试的接入错误。采用授权码与 PKCE。实施任务开始时验证测试 OAuth 提供方的客户端注册和回调方式与 Codex 兼容，并验证内省在撤销后给出失效状态。
- [ ] 重跑认证 E2E 和 API 的 `lint`、`build`，以构建产物跑通 Codex 桌面端 OAuth 登录和工具发现，登记客户端版本、协商版本和授权方式。提交 `feat(agent): 建立 Codex MCP 授权连接`。

### 任务 2　模具查询、唯一定位和分析数据

**文件**　新增 `apps/api/src/modules/agent/mcp/mold-query-tools.ts`、`apps/api/src/modules/agent/spec/mold-query-tools.spec.ts`、`apps/api/test/agent-mcp-query.e2e-spec.ts`。修改 `apps/api/src/modules/molds/molds.service.ts`、`molds.module.ts`、`persistence/molds.repository.ts`，在 `apps/api/src/modules/molds/index.ts` 增加公开导出。

**接口**　`MoldTarget = { kind: 'id' | 'code'; value: string }`。`MoldsService.findByCode(actor: CurrentUserVo, code: string): Promise<MoldDetailVo | null>`。`search_molds({ code?, q?, mine?, page?, pageSize? })` 返回 `{ match, list, total, page, pageSize, asOf }`，`match` 取 `exact | candidates | none`。`get_mold_detail({ target })` 和 `get_mold_progress_summary({ target })` 接收明确目标；`get_mold_achievement({ year?, month?, dimension? })` 复用现有报表枚举，默认 `month`。

- [ ] 写 `keeps a single fuzzy result as a candidate`、`hides deleted molds in exact and fuzzy queries`、`matches the Web business date and achievement results`。固定样本含同机种两副模、另一条模糊命中、软删模具和 S90 延期。断言分类、分页、本人任务、报表口径及详情链接。
- [ ] 运行 `pnpm --filter @mold-platform/api run test mold-query-tools` 和 `pnpm --filter @mold-platform/api run test:e2e agent-mcp-query`，观察未注册时失败。
- [ ] 用公开领域服务做查询投影。详情及分析保留模号、工序、责任分配、日期、进度和数据截止日；统计使用现有 `MoldReportsService.achievement`；案例如分母为零时保留 `null`，日期按照 API 使用的同一业务日计算。四项工具均要求 `molds:read` 并注册输入输出 schema。
- [ ] 重跑两组测试，用 Codex 与平台查看同一合成模具并对照结果。提交 `feat(agent): 提供新模定位与分析工具`。

## 阶段二　人工确认写入

### 任务 3　修改草稿及查询结果

**文件**　新增 `apps/api/src/modules/agent/write-proposals/write-proposals.service.ts`、`write-proposals/persistence/write-proposals.repository.ts`、`mcp/write-proposal-tools.ts`、`apps/api/test/agent-write-proposals.e2e-spec.ts`。修改模块装配、Prisma schema 并生成草稿迁移。

**接口**　`prepare_stage_update({ target, stageCode, changes })` 和 `get_write_proposal({ id })`。`WriteProposalsService.prepare(actor: CurrentUserVo, input: PrepareStageUpdate): Promise<WriteProposalView>`，`get(actor: CurrentUserVo, id: string): Promise<WriteProposalView>`。改动类型为 `Partial<{ planDate: string | null; startDate: string | null; completeDate: string | null; progress: number }>`，`PrepareStageUpdate` 另外包含 `target: MoldTarget` 和 `stageCode: string`。结果包含 `id、status、moldCode、stageCode、changes、expiresAt、confirmationUrl`，有写入结果时附 `result`。

- [ ] 写 `prepares a 30-minute preview without changing the stage`、`rejects unknown or unauthorized fields atomically`、`distinguishes omitted dates from explicit null` 和 `only the owner can read the proposal`。检查工序原值和版本保持、0 和 100 可填、越界被拒、无变更时返回当前值及原因。
- [ ] 运行 `pnpm --filter @mold-platform/api run test:e2e agent-write-proposals`，观察草稿及工具未实现时失败。
- [ ] 保存发起人、目标、工序版本、变更前后值、到期时间和 `pending` 状态。字段校验与新模普通填报共用业务规则。准备工具要求 `molds:propose`，查询本人草稿要求 `molds:read`。平台公共 HTTPS 源生成确认链接；链接只带草稿 ID。
- [ ] 重跑草稿 E2E。核对模糊候选、软删目标、越权和空改动均无法形成可提交草稿。提交 `feat(agent): 保存待人工确认的工序变更`。

### 任务 4　平台确认、版本控制和审计

**文件**　新增 `apps/api/src/modules/agent/write-proposals/write-proposals.controller.ts`、`write-proposals/dto/confirm-write-proposal.dto.ts`、`write-proposals/vo/write-proposal.vo.ts`、`apps/api/test/agent-write-confirmation.e2e-spec.ts`。修改上一步草稿服务和新模领域服务。

**接口**　`GET /api/agent/write-proposals/:id`、`POST /api/agent/write-proposals/:id/confirmations`，请求体 `{ decision: 'confirm' | 'reject' }`。`WriteDecision = 'confirm' | 'reject'`。`WriteProposalsService.decide(actor: CurrentUserVo, id: string, decision: WriteDecision): Promise<WriteProposalView>`。新模公开事务接口为 `MoldsService.updateStageInTransaction(tx: Prisma.TransactionClient, actor: CurrentUserVo, moldId: string, stageCode: string, input: PatchStageDto, context?: { proposalId: string }): Promise<{ id: string; updated: true }>`。状态使用 `pending | applied | rejected | expired | invalidated`。

- [ ] 写 `accepts only the owner's cookie session and saved draft values`、`writes once across parallel confirmation and retry`、`invalidates stale or newly forbidden drafts`、`rolls back on audit failure`、`rejects or expires without writing to the stage`。断言工序版本只加一次，审计含 `proposalId`，旧草稿发生版本冲突时保留他人的新值。
- [ ] 运行 `pnpm --filter @mold-platform/api run test:e2e agent-write-confirmation` 和 `pnpm --filter @mold-platform/api run test:e2e molds`，观察确认用例先失败，记录已有工序测试基线。
- [ ] 现有 `updateStage` 复用公开事务方法。确认锁定本人草稿，用草稿保存的新值和草稿生成时的工序版本构造 `PatchStageDto`，再由新模领域校验并写工序。工序、审计和草稿结果同事务，重复有效确认返回原结果。已删除、越权或版本变化保存失效状态后映射 REST 错误；临时错误回滚并保留待确认状态。
- [ ] 重跑两组 E2E，检查确认路由仍执行当前会话和同源校验，并验证普通台账填报不变。提交 `feat(agent): 通过平台确认提交工序变更`。

### 任务 5　确认页面和登录回跳

**文件**　新增 `apps/web/src/api/agent.ts`、`apps/web/src/views/agent-write-proposal/index.vue`、`apps/web/src/__test__/views/agent-write-proposal/index.test.ts`。修改 `apps/web/src/router/index.ts` 和 `apps/web/src/__test__/router/index.test.ts`。

**接口**　受保护路由 `/agent/write-proposals/:id`。前端 `getWriteProposal(id): Promise<WriteProposalView>`、`decideWriteProposal(id, decision): Promise<WriteProposalView>` 通过现有请求层解包项目响应。

- [ ] 写 `preserves the local confirmation link through login and password change`、`shows old and new values and submits only after the click`、`shows final states and suppresses repeated clicks in flight`。断言进入页面只发 GET，确认 POST 仅带 `decision`。
- [ ] 运行 `pnpm --filter @mold-platform/web run test agent-write-proposal` 和 `pnpm --filter @mold-platform/web run test router`，观察新确认用例先失败。
- [ ] 用 `BaseDialog` 承载确认和拒绝。页面显示模号、工序、字段差异、有效时间、终态及业务链接。403/404/409 后按服务端结果更新页面。登录和改密复用现有本地回跳规则。
- [ ] 重跑 Web 测试、`pnpm --filter @mold-platform/web run lint` 和 `pnpm --filter @mold-platform/web run build`。以两个验收账号分别验证发起人确认和另一账号被拒。提交 `feat(agent): 提供工序草稿确认页面`。

## 阶段三　持续等待和交付

### 任务 6　工序完成订阅和站内通知

**文件**　新增 `apps/api/src/modules/agent/watches/mold-watches.service.ts`、`watches/persistence/mold-watches.repository.ts`、`watches/mold-watch-worker.service.ts`、`notifications/agent-notifications.controller.ts`、`notifications/vo/agent-notification.vo.ts`、`mcp/mold-watch-tools.ts`、`apps/api/test/agent-mold-watches.e2e-spec.ts`。修改 `apps/api/src/modules/molds/molds.service.ts`、`molds.module.ts` 和 Prisma schema，新增新模域 `apps/api/src/modules/molds/persistence/stage-completion-events.repository.ts` 及事件/订阅/通知迁移。新增 `apps/web/src/views/agent-notifications/index.vue`、`apps/web/src/__test__/views/agent-notifications/index.test.ts`，扩展前端 API、路由和菜单。

**接口**　`create_mold_watch({ target, stageCode, days? })`、`list_mold_watches({ status?, page?, pageSize? })`、`cancel_mold_watch({ id })`。`MoldsService.getStageForWatch(tx: Prisma.TransactionClient, moldId: string, stageCode: string): Promise<{ version: number; completeDate: string | null }>` 复用新模写入已持有的模具行锁，读取同工序快照。事件 `StageCompletionEvent` 含 `id、moldId、stageCode、stageVersion、occurredAt`。新模公开 `nextStageCompletionEvent(tx: Prisma.TransactionClient): Promise<StageCompletionEvent | null>` 与 `advanceStageCompletionEvent(tx: Prisma.TransactionClient, eventId: string, lastWatchId: string | null): Promise<void>`，供通知模块在事务内消费。`MoldWatchWorkerService.processBatch(): Promise<number>`。`GET /api/agent/notifications` 分页返回本人通知。

- [ ] 写 `records enrollment consistently with a concurrent completion`、`delivers once after disconnect, restart and duplicate consumption`、`ignores expired, cancelled and no-longer-visible watches`、`returns already completed without creating a watch`。跑两种登记/写入顺序与取消/命中竞争；前端测试断言通知链接指向对应模具。
- [ ] 运行 `pnpm --filter @mold-platform/api run test:e2e agent-mold-watches` 和 `pnpm --filter @mold-platform/web run test agent-notifications`，观察订阅与通知用例先失败。
- [ ] 创建与取消订阅要求 `molds:watch`，本人列表要求 `molds:read`。登记在新模领域的模具行锁下保存工序版本，若已填完成日期直接返回已满足。工序事务保存有效变更事件，worker 按工序版本和有效期推进，锁定订阅后复查账号、权限和取消状态。通知以订阅 ID 唯一。每个事务最多扫描 25 条候选订阅，同一批内写通知、标记命中并推进事件游标。全部候选扫描完才标记事件消费完成，失败仅回滚当前批。
- [ ] 接入受保护的站内通知页和 worker 生命周期。开同一进程重复调度时保留单轮执行，多个进程用数据库锁和唯一约束裁决。重跑两组测试、草稿确认 E2E，验证普通填报与草稿确认写入均产生匹配事件。提交 `feat(agent): 持久化工序订阅和站内提醒`。

### 任务 7　MCP 资料、Skills 和端到端验收

**文件**　新增 `apps/api/src/modules/agent/mcp/mold-prompts.ts`、同目录的 `mold-resources.ts`、`apps/api/test/agent-mcp-catalog.e2e-spec.ts`、`.agents/skills/mold-query-analysis/SKILL.md`、`.agents/skills/mold-stage-entry/SKILL.md`。新增或更新 `deploy/README.md` 和 `.env.example`，在部署环境的同源代理中为 `/api/mcp` 和 `/.well-known/oauth-protected-resource/api/mcp` 配置转发，确保 Bearer 挑战和协议响应流到客户端。

**接口**　Prompts 为 `mold-query`、`mold-delay-analysis`、`mold-stage-entry`。Resources 为 `mold-platform://stage-dictionary`、`mold-platform://field-guide`、`mold-platform://metric-policy`，返回内容版本。两项 Skill 沿用前述工具名、参数、补问规则和输出模板。查询和分析模板由 Prompt 和 Skill 提供。确认卡片从草稿接口的结构化差异渲染，站内提醒正文由通知模块根据命中的模具、工序和业务时间生成。

- [ ] 使用官方 SDK Client 写 `discovers the tool schemas, prompts and resources`。断言九个工具的输入输出 schema、三个 Prompt 参数、三个 Resource URI 和读权限，协议返回结构化错误，工具清单只包含草稿操作而无最终确认入口。
- [ ] 运行 `pnpm --filter @mold-platform/api run test:e2e agent-mcp-catalog`，观察资料未注册时失败。
- [ ] 添加资料、提示词和两项 Skills。模板包含查询摘要、分析中的事实及建议、草稿差异和站内提醒正文。部署说明写明内网 HTTPS、OAuth 资源地址、账号绑定、Codex 注册、后台通知和联调方式。
- [ ] 执行 `pnpm run lint`、`pnpm run test`、`pnpm run build` 和 `pnpm --filter @mold-platform/api run test:e2e`。完成下述 Codex 手工验收并记录结果。提交 `feat(agent): 交付 MCP 资料与 Codex 工作流`。

## Codex 手工验收

1. 在本机运行环境注册 `mold_platform`。用 `codex mcp login mold_platform` 走浏览器 OAuth。切回 Codex 桌面端验证工具发现，记录客户端与协议版本。
2. 针对同机种两副模具查看候选，选定精确编码后核对工序和延期。达成率用同一截止日与平台对账。
3. 订阅完成日为空的工序。生成修改草稿时查看原值，在浏览器确认后检查业务结果、审计和 Codex 草稿状态。用另一账号验证草稿访问被拒。
4. 在确认前从普通台账改工序，确认旧草稿冲突。新草稿按最新值展示差异。验证拒绝、过期、重复确认的行为。
5. 关闭 Codex 会话后更新另一个已登记的工序，查看站内只收到一条通知，回 Codex 查询命中。复核取消、到期与 worker 重启。
6. 使用两个 Skill 各跑一次完整工作流。记录 Codex 桌面端的 Prompts 与 Resources 入口情况，并保留 SDK 级能力目录验收结果。

## 规格覆盖核对

| 规格 | 任务 |
| --- | --- |
| §1 目标与范围 | 2–7 |
| §2 入口、授权与部署 | 1、5、7 |
| §3 查询、定位与分析 | 2–3 |
| §4 工序写入及确认 | 3–5 |
| §5 通知等待 | 3、6–7 |
| §6 MCP 能力目录 | 2–3、6–7 |
| §7 工程及验收 | 各任务校验及 Codex 手工验收 |

## 实施参考

- [官方 MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- [Codex MCP 接入](https://developers.openai.com/codex/mcp/)
- [Codex Skills](https://developers.openai.com/codex/skills/)
