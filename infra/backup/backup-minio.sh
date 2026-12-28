#!/bin/bash
set -euo pipefail
umask 077
fail() { echo "$1" >&2; exit 1; }

[[ ${S3_BUCKET:-} =~ ^[a-z0-9][a-z0-9.-]*$ ]] || fail '请将 S3_BUCKET 设为单个桶名。'
destination="/backups/$S3_BUCKET"
[[ $(</proc/self/mounts) == *' /backups '* && -w /backups ]] || fail '请检查 /backups 的挂载和写权限。'
[[ ! -L "$destination" ]] || fail '备份目录不能是符号链接。'
mkdir -p -- "$destination"

# 用容器现有账号连接本机，退出时清理临时配置。
MC_CONFIG_DIR=$(mktemp -d /tmp/mes-mc.XXXXXXXX)
export MC_CONFIG_DIR
trap 'rm -rf -- "$MC_CONFIG_DIR"' EXIT
trap 'exit 1' HUP INT TERM
printf '%s\n%s\n' "${MINIO_ROOT_USER:?}" "${MINIO_ROOT_PASSWORD:?}" |
  mc alias set mesbackup http://127.0.0.1:9000 --api S3v4 --path on >/dev/null 2>&1 || fail '无法配置本机 MinIO 连接。'

# 同名冲突时 mc 可能只输出错误，退出码仍为 0。
errors="$MC_CONFIG_DIR/errors"
if ! mc mirror --quiet --summary --max-workers 1 "mesbackup/$S3_BUCKET/" "$destination/" 2>"$errors" || [[ -s "$errors" ]]; then
  cat "$errors" >&2
  exit 1
fi
