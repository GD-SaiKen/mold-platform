# 模具平台内网部署

## 端口与配置

浏览器通过 Nginx 的 HTTPS 入口访问 Vue 和 `/api/`。API 与 PostgreSQL 使用 Compose 内部网络。生产默认映射宿主机 443 端口，PostgreSQL 数据存放于 `mold-platform-pgdata`。内网首次切换沿用旧域名、路径和二维码目标，证书须覆盖实际访问域名。

| 配置 | 说明 |
| --- | --- |
| `POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB` | PostgreSQL 初始化账号、凭据与库名。已有卷的凭据按数据库实际值配置 |
| `DATABASE_URL` | API 的数据库连接，容器内主机为 `postgres:5432`。账号与库名与上项一致，密码中的 URI 保留字符需编码 |
| `APP_ORIGIN` | 浏览器地址栏中的 HTTPS 源地址，包含非 443 端口，例如 `https://mold.example.internal:8443` |
| `HTTPS_BIND`、`HTTPS_PORT` | 宿主机监听地址及端口 |
| `TLS_DIR` | 证书目录，相对路径以部署包目录为准，含 `fullchain.pem` 和 `privkey.pem` |

在部署机将 `out/.env.example` 复制为 `out/.env` 并填写实际值。限制 `out/.env`、私钥目录和备份目录的读权限。验证目标路径、磁盘空间和证书有效期之后再部署。

## 离线打包与升级

开发机使用 Node 24、pnpm 9.15.0、Docker Desktop 或 Docker Engine + Compose。从仓库根执行 `pnpm run deploy:pack`。脚本运行 lint、单测和构建，生成 `deploy/out/mold-platform-images.tar`、Compose、配置样例和带 SHA-256 的发布清单。

Windows 上若 Vite 报 esbuild 无法清理系统临时文件，可把当前终端的 `TMP` 与 `TEMP` 指向一个本次构建专用的可写目录，再重跑构建；无需更改系统级环境变量。

携带整个 `deploy/` 目录到内网部署机。在部署机的 `deploy/` 下执行 `node upgrade.mjs`。脚本核对包摘要，停止同一 Compose 项目中已有的应用入口并备份，再加载本地镜像。PostgreSQL 就绪后应用 Prisma 迁移，API 就绪后启动 Nginx 并检查 HTTPS API 和旧维修入口。首次启动的库可从旧快照导入账号，空白安装也可用初始管理员命令。

```powershell
docker compose -p mold-platform --env-file out/.env -f out/compose.yml ps
docker compose -p mold-platform --env-file out/.env -f out/compose.yml logs --tail 100 api web
```

在部署机保留固定的 `deploy/` 目录。更新时替换发布包及脚本文件，保留 `.applied/` 和 `backups/`。也可通过 `--bundle` 指定另一个发布包目录。若每次从全新的脚本目录启动，每次都用 `--state-dir` 指向部署机上的同一持久目录。

已应用的配置按 Compose 项目保存在 `.applied/<项目>/`。升级将 PostgreSQL 自定义格式备份、此前应用镜像和已登记的配置写入 `backups/<项目>/<时间>/`。保留数据卷的 `docker compose down` 后，可通过上一发布记录启动 PostgreSQL 并在迁移前备份。已有卷且缺少上一发布记录时，使用上一发布的 Compose 启动 PostgreSQL 后再执行升级，并手工留存上一发布配置和证书。

开发烟测可加 `--no-backup`。演练单独使用 `--project mold-platform-rehearsal` 与独立端口、库和卷。日常升级保留数据卷，严禁用 `docker compose down -v` 清理运行环境。

## 旧库迁移与切换

1. 演练时从旧 `data/db.json` 复制快照，在独立空库应用数据库迁移。使用同一 `--as-of` 对快照执行 check、apply，再重复 apply，保留三份报告。
2. 生产窗口暂停旧版写入，保存最终快照、哈希和旧环境恢复材料。访问入口保持维护状态。执行 `node upgrade.mjs --prepare-only` 初始化和迁移目标数据库。
3. 将最终快照只读挂到迁移容器，把报告写到受控目录。下列示例在部署机 PowerShell 的 `deploy/` 目录执行，报告文件名每次使用新值。

```powershell
$transfer = (Resolve-Path 'C:/mold-release/transfer').Path
docker compose -p mold-platform --env-file out/.env -f out/compose.yml run --rm --no-deps -T `
  -v "${transfer}/incoming:/input:ro" -v "${transfer}/reports:/reports" api node dist/legacy-import/cli.js `
  --snapshot /input/snapshot.json --mode check --as-of 2026-12-11 --report /reports/check.json
```

运行 apply 时改为 `--mode apply --report /reports/apply.json`。迁移工具先检查当前库是否已有同摘要批次，重跑报告显示 `already-applied`。新批次要求空业务库。报告保留非标准日期的字段位置和账号关联待核项，原始日期仅存于数据库归档。旧会话在新版需重新登录。

4. 复核新旧账号权限、对象数量、实际模号、S90 达成率和维修统计的分子与分母。对有影响的统计差异核对来源和确认口径。完成前保持旧入口停写。
5. 执行 `node upgrade.mjs` 启动应用。先核验域名证书、`/api/ready`、`/`、`/index.html`、`/repair.html`、二维码及角色流程。记录允许新版写入时的 UTC 时间作为回退起点，再开放新版写入。

空白安装可向一次性容器传递环境变量 `BOOTSTRAP_ADMIN_PASSWORD`，执行下列命令。已有账号的库用已迁移管理员。初始化后清除进程环境变量，首次登录时改密。

```powershell
docker compose -p mold-platform --env-file out/.env -f out/compose.yml run --rm --no-deps -T `
  -e BOOTSTRAP_ADMIN_PASSWORD api node dist/modules/auth/bootstrap-admin.js --username <账号> --name <显示名>
```

## 统一账号首批切换门禁

本批不切换入口或二维码。离线包会加载固定镜像标签，演练应使用独立 Docker 主机或指向独立 daemon 的 context，避免覆盖现用镜像的标签。先用 `docker context show` 确认目标。使用独立 Compose 项目 `mold-platform-account-test`、包目录、状态目录、库、卷和 HTTPS 端口，只放合成账号及工单。任何验收不通过时，不激活生产绑定。

1. 在 `deploy/` 中初始化以下演练参数，替换为实际的演练目录。核对卷名和端口；不要打印含密码的完整 Compose 配置。使用同一组参数准备数据库、备份和执行迁移，命令失败即停止。

   ```powershell
   $rehearsalProject = 'mold-platform-account-test'
   $rehearsalBundle = (Resolve-Path 'C:/mold-release/account-rehearsal/out').Path
   $rehearsalState = 'C:/mold-release/account-rehearsal/state'
   $rehearsalArgs = @('--project', $rehearsalProject, '--bundle', $rehearsalBundle, '--state-dir', $rehearsalState)
   $rehearsalCompose = @('compose', '-p', $rehearsalProject, '--project-directory', $rehearsalBundle,
     '--env-file', (Join-Path $rehearsalBundle '.env'), '-f', (Join-Path $rehearsalBundle 'compose.yml'))
   $rehearsalConfig = docker @rehearsalCompose config --format json | ConvertFrom-Json
   if ($LASTEXITCODE -ne 0 -or $rehearsalConfig.volumes.postgres.name -ne "${rehearsalProject}-pgdata") {
     throw '演练卷与预期不一致，停止升级'
   }
   $rehearsalDb = $rehearsalOrigin = $null
   if (-not [uri]::TryCreate($rehearsalConfig.services.api.environment.DATABASE_URL, 'Absolute', [ref]$rehearsalDb) `
     -or -not [uri]::TryCreate($rehearsalConfig.services.api.environment.APP_ORIGIN, 'Absolute', [ref]$rehearsalOrigin) `
     -or $rehearsalDb.Host -ne 'postgres' -or $rehearsalDb.Port -ne 5432 `
     -or $rehearsalDb.AbsolutePath -ne '/mold_platform_account_rehearsal' `
     -or $rehearsalConfig.services.postgres.environment.POSTGRES_DB -ne 'mold_platform_account_rehearsal' `
     -or $rehearsalOrigin.Scheme -ne 'https' -or $rehearsalOrigin.Port -ne 8443 `
     -or -not ($rehearsalConfig.services.web.ports.published -contains '8443')) {
     throw '演练库或 HTTPS 入口与预期不一致，停止升级'
   }
   node upgrade.mjs @rehearsalArgs --prepare-only
   if ($LASTEXITCODE -ne 0) { throw '数据库准备或迁移失败，停止升级' }
   ```

   确认 PostgreSQL 就绪、三个统一账号迁移成功；已有数据卷时确认备份。受信任的部署机操作系统账号可在同项目的一次性 API 容器执行以下命令。`--operator` 是审计标识，部署机和 Docker 的访问控制才是命令授权来源；`bootstrap-admin` 不会自动授予凭据管理权限。

   ```powershell
   docker @rehearsalCompose run --rm --no-deps -T `
     api node dist/modules/auth/credential-admin.js grant --target-id <主账号ID> --operator <运维审计标识>
   ```

   重置须由拥有 `canManageCredentials` 且未处于首次改密状态的操作者执行。既有权限管理页面仍只对业务管理员开放；只有凭据管理权限的操作者可持有效新模会话，从受控客户端同源调用 `POST /api/users/:id/reset-password`，按审核记录中的主账号 ID 重置，不开放权限目录。全局停用或恢复使用同一容器入口的 `set-enabled --actor-id <获权操作者ID> --target-id <主账号ID> --enabled false|true`。恢复不复活旧会话。

2. 在迁移后的同一镜像中用 `node dist/modules/maintenance/maintenance-identity.cli.js review --manifest /input/scope.json` 读取范围清单 `{ "ids": ["<维护人员ID>"] }`。在受限目录保存报告，逐人核实姓名、工号、岗位、启用状态和两厂权限。相似姓名只是线索。对停用、重号和归属冲突先人工核对，不能自动绑定。审批清单含 `batchId`、`approverId`、`ids`、`entries`；`ids` 与条目一一对应。条目为 `{ maintenanceAccountId, fingerprint, decision }`；从核验报告复制该人员的指纹。决策结构：

   - 关联已有主账号：`{ "kind": "bind", "userId": "<主账号ID>", "evidenceRef": "<核验凭证编号>" }`。
   - 建立维护专用账号：`{ "kind": "create", "username": "<唯一主用户名>", "evidenceRef": "<核验凭证编号>" }`。
   - 冻结：`{ "kind": "freeze", "reason": "<审批原因>" }`。

3. 在同一个演练终端执行 `node upgrade.mjs @rehearsalArgs` 并确认退出码为 0，再验证兼容认证版本及 HTTPS 入口。经单独批准后才在目标库使用 `apply --manifest /input/approved.json`；审批文件以只读卷挂载。含 `create` 的批次首次应用时加 `--passwords-stdin`，由受限进程通过非回显 stdin 传入 UTF-8 JSON 对象（键为维护人员 ID，值为一次性临时密码，最少 8 个字符）。Compose 使用 `-T`，不得把密码放在命令行、清单、报告、终端记录或 Git。相同批次使用同一审批清单重放，不需再次提供临时密码；审核指纹变化须重新审核，不得改写原批次。

4. 按已绑定、未切换、维护专用、两厂账号及同名冲突分别验收。对照主账号、厂区权限、历史工单、考勤及审计；只有审批单涉及的身份、废弃凭据和会话可以变化。检查两边分别登录、单边退出、改密后的跨平台撤销、旧页分页及报表。保留审批、应用和验收记录。开始处置后两条全量导入链路均禁止覆盖数据库。

5. 回退只切回旧页面资源，**保留本批认证 API、迁移与当前数据**。记录已验收兼容版本的 `manifest.json` SHA-256、提交及 API 镜像 ID。旧密码或切换前的旧令牌仍应失败。发现错绑即暂停后续批次，重新核验后用新批次及 `freeze --manifest /input/freeze.json` 冻结，撤销维护会话并保留原关联及审计；恢复须经专项修正和演练，不删除绑定。此门禁优先于下节旧库迁移回退说明：激活绑定后不得回滚认证 API、用旧快照替换数据库或恢复废弃密码。

## 恢复与回退

### 备份恢复验证

先恢复到新建的演练库。进入 PostgreSQL 容器使用 `pg_restore --exit-on-error --no-owner --no-privileges -d <演练库> <备份文件>`。可以先用 `docker cp` 将备份放入容器临时目录。恢复完成后核对迁移版本和数据记录数，并使用该库启动独立的 API smoke 环境。

若需恢复上一发布，使用 `docker image load -i previous-images.tar`，按 `previous-images.json` 把当时 API、Web 镜像 ID 分别标为 `mold-platform-api:offline`、`mold-platform-web:offline`。用已备份的 Compose 和配置指向恢复后验证的库。先确认兼容的迁移版本，再启动应用和入口。

### 旧库迁移：新版尚未接受业务写入且未激活统一账号绑定

停止新版入口，将域名或代理切回保持停写的旧实例。校验旧快照、入口和典型查询，解除旧端停写。新版库与演练记录可保留用于排查。

### 旧库迁移：新版已接受业务写入但未激活统一账号绑定

1. 停止新版 Web 和 API，记录截止时点并备份新版 PostgreSQL。保持旧平台停写。`$transfer` 与迁移步骤指向同一受控目录，确认每条命令成功后继续。

```powershell
$compose = @('compose', '-p', 'mold-platform', '--env-file', 'out/.env', '-f', 'out/compose.yml')
docker @compose stop web api
$dbContainer = docker @compose ps -q postgres
$stamp = [DateTime]::UtcNow.ToString('yyyyMMddTHHmmssfffZ')
$dump = "/tmp/rollback-$stamp.dump"
docker @compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$1"' sh $dump
docker cp "${dbContainer}:$dump" "${transfer}/reports/rollback-$stamp.dump"
```
2. 从新版容器按开放写入 UTC 时间导出审计和受影响的最终记录。

```powershell
docker compose -p mold-platform --env-file out/.env -f out/compose.yml run --rm --no-deps -T `
  -v "${transfer}/reports:/reports" api node dist/legacy-import/rollback-export.js `
  --since 2026-12-11T02:00:00.000Z --report /reports/rollback.json
```

3. 在旧快照副本中按业务编号及稳定 ID 回填。新模按 `newMoldIds` 新增整副模具和工序。既有模具及工序只更新审计点明的字段，保留其他历史原值。新维修按 `newRepairIds` 回填完整单据，保留同模号、判定和 `originalId`，并记录旧页面无法显示的返修对应关系。对软删按审计记录移出旧台账，归档删除前记录。
4. 对照新端操作记录逐笔核验数量、人员、日期、结论和关联。账号密码重置与改密由管理员在旧端重新处理，禁止复制或倒推明文。确认回填后的旧库可以打开、查到新增与修改记录，再恢复旧入口和写入。保留切换前快照、新库备份及已核验的回填清单。

## 每次发布的烟测清单

- [ ] 从离线包加载 API、Web 和 PostgreSQL 三种镜像，验证数据库迁移与 API 就绪。
- [ ] 从 HTTPS 访问新旧入口，验证同源 API、登录 Cookie、新模填报、报表下载和手机报修。
- [ ] 重建容器后确认数据卷保留，从 PostgreSQL 备份恢复至独立库并逐项核对。
- [ ] 保留数据卷并移除容器后，从新发布包升级。核对迁移前备份存在且属于同一 Compose 项目。
- [ ] 从只读快照迁移两次，验证记录数量、角色权限和同一截止日报表。
- [ ] 演练写入前切回旧入口，以及写入后导出、回填和核对再切回旧入口。

## 模具平台 Agent

### 部署

1. 用专用数据库、客户端和账号验收。在部署机的 `out/.env` 填写 `MCP_*` 配置，再按离线部署流程应用迁移。直接运行 API 时，从仓库根的 `.env.example` 取配置项。
2. 为 Web、API 和资源元数据使用同一 HTTPS 入口，证书必须能被本机 Codex 和浏览器信任。`APP_ORIGIN` 和 `MCP_PUBLIC_ORIGIN` 都设为该入口的 origin。MCP 对外路径为 `/api/mcp`。自定义代理应原样转发 `/api/` 与 `/.well-known/oauth-protected-resource/api/mcp`，保留 `Authorization`、`Origin`、`Accept`、`MCP-Protocol-Version` 和 `WWW-Authenticate`，并把 `/agent/*` 页面交给 Vue 的 history fallback。
3. 配置环境使用的 OAuth 提供方。验收提供方需发布发现文档，支持授权码和 PKCE S256，以及当前 Codex 采用的客户端注册与本机回调。授权时配置目标资源为完整的 `https://<平台域名>/api/mcp`。内省返回 `active`、`iss`、`sub`、`aud`、`exp` 和以空格分隔的 `scope`。撤销后验证内省返回 inactive。平台每次调用都核对令牌和当前平台账号权限。内省通过 `client_secret_basic` 校验服务器凭据，使用环境配置注入。
4. 平台管理员核验个人账号对应的 OAuth 签发方及主体后，以平台会话在 `POST /api/agent/mcp-identities` 登记 `{ "issuer": "...", "subject": "...", "userId": "平台账号 UUID" }`。接口需要同源 Cookie。重复的签发方和主体会触发 409。确认页继续使用平台 Cookie 登录。
5. 每个 API 进程会运行工序提醒 worker，默认每 5 秒检查一次。每个事务最多扫描 25 条候选订阅，通过数据库游标在重试或重启后续接。多个进程共用数据库时由事务锁裁定消费顺序。可用 `MCP_WATCH_WORKER_INTERVAL_MS` 指定间隔，值为 0 时当前进程停用 worker。部署时至少保留一个负责消费的进程。

| OAuth scope | 用途 |
| --- | --- |
| `molds:read` | 查询、分析、查看本人草稿或订阅、读取业务资源 |
| `molds:propose` | 按平台字段权限准备写入草稿 |
| `molds:watch` | 为本人登记或取消工序完成提醒 |

当前版本采用无状态 Streamable HTTP JSON 响应，SDK 验证的握手版本为 `2025-11-25`。通过授权的独立 GET 返回 405。等待与提醒通过数据库和站内通知处理。

### Codex 桌面端验收

给本机 Codex 添加 MCP 服务器，将域名换成验收环境的地址。

```toml
[mcp_servers.mold_platform]
url = "https://mold.example.com/api/mcp"
scopes = ["molds:read", "molds:propose", "molds:watch"]
```

执行 `codex mcp login mold_platform`，在浏览器以已绑定的验收身份完成授权，再在以本项目为工作目录的 Codex 桌面端验收。项目中的两项 Skills 位于 `.agents/skills/`，可以分别用 `$mold-query-analysis`、`$mold-stage-entry` 调用。记录 Codex 客户端版本、协议版本、授权方式、九项工具发现和 Prompts／Resources 的客户端可见情况。

- 用同机种的两副新模测试候选选择，核对精确模号的工序明细、延期与达成率。
- 通过 Codex 生成工序草稿。浏览器中核对差异，由发起人提交，再用 Codex 查询状态。检查普通账号、越权字段、已过期草稿、旧版本与重复确认。
- 登记完成提醒后退出 Codex，在平台填写完成日。站内「新模进度 → 站内提醒」显示一条通知。返回 Codex 可查到已命中。验证取消、过期和后台重启。

自动化验收使用独立测试库 `TEST_DATABASE_URL`。在该库应用全部迁移后运行 `pnpm --filter @mold-platform/api run test:e2e agent`，覆盖协议、基于合成内省响应的授权、草稿与通知。组织 OAuth 服务颁发的令牌和 Codex 桌面浏览器的登录回调纳入环境验收。
