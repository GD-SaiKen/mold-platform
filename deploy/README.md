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

## 恢复与回退

### 备份恢复验证

先恢复到新建的演练库。进入 PostgreSQL 容器使用 `pg_restore --exit-on-error --no-owner --no-privileges -d <演练库> <备份文件>`。可以先用 `docker cp` 将备份放入容器临时目录。恢复完成后核对迁移版本和数据记录数，并使用该库启动独立的 API smoke 环境。

若需恢复上一发布，使用 `docker image load -i previous-images.tar`，按 `previous-images.json` 把当时 API、Web 镜像 ID 分别标为 `mold-platform-api:offline`、`mold-platform-web:offline`。用已备份的 Compose 和配置指向恢复后验证的库。先确认兼容的迁移版本，再启动应用和入口。

### 新版尚未接受业务写入

停止新版入口，将域名或代理切回保持停写的旧实例。校验旧快照、入口和典型查询，解除旧端停写。新版库与演练记录可保留用于排查。

### 新版已接受业务写入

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
