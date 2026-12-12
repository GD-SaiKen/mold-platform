# 模具进度与维修平台

面向模具开发、模房和车间的内部业务平台。新模按 21 道工序跟踪计划、填报和交付，旧模按维修单跟踪从报修到试模确认、结案与返修的全过程。

| 读者 | 阅读入口 |
| --- | --- |
| 开发、模设计、模编程及模钳工 | [新模日常操作](#8-使用方式与命令) |
| 车间报修人、维修人与确认人 | [维修日常操作](#8-使用方式与命令) |
| 产品与测试 | [业务约定](docs/项目-业务约定.md)、[本期规格](docs/sdd/规格文档/26-12/26-12-10%20模具进度与维修平台重建.md) |
| 开发与运维 | [本地快速开始](#4-快速开始)、[内网部署](deploy/README.md) |

## 3. 核心能力

| 模块 | 能力 |
| --- | --- |
| 新模进度 | 全部台账、我的任务、责任分配、按权限填报工序、月度达成率、CSV、Excel 周报 |
| 旧模维修 | 报修、派单、接单、模房节点、试模确认、OK 结案、NG 关联返修、模号历史与时效统计 |
| 系统管理 | 登录、初次改密、一次性临时密码、权限一览、操作审计 |

## 4. 快速开始

需要 Node.js 24、pnpm 9.15.0、Docker Compose 和 PostgreSQL 17。Windows PowerShell 下从仓库根执行。

```powershell
Copy-Item .env.example .env
pnpm install --frozen-lockfile
docker compose -p mold-platform-rebuild-dev -f deploy/compose.dev.yml up -d --wait
pnpm --filter @mold-platform/api run db:generate
pnpm --filter @mold-platform/api run db:migrate:deploy
pnpm run build
```

空库可通过环境变量 `BOOTSTRAP_ADMIN_PASSWORD` 注入临时使用的初始密码，然后运行 `pnpm --filter @mold-platform/api run bootstrap:admin --username <账号> --name <显示名>`。首次登录按页面提示改密。已有旧库的环境按 [旧库迁移步骤](deploy/README.md#旧库迁移与切换)导入账号。

启动 `pnpm run dev` 后，`http://localhost:5173/` 显示 3000 原版新模进度平台，`/repair.html` 或 `/repair` 显示 3100 原版生产模具维护平台。两个平台使用各自的账号，在页面底部切换。`/repair-tracker.html` 提供 3000 附带的旧模维修表单。Vite 将 `/api/` 转发至本机 3001 端口，Nest 开发环境的 OpenAPI 界面位于 `/api/docs`。开发 PostgreSQL 使用本机 55432 端口。

## 5. 技术栈与架构

```mermaid
flowchart LR
  Browser["桌面或手机浏览器"] --> Entry["Vite 开发代理或 Nginx HTTPS"]
  Entry --> Web["Vue 页面"]
  Entry --> API["NestJS /api"]
  API --> DB["Prisma · PostgreSQL"]
```

| 层 | 技术与职责 |
| --- | --- |
| Web | Vue 3、Vite、TypeScript、Element Plus、Vue Router、Pinia |
| API | NestJS 模块化单体，含鉴权、账号、审计、新模、维修及统计报表 |
| 数据 | Prisma 7、PostgreSQL 17。版本化迁移，业务写入与审计同事务 |
| 部署 | Docker Compose 运行 PostgreSQL、API 和 Nginx，提供离线镜像包 |

## 6. 目录结构

```text
apps/api/        Nest API、业务模块、迁移工具、HTTP 集成测试
apps/web/        Vue 页面、请求模块、浏览器验收用例
prisma/          数据模型与数据库迁移
deploy/          HTTPS 配置、离线打包、升级与恢复步骤
docs/sdd/        规格与实施计划
```

## 7. 配置与环境

| 变量 | 用途 |
| --- | --- |
| `DATABASE_URL` | API 和 Prisma 迁移所用数据库 |
| `TEST_DATABASE_URL` | API HTTP 用例专用库 |
| `LEGACY_TEST_DATABASE_URL` | 迁移集成用例专用库，库名以 `_legacy_test` 结尾 |
| `E2E_DATABASE_URL` | 浏览器验收专用库，库名以 `_browser_test` 结尾 |
| `APP_ORIGIN` | 浏览器提交写请求的同源站点地址 |
| `API_PROXY_TARGET` | Vite 开发代理目标，默认本机 3001 |

配置模板为 [.env.example](.env.example)。测试库需要先运行 `db:migrate:deploy`。在调用迁移命令时，临时将 `DATABASE_URL` 指向需要初始化的库。

```powershell
foreach ($db in @('mold_platform_test', 'mold_platform_legacy_test', 'mold_platform_browser_test')) {
  docker compose -p mold-platform-rebuild-dev -f deploy/compose.dev.yml exec -T postgres createdb -U mold_dev $db
  $env:DATABASE_URL = "postgresql://mold_dev:mold_dev@127.0.0.1:55432/$db"
  pnpm --filter @mold-platform/api run db:migrate:deploy
}
Remove-Item Env:DATABASE_URL
```

## 8. 使用方式与命令

| 角色 | 常用操作 |
| --- | --- |
| 新模负责人 | 从新模台账进入「我的任务」，打开模具，填报有写权限的工序 |
| 报修人 | 从维修台账新增报修，填写实际模号和品号、品名或问题描述之一 |
| 模房维修人 | 从「我的待办」接单，补充首次回复、承诺完成、到车间日期与维修措施 |
| 试模确认人 | 填写试模日期，登记确认日期及 OK 或 NG 判定 |
| 管理员 | 维护模具资料，查看权限一览，重置账号临时密码 |

```powershell
pnpm run lint
pnpm run test
pnpm run build
pnpm --filter @mold-platform/api run test:e2e
pnpm --filter @mold-platform/web exec playwright install chromium
pnpm --filter @mold-platform/api run seed:test
pnpm --filter @mold-platform/web run test:e2e
```

浏览器用例使用构建后的 API 与真实 PostgreSQL，每轮运行前用 `seed:test` 刷新合成测试账号。认证、分页和数据语义见 [业务约定](docs/项目-业务约定.md)。

### 两个平台的历史数据

新模继续用 `legacy:import` 导入 3000 快照。已导入的数据库执行迁移后，可用 `align-presentation` 同步原账号的角色文案。

```powershell
pnpm --filter @mold-platform/api run legacy:import --snapshot <3000-db.json> --mode align-presentation
pnpm --filter @mold-platform/api run maintenance:import --snapshot <3100-db.json> --mode check
pnpm --filter @mold-platform/api run maintenance:import --snapshot <3100-db.json> --mode apply
```

先构建 API 并执行数据库迁移。3100 快照导入独立维护表，同一份快照可重复执行。切换后的写入由 PostgreSQL 保存。

## 9. 开发与贡献

开发规范使用团队的 `G:/workspace/skills/dev-standards/SKILL.md`。业务行为变更在 [SDD 实施计划](docs/sdd/实施计划/26-12/26-12-10%20模具进度与维修平台重建.md)及对应规格留档，提交时说明权限、接口或数据库迁移的影响。

## 10. 部署与运维

内网首装、升级、快照导入、无写入及有写入后的回退步骤见 [部署说明](deploy/README.md)。版本与迁移记录以 Git 和 `prisma/migrations/` 为准。
