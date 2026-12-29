#!/usr/bin/env bash
set -euo pipefail

BACKUP_ROOT="${BACKUP_ROOT:-/opt/dehkadeh-noc-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_ROOT"

echo "شروع بکاپ آنلاین SQLite (حالت امن WAL)..."
docker exec dehkadeh-noc-app sqlite3 /data/noc.sqlite ".backup '/data/backups/noc-$STAMP.sqlite'"
docker cp "dehkadeh-noc-app:/data/backups/noc-$STAMP.sqlite" "$BACKUP_ROOT/noc-$STAMP.sqlite"
docker exec dehkadeh-noc-app rm -f "/data/backups/noc-$STAMP.sqlite"

echo "آرشیو پوشه فایل‌های پیوست..."
docker cp dehkadeh-noc-app:/data/uploads "$BACKUP_ROOT/uploads-$STAMP"
tar -czf "$BACKUP_ROOT/noc-full-$STAMP.tar.gz" -C "$BACKUP_ROOT" "noc-$STAMP.sqlite" "uploads-$STAMP"
rm -rf "$BACKUP_ROOT/noc-$STAMP.sqlite" "$BACKUP_ROOT/uploads-$STAMP"

find "$BACKUP_ROOT" -name "noc-full-*.tar.gz" -mtime +"$RETENTION_DAYS" -delete
echo "بکاپ با موفقیت ذخیره شد: $BACKUP_ROOT/noc-full-$STAMP.tar.gz"
