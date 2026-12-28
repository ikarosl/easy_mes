# 怎样在 Coolify 配置单机备份？

本文适用于用仓库 Compose 模板部署的 Service。运维人员在 Coolify 的持久化存储中保存脚本，在原容器中执行定时任务。仅保存 Compose 不会启用备份。

## 怎样挂载脚本和备份目录？

1. 在宿主机确认下表的备份目录专供本环境使用，预留全部附件、数据库副本和业务增长所需空间。新目录可由 root 用 `install -d -m 0700 /srv/easy-mes/backups/database /srv/easy-mes/backups/attachments` 创建。已有目录先核对内容和权限，确保任务执行用户可以读写。
2. 在各自 Service 的 **Configuration → General → Edit Compose File** 中按模板补充挂载和环境变量。已有环境保留原数据卷、账号、端口、网络和 MinIO 许可文件挂载。不要直接用演练凭据覆盖现有配置。
3. 保存后打开 **Configuration → Persistent Storage → Files**。按下表核对脚本的目标路径，将链接中的完整脚本粘贴到对应的 **Content** 并保存。不要覆盖 MinIO 许可文件。保留单个 `$` 和 LF 换行。仓库更新后需要在面板同步内容。
4. 在维护时段重新部署受影响的服务，确认健康检查通过。在宿主机执行 `df -h /srv/easy-mes/backups/database /srv/easy-mes/backups/attachments` 核对磁盘和剩余空间，再到各自容器终端手动执行下方的任务命令。

| 服务模板 | 在面板填写的文件 | 容器内脚本 | 宿主机目录，容器内均挂到 `/backups` |
| --- | --- | --- | --- |
| [mysql](../compose/coolify/mysql.yml) | [backup-mysql.sh](../backup/backup-mysql.sh) | `/scripts/backup-mysql.sh` | `/srv/easy-mes/backups/database` |
| [minio](../compose/coolify/minio.yml) | [backup-minio.sh](../backup/backup-minio.sh) | `/scripts/backup-minio.sh` | `/srv/easy-mes/backups/attachments` |

脚本挂载的 `is_directory: false` 是 [Coolify 扩展](https://coolify.io/docs/services/configuration/persistent-storage)。保留相对源路径，不填 `content`，也不设为只读，才能从面板维护文件内容。原生 Docker Compose 不识别此扩展。脚本可在容器内执行，只有可信的运维人员应能修改它。

## 定时任务和邮件怎样设置？

先在 Coolify 的 **Servers → 对应服务器 → General → Server timezone** 核对时区。下表按 `Asia/Shanghai` 设置，每天北京时间 02:00 备份 MySQL，02:30 备份附件。若服务器使用 UTC，两个任务的 Cron 分别填 `0 18 * * *` 和 `30 18 * * *`。

在对应 Service 的 **Configuration → Scheduled Tasks → Add task** 新建任务。启用 **Run in a shell**，填写下表中的命令，不加 `docker exec`。按首次执行耗时留足超时时间。

| 任务 | 容器 | Cron | 命令 |
| --- | --- | --- | --- |
| MySQL 业务库全备 | `mysql` | `0 2 * * *` | `test -s /scripts/backup-mysql.sh && bash /scripts/backup-mysql.sh` |
| MinIO 附件增量备份 | `minio` | `30 2 * * *` | `test -s /scripts/backup-minio.sh && bash /scripts/backup-minio.sh` |

`test -s` 在文件缺失或为空时返回失败。先用 **Execute now** 执行，在 **Recent executions** 核对退出状态和实际文件。若没有脚本内容，先在持久化存储中补齐。不要同时从终端和定时任务运行同一个脚本。

在团队 **Notifications → Email** 核对收件人并启用 **Scheduled task failure**。脚本失败时返回非零退出码，任务超时也会判为失败。可用临时任务执行 `exit 1` 验收邮件，收到后移除临时任务，勿修改正式备份命令。

[Coolify 的通知规则](https://coolify.io/docs/core/automation/scheduled-tasks/overview)按任务分别生效。首次失败通知，持续失败时每天最多通知一次。容器未运行导致任务跳过时不发失败邮件。定期查看最后一次成功记录，连续失败导致自动停用时，排障后重新启用任务。

## MySQL 怎样保留 3 份日副本、3 份月副本和 2 份半年副本？

脚本在 MySQL 8.4 容器内使用 `MYSQL_USER` 和 `MYSQL_PASSWORD` 连接本机 3306。核对 `MYSQL_DATABASE` 是 API 使用的业务库，账号可导出全库。导出期间不要改表。副本包含本项目业务库的表结构和数据，不含 MySQL 账号、其他库或附件。

每天只导出一次即可。脚本按北京时间计算周期。可在 MySQL 资源中分别修改下列[环境变量](../deploy.env.example)，填写正整数。调小份数后，下次成功运行会清理超出的旧副本。

| 子目录 | 保留数量 | 哪一次备份留在这里 |
| --- | --- | --- |
| `daily/` | `BACKUP_KEEP_DAILY=3` | 每天最后一次成功备份 |
| `monthly/` | `BACKUP_KEEP_MONTHLY=3` | 每月首次成功备份 |
| `half-yearly/` | `BACKUP_KEEP_HALF_YEARLY=2` | 1 至 6 月、7 至 12 月各自首次成功备份 |

导出、压缩和 `gzip -t` 检查通过后才生成正式的 `.sql.gz` 文件。首次运行用 `ls -li /backups/*/` 核对三个目录，来自同一次导出的文件编号相同，使用硬链接共享磁盘空间。宿主机目录需支持硬链接。清理只处理本库各目录中按周期命名的副本。不要原地编辑压缩包。异常中断留下的 `.partial` 文件不能用于恢复。

## MinIO 附件怎样做增量备份？

在 MinIO 资源中单独核对 `S3_BUCKET` 与 API 的实际桶名一致。脚本通过镜像自带的 `mc` 和容器现有的 `MINIO_ROOT_USER`、`MINIO_ROOT_PASSWORD` 访问 `http://127.0.0.1:9000`。不要把密码填入脚本或任务命令。无需安装 Rclone。

脚本先检查 `/backups` 已挂载且可写，再用 `mc mirror` 列举整个桶，按原对象键将缺少的文件复制到 `/backups/<桶名>/`，同时只复制一个文件。首次复制全部附件，后续执行复用同一目录。源桶清理文件后，备份端继续保留原文件，不按日、月、半年另存。定期查看磁盘剩余空间。

首次执行后核对宿主机目录，在任务日志中查看 `mc mirror` 汇总的 `Transferred`（本次传输量）。没有新增文件时，重复执行应显示 `0 B`。脚本不做第二次扫描，也不逐字节校验已有副本。

同名冲突时，`mc mirror` 可能输出错误却返回成功。只要命令返回非零退出码或向标准错误写入内容，脚本就会返回失败。任务日志会保留标准错误中的内容。警告也可能触发失败通知。遇到冲突时，先核对源文件和已有副本，处理后重跑。

## 两个任务都成功，能直接恢复吗？

两个任务独立运行，错开时间也不能保证同一恢复点。升级、换库前按[停写要求](database-initialization.md#怎样执行迁移并检查结果)停止写入，等在途上传和清理结束，依次执行两条备份命令。核对数据库中仍需保留的文件在备份目录中齐全，历史附件若登记在其他桶中，还需分别备份。

当天再次运行会替换日副本。迁移前将停写后生成的日副本另存到三个自动清理目录之外，记录备份时间和镜像版本。按[备份与恢复要求](coolify-single-server.md#备份与恢复边界)保留部署资料，在独立目标验证恢复结果。
