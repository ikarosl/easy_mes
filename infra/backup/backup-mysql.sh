#!/bin/bash
set -euo pipefail
umask 077
export TZ=Asia/Shanghai LC_ALL=C
shopt -s nullglob

: "${MYSQL_DATABASE:?未配置 MYSQL_DATABASE}" "${MYSQL_USER:?未配置 MYSQL_USER}" "${MYSQL_PASSWORD:?未配置 MYSQL_PASSWORD}"
keep_daily=${BACKUP_KEEP_DAILY:-3}
keep_monthly=${BACKUP_KEEP_MONTHLY:-3}
keep_half_yearly=${BACKUP_KEEP_HALF_YEARLY:-2}
for count in "$keep_daily" "$keep_monthly" "$keep_half_yearly"; do
  if [[ ! "$count" =~ ^[1-9][0-9]{0,8}$ ]]; then
    echo '备份保留份数必须为正整数，请核对 BACKUP_KEEP_*。' >&2
    exit 1
  fi
done

# 防止挂载缺失时把备份留在容器的可写层。
while read -r _ _ _ _ mount_path _; do
  [[ "$mount_path" != /backups ]] || break
done < /proc/self/mountinfo
if [[ "$MYSQL_DATABASE" == */* || "${mount_path:-}" != /backups || ! -w /backups ]]; then
  echo '请检查业务库名和 /backups 目录挂载及写权限。' >&2
  exit 1
fi
for directory in /backups/{daily,monthly,half-yearly}; do
  if [[ -L "$directory" ]]; then
    echo "备份目录不能是符号链接，请检查 $directory。" >&2
    exit 1
  fi
  mkdir -p -- "$directory"
done
day=$(date +%Y-%m-%d)
month=${day%-*}
half=1
if [[ "${month#*-}" > 06 ]]; then half=2; fi
daily="/backups/daily/$MYSQL_DATABASE-$day.sql.gz"
monthly="/backups/monthly/$MYSQL_DATABASE-$month.sql.gz"
half_yearly="/backups/half-yearly/$MYSQL_DATABASE-${day%%-*}-H$half.sql.gz"

partial=''
client_file=$(mktemp /tmp/mes-mysql.XXXXXXXX)
cleanup() {
  rm -f -- "$client_file"
  if [[ -n "$partial" ]]; then rm -f -- "$partial"; fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

# 按 MySQL 选项文件规则转义密码，避免在命令行或任务输出中暴露密码。
password=${MYSQL_PASSWORD//\\/\\\\}
password=${password//\"/\\\"}
password=${password//$'\n'/\\n}
password=${password//$'\r'/\\r}
printf '[client]\npassword="%s"\n' "$password" > "$client_file"
unset password MYSQL_PASSWORD MYSQL_ROOT_PASSWORD

partial=$(mktemp /backups/daily/.mysql-XXXXXXXX.partial)
if ! mysqldump --defaults-file="$client_file" --no-login-paths \
  --protocol=TCP --host=127.0.0.1 --port=3306 --user="$MYSQL_USER" \
  --single-transaction --quick --no-tablespaces --set-gtid-purged=OFF \
  --default-character-set=utf8mb4 --hex-blob -- "$MYSQL_DATABASE" | gzip -c > "$partial"; then
  echo 'MySQL 导出或压缩失败，请检查业务库、导出权限和磁盘空间。' >&2
  exit 1
fi
gzip -t -- "$partial"

# 月和半年各保留当期首次成功的压缩包。当天重跑只替换日副本。
for archive in "$monthly" "$half_yearly"; do
  if [[ ! -e "$archive" ]]; then
    ln -T -- "$partial" "$archive"
  elif [[ ! -f "$archive" || ! -s "$archive" || -L "$archive" ]]; then
    echo "已有副本异常，请检查 $archive。" >&2
    exit 1
  fi
done
mv -fT -- "$partial" "$daily"
partial=''

# 只匹配本库的正式副本。固定宽度的日期按文件名从旧到新排列。
prune() {
  local keep=$1
  shift
  while (( $# > keep )); do
    rm -- "$1"
    shift
  done
}
prune "$keep_daily" /backups/daily/"$MYSQL_DATABASE"-[0-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9].sql.gz
prune "$keep_monthly" /backups/monthly/"$MYSQL_DATABASE"-[0-9][0-9][0-9][0-9]-[01][0-9].sql.gz
prune "$keep_half_yearly" /backups/half-yearly/"$MYSQL_DATABASE"-[0-9][0-9][0-9][0-9]-H[12].sql.gz
printf 'MySQL 备份完成，日副本 %s，月副本 %s，半年副本 %s\n' "$daily" "$monthly" "$half_yearly"
