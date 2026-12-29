#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Dehkadeh Web NOC - Interactive Ubuntu Deployment Wizard
# سامانه خدمات پشتیبانی دهکده مجازی وب - نصب و راه‌اندازی آسان تعاملی
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Colors (disabled when not outputting to a TTY)
if [ -t 1 ]; then
  C_RESET='\033[0m'
  C_BLUE='\033[1;34m'
  C_GREEN='\033[1;32m'
  C_YELLOW='\033[1;33m'
  C_RED='\033[1;31m'
  C_CYAN='\033[1;36m'
else
  C_RESET='' C_BLUE='' C_GREEN='' C_YELLOW='' C_RED='' C_CYAN=''
fi

info()  { printf "${C_BLUE}[INFO]${C_RESET} %s\n" "$*"; }
ok()    { printf "${C_GREEN}[OK]${C_RESET} %s\n" "$*"; }
warn()  { printf "${C_YELLOW}[WARN]${C_RESET} %s\n" "$*"; }
err()   { printf "${C_RED}[ERROR]${C_RESET} %s\n" "$*" >&2; }

banner() {
  printf "\n${C_CYAN}============================================================${C_RESET}\n"
  printf "${C_CYAN}  Dehkadeh Web NOC | خدمات پشتیبانی دهکده مجازی وب${C_RESET}\n"
  printf "${C_CYAN}  Interactive Ubuntu + Docker + Nginx + SSL Installer${C_RESET}\n"
  printf "${C_CYAN}============================================================${C_RESET}\n\n"
}

usage() {
  cat <<'EOF'
Usage / نحوه استفاده:
  sudo bash deploy.sh                           # نصب تعاملی (پیشنهادی - تمام اطلاعات را می‌پرسد)
  sudo bash deploy.sh <domain> <ssl-email>      # نصب سریع با آرگومان
  sudo bash deploy.sh --change-domain <domain> <email>  # تغییر دامنه و دریافت SSL جدید
  sudo bash deploy.sh --retry-ssl               # تلاش مجدد برای دریافت گواهی SSL
  sudo bash deploy.sh --update                  # به‌روزرسانی از گیتهاب و ری‌بیلد کانتینرها
  sudo bash deploy.sh --help                    # نمایش راهنما
EOF
}

# Read input safely even when piped from curl
read_line() {
  local prompt="$1"
  local out_var="$2"
  local val=""
  if [ -r /dev/tty ]; then
    printf "%s" "$prompt" > /dev/tty
    IFS= read -r val < /dev/tty || true
  else
    printf "%s" "$prompt"
    IFS= read -r val || true
  fi
  val="${val//$'\r'/}"
  val="${val//$'\n'/}"
  printf -v "$out_var" '%s' "$val"
}

read_secret() {
  local prompt="$1"
  local out_var="$2"
  local val=""
  if [ -r /dev/tty ]; then
    printf "%s" "$prompt" > /dev/tty
    IFS= read -r -s val < /dev/tty || true
    printf "\n" > /dev/tty
  else
    printf "%s" "$prompt"
    IFS= read -r -s val || true
    printf "\n"
  fi
  val="${val//$'\r'/}"
  val="${val//$'\n'/}"
  printf -v "$out_var" '%s' "$val"
}

ask() {
  local prompt="$1"
  local default="${2:-}"
  local out_var="$3"
  local answer=""
  if [ -n "$default" ]; then
    read_line "$prompt [$default]: " answer
    [ -z "$answer" ] && answer="$default"
  else
    read_line "$prompt: " answer
  fi
  printf -v "$out_var" '%s' "$answer"
}

ask_yes_no() {
  local prompt="$1"
  local default="${2:-n}"
  local hint="[y/N]"
  [ "$default" = "y" ] && hint="[Y/n]"
  local answer=""
  while true; do
    read_line "$prompt $hint: " answer
    answer="${answer:-$default}"
    case "${answer,,}" in
      y|yes|بله) return 0 ;;
      n|no|خیر)  return 1 ;;
      *) warn "لطفاً y (بله) یا n (خیر) وارد کنید." ;;
    esac
  done
}

normalize_domain() {
  local d="$1"
  d="$(printf '%s' "$d" | tr -d '[:space:]' | tr '[:upper:]' '[:lower:]')"
  d="${d#http://}"
  d="${d#https://}"
  d="${d%%/*}"
  d="${d%%\?*}"
  d="${d%%#*}"
  # Strip port if user pasted domain:port
  d="${d%%:*}"
  printf '%s' "$d"
}

is_ipv4() {
  local ip="$1"
  [[ "$ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || return 1
  local IFS='.'
  read -r a b c d <<< "$ip"
  [ "$a" -le 255 ] && [ "$b" -le 255 ] && [ "$c" -le 255 ] && [ "$d" -le 255 ]
}

is_valid_host() {
  local h="$1"
  [ -n "$h" ] || return 1
  if is_ipv4 "$h"; then return 0; fi
  [[ "$h" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$ ]]
}

is_valid_email() {
  [[ "$1" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]]
}

is_valid_port() {
  [[ "$1" =~ ^[0-9]+$ ]] && [ "$1" -ge 1 ] && [ "$1" -le 65535 ]
}

sanitize_env_value() {
  local v="$1"
  v="${v//$'\r'/}"
  v="${v//$'\n'/}"
  printf '%s' "$v"
}

get_env_value() {
  local key="$1"
  local file="${2:-.env}"
  [ -f "$file" ] || return 0
  local line
  line="$(grep -E "^${key}=" "$file" | tail -n 1 || true)"
  printf '%s' "${line#${key}=}"
}

set_env_key() {
  local key="$1"
  local value
  value="$(sanitize_env_value "$2")"
  local file="${3:-.env}"
  local tmp="${file}.tmp.$$"
  umask 077
  if [ -f "$file" ] && grep -qE "^${key}=" "$file"; then
    awk -v k="$key" -v v="$value" 'BEGIN{OFS=""} index($0, k "=")==1 {print k, "=", v; next} {print}' "$file" > "$tmp"
  else
    [ -f "$file" ] && cat "$file" > "$tmp" || : > "$tmp"
    printf '%s=%s\n' "$key" "$value" >> "$tmp"
  fi
  mv "$tmp" "$file"
  chmod 600 "$file"
}

mask_secret() {
  local s="$1"
  if [ -z "$s" ]; then
    printf '(خالی)'
  else
    printf '********'
  fi
}

require_root_or_docker() {
  if [ "$(id -u)" -ne 0 ] && ! groups 2>/dev/null | grep -qw docker; then
    warn "توصیه می‌شود اسکریپت را با sudo اجرا کنید: sudo bash deploy.sh"
  fi
}

ensure_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    info "Docker یافت نشد؛ در حال نصب خودکار Docker..."
    curl -fsSL https://get.docker.com | sh
  fi
  if ! docker compose version >/dev/null 2>&1; then
    err "افزونه docker compose در دسترس نیست. لطفاً Docker Engine جدید را نصب کنید."
    exit 1
  fi
  if command -v systemctl >/dev/null 2>&1; then
    systemctl enable --now docker >/dev/null 2>&1 || true
  fi
  ok "Docker و Docker Compose آماده هستند."
}

ensure_openssl() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

write_nginx_http() {
  local domain="$1"
  mkdir -p nginx
  cat > nginx/default.conf <<EOF
server {
    listen 80;
    server_name ${domain};

    client_max_body_size 50M;

    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    # SSE Real-Time Stream (no buffering)
    location /api/events {
        proxy_pass http://noc-app:3000;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding off;
        proxy_read_timeout 24h;
    }

    location / {
        proxy_pass http://noc-app:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
        proxy_read_timeout 120s;
    }
}
EOF
}

write_nginx_https() {
  local domain="$1"
  mkdir -p nginx
  cat > nginx/default.conf <<EOF
server {
    listen 80;
    server_name ${domain};

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://\$host\$request_uri;
    }
}

server {
    listen 443 ssl;
    http2 on;
    server_name ${domain};

    ssl_certificate /etc/letsencrypt/live/${domain}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${domain}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;

    client_max_body_size 50M;

    # Security Headers
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    # SSE Real-Time Stream (no buffering)
    location /api/events {
        proxy_pass http://noc-app:3000;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding off;
        proxy_read_timeout 24h;
    }

    location / {
        proxy_pass http://noc-app:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
        proxy_read_timeout 120s;
    }
}
EOF
}

write_env_file() {
  local app_url="$1"
  local tmp_file=".env.tmp.$$"
  umask 077
  {
    printf 'APP_URL=%s\n' "$(sanitize_env_value "$app_url")"
    printf 'DOMAIN=%s\n' "$(sanitize_env_value "$DOMAIN")"
    printf 'ENABLE_SSL=%s\n' "$(sanitize_env_value "$ENABLE_SSL")"
    printf 'SSL_EMAIL=%s\n' "$(sanitize_env_value "$SSL_EMAIL")"
    printf 'HTTP_PORT=%s\n' "$(sanitize_env_value "$HTTP_PORT")"
    printf 'HTTPS_PORT=%s\n' "$(sanitize_env_value "$HTTPS_PORT")"
    printf 'DATA_DIR=/data\n'
    printf 'SESSION_SECRET=%s\n' "$(sanitize_env_value "$SESSION_SECRET")"
    printf 'ADMIN_PASSCODE=%s\n' "$(sanitize_env_value "$ADMIN_PASSCODE")"
    printf '\n# Melipayamak SMS (Server-side only)\n'
    printf 'MELIPAYAMAK_USERNAME=%s\n' "$(sanitize_env_value "$MELIPAYAMAK_USERNAME")"
    printf 'MELIPAYAMAK_PASSWORD=%s\n' "$(sanitize_env_value "$MELIPAYAMAK_PASSWORD")"
    printf 'MELIPAYAMAK_FROM=%s\n' "$(sanitize_env_value "$MELIPAYAMAK_FROM")"
    printf 'MELIPAYAMAK_BODY_ID_TICKET=%s\n' "$(sanitize_env_value "$MELIPAYAMAK_BODY_ID_TICKET")"
    printf 'MELIPAYAMAK_BODY_ID_REPLY=%s\n' "$(sanitize_env_value "$MELIPAYAMAK_BODY_ID_REPLY")"
    printf 'MELIPAYAMAK_BODY_ID_ALERT=%s\n' "$(sanitize_env_value "$MELIPAYAMAK_BODY_ID_ALERT")"
    printf '\n# Bale & Telegram Bots (Server-side only)\n'
    printf 'BALE_BOT_TOKEN=%s\n' "$(sanitize_env_value "$BALE_BOT_TOKEN")"
    printf 'BALE_ADMIN_CHAT_ID=%s\n' "$(sanitize_env_value "$BALE_ADMIN_CHAT_ID")"
    printf 'TELEGRAM_BOT_TOKEN=%s\n' "$(sanitize_env_value "$TELEGRAM_BOT_TOKEN")"
    printf 'TELEGRAM_ADMIN_CHAT_ID=%s\n' "$(sanitize_env_value "$TELEGRAM_ADMIN_CHAT_ID")"
    printf '\n# SMTP Email (Server-side only)\n'
    printf 'SMTP_HOST=%s\n' "$(sanitize_env_value "$SMTP_HOST")"
    printf 'SMTP_PORT=%s\n' "$(sanitize_env_value "$SMTP_PORT")"
    printf 'SMTP_SECURE=%s\n' "$(sanitize_env_value "$SMTP_SECURE")"
    printf 'SMTP_USER=%s\n' "$(sanitize_env_value "$SMTP_USER")"
    printf 'SMTP_PASS=%s\n' "$(sanitize_env_value "$SMTP_PASS")"
    printf 'SMTP_FROM=%s\n' "$(sanitize_env_value "$SMTP_FROM")"
  } > "$tmp_file"
  mv "$tmp_file" .env
  chmod 600 .env
  ok "فایل تنظیمات .env با سطح دسترسی امن (600) ذخیره شد."
}

wait_for_app_health() {
  info "منتظر آماده شدن سرویس اپلیکیشن..."
  local tries=0
  while [ "$tries" -lt 30 ]; do
    if docker exec dehkadeh-noc-app curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
      ok "سرویس noc-app سالم و در حال اجرا است."
      return 0
    fi
    tries=$((tries + 1))
    sleep 2
  done
  warn "بررسی سلامت noc-app طولانی شد؛ وضعیت لاگ‌ها را با docker compose logs noc-app بررسی کنید."
  return 1
}

issue_ssl_cert() {
  local domain="$1"
  local email="$2"
  info "در حال دریافت گواهی SSL رایگان (Let's Encrypt) برای $domain ..."
  if docker compose run --rm --entrypoint certbot certbot certonly \
    --webroot --webroot-path=/var/www/certbot \
    -d "$domain" --email "$email" --agree-tos --no-eff-email --non-interactive; then
    write_nginx_https "$domain"
    if docker compose exec -T nginx nginx -t >/dev/null 2>&1; then
      docker compose exec -T nginx nginx -s reload
      docker compose up -d certbot
      ok "گواهی SSL با موفقیت فعال شد و تمدید خودکار در حال اجراست."
      return 0
    else
      warn "تنظیمات Nginx HTTPS با خطا مواجه شد؛ بازگشت به حالت HTTP."
      write_nginx_http "$domain"
      docker compose exec -T nginx nginx -s reload || true
      return 1
    fi
  else
    warn "دریافت گواهی SSL ناموفق بود (ممکن است DNS دامنه هنوز ست نشده یا پورت 80 بسته باشد)."
    warn "سامانه فعلاً روی HTTP فعال است. پس از تنظیم DNS این دستور را بزنید:"
    printf "   sudo bash deploy.sh --retry-ssl\n"
    return 1
  fi
}

setup_backup_cron() {
  if ! command -v crontab >/dev/null 2>&1; then
    warn "دستور crontab روی این سیستم نصب نیست؛ بکاپ خودکار فعال نشد."
    return 0
  fi
  chmod +x "$SCRIPT_DIR/backup.sh"
  local cron_line="0 3 * * * /bin/bash ${SCRIPT_DIR}/backup.sh >> /var/log/dehkadeh-noc-backup.log 2>&1"
  local existing
  existing="$(crontab -l 2>/dev/null || true)"
  {
    printf '%s\n' "$existing" | grep -Fv "${SCRIPT_DIR}/backup.sh" || true
    printf '%s\n' "$cron_line"
  } | sed '/^$/d' | crontab -
  ok "بکاپ روزانه خودکار (هر شب ساعت 03:00 بامداد) در Cron ثبت شد."
}

# --- Subcommands ---
case "${1:-}" in
  --help|-h)
    usage
    exit 0
    ;;
  --update)
    banner
    ensure_docker
    info "در حال دریافت آخرین تغییرات از گیتهاب..."
    git -c core.fileMode=false pull --ff-only
    info "در حال بیلد و اجرای مجدد کانتینرها (بدون حذف دیتابیس و پیوست‌ها)..."
    docker compose up -d --build
    wait_for_app_health || true
    docker compose ps
    ok "به‌روزرسانی با موفقیت انجام شد."
    exit 0
    ;;
  --retry-ssl)
    banner
    ensure_docker
    if [ ! -f .env ]; then
      err "فایل .env یافت نشد. ابتدا sudo bash deploy.sh را اجرا کنید."
      exit 1
    fi
    DOMAIN="$(get_env_value DOMAIN .env)"
    SSL_EMAIL="$(get_env_value SSL_EMAIL .env)"
    if [ -z "$DOMAIN" ]; then
      ask "Domain (نام دامنه)" "" DOMAIN
      DOMAIN="$(normalize_domain "$DOMAIN")"
    fi
    if [ -z "$SSL_EMAIL" ]; then
      ask "SSL Email (ایمیل برای Let's Encrypt)" "" SSL_EMAIL
    fi
    if ! is_valid_host "$DOMAIN" || is_ipv4 "$DOMAIN"; then
      err "برای دریافت SSL یک دامنه معتبر (نه IP) وارد کنید."
      exit 1
    fi
    if ! is_valid_email "$SSL_EMAIL"; then
      err "فرمت ایمیل نامعتبر است."
      exit 1
    fi
    write_nginx_http "$DOMAIN"
    docker compose up -d noc-app nginx
    wait_for_app_health || true
    if issue_ssl_cert "$DOMAIN" "$SSL_EMAIL"; then
      set_env_key APP_URL "https://${DOMAIN}" .env
      set_env_key ENABLE_SSL "y" .env
      set_env_key SSL_EMAIL "$SSL_EMAIL" .env
      docker compose up -d noc-app
      ok "آدرس جدید سامانه: https://${DOMAIN}"
    fi
    exit 0
    ;;
  --change-domain)
    banner
    ensure_docker
    if [ ! -f .env ]; then
      err "فایل .env یافت نشد. ابتدا sudo bash deploy.sh را اجرا کنید."
      exit 1
    fi
    RAW_NEW_DOMAIN="${2:-}"
    NEW_EMAIL="${3:-}"
    SSL_FLAG="${4:-}"
    if [ -z "$RAW_NEW_DOMAIN" ]; then
      ask "New Domain or IP (نام دامنه یا IP جدید)" "$(get_env_value DOMAIN .env)" RAW_NEW_DOMAIN
    fi
    DOMAIN="$(normalize_domain "$RAW_NEW_DOMAIN")"
    if ! is_valid_host "$DOMAIN"; then
      err "نام دامنه یا IP نامعتبر است: $DOMAIN"
      exit 1
    fi
    WANT_SSL="y"
    if [ "$SSL_FLAG" = "--http-only" ] || [ "$NEW_EMAIL" = "--http-only" ] || is_ipv4 "$DOMAIN"; then
      WANT_SSL="n"
      [ "$NEW_EMAIL" = "--http-only" ] && NEW_EMAIL=""
    else
      if [ -z "$NEW_EMAIL" ]; then
        ask "Email for SSL notifications (ایمیل گواهی SSL)" "$(get_env_value SSL_EMAIL .env)" NEW_EMAIL
      fi
      if ! is_valid_email "$NEW_EMAIL"; then
        err "فرمت ایمیل نامعتبر است: $NEW_EMAIL"
        exit 1
      fi
    fi

    info "در حال تغییر دامنه به $DOMAIN ..."
    set_env_key DOMAIN "$DOMAIN" .env
    write_nginx_http "$DOMAIN"
    docker compose up -d noc-app nginx
    wait_for_app_health || true
    docker compose exec -T nginx nginx -s reload || true

    if [ "$WANT_SSL" = "y" ]; then
      set_env_key SSL_EMAIL "$NEW_EMAIL" .env
      if issue_ssl_cert "$DOMAIN" "$NEW_EMAIL"; then
        set_env_key APP_URL "https://${DOMAIN}" .env
        set_env_key ENABLE_SSL "y" .env
        docker compose up -d noc-app
        ok "دامنه و گواهی SSL با موفقیت تغییر یافت: https://${DOMAIN}"
      else
        set_env_key APP_URL "http://${DOMAIN}" .env
        set_env_key ENABLE_SSL "n" .env
        docker compose up -d noc-app
      fi
    else
      set_env_key APP_URL "http://${DOMAIN}" .env
      set_env_key ENABLE_SSL "n" .env
      docker compose up -d noc-app
      ok "دامنه بدون SSL روی HTTP فعال شد: http://${DOMAIN}"
    fi
    exit 0
    ;;
esac

# --- Main Interactive or CLI Install ---
banner
require_root_or_docker

# Defaults
DOMAIN=""
ENABLE_SSL="y"
SSL_EMAIL=""
HTTP_PORT="80"
HTTPS_PORT="443"
SESSION_SECRET=""
ADMIN_PASSCODE=""
MELIPAYAMAK_USERNAME=""
MELIPAYAMAK_PASSWORD=""
MELIPAYAMAK_FROM=""
MELIPAYAMAK_BODY_ID_TICKET=""
MELIPAYAMAK_BODY_ID_REPLY=""
MELIPAYAMAK_BODY_ID_ALERT=""
BALE_BOT_TOKEN=""
BALE_ADMIN_CHAT_ID=""
TELEGRAM_BOT_TOKEN=""
TELEGRAM_ADMIN_CHAT_ID=""
SMTP_HOST=""
SMTP_PORT="587"
SMTP_SECURE="false"
SMTP_USER=""
SMTP_PASS=""
SMTP_FROM=""
SETUP_CRON="y"
USE_EXISTING_ENV="n"

# Quick CLI mode: sudo bash deploy.sh <domain> <email>
CLI_MODE="n"
if [ -n "${1:-}" ]; then
  DOMAIN="$(normalize_domain "$1")"
  SSL_EMAIL="${2:-}"
  CLI_MODE="y"
  if is_ipv4 "$DOMAIN" || [ -z "$SSL_EMAIL" ]; then
    ENABLE_SSL="n"
  else
    ENABLE_SSL="y"
  fi
fi

# Handle existing .env safely
if [ -f .env ] && [ "$CLI_MODE" = "n" ]; then
  warn "فایل .env قبلی پیدا شد!"
  printf "  1) Keep existing .env and start/rebuild (نگهداری تنظیمات فعلی و اجرا)\n"
  printf "  2) Reconfigure everything (ورود مجدد تمام اطلاعات)\n"
  printf "  3) Cancel (انصراف)\n"
  ask "انتخاب شما" "1" env_choice
  case "$env_choice" in
    1)
      USE_EXISTING_ENV="y"
      DOMAIN="$(get_env_value DOMAIN .env)"
      ENABLE_SSL="$(get_env_value ENABLE_SSL .env)"
      SSL_EMAIL="$(get_env_value SSL_EMAIL .env)"
      HTTP_PORT="$(get_env_value HTTP_PORT .env)"
      HTTPS_PORT="$(get_env_value HTTPS_PORT .env)"
      HTTP_PORT="${HTTP_PORT:-80}"
      HTTPS_PORT="${HTTPS_PORT:-443}"
      ENABLE_SSL="${ENABLE_SSL:-n}"
      ;;
    2) USE_EXISTING_ENV="n" ;;
    *) info "نصب لغو شد."; exit 0 ;;
  esac
fi

if [ "$USE_EXISTING_ENV" = "n" ]; then
  if [ "$CLI_MODE" = "y" ] && [ -f .env ]; then
    SESSION_SECRET="$(get_env_value SESSION_SECRET .env)"
  fi

  if [ "$CLI_MODE" = "n" ]; then
    printf "${C_BLUE}[Step 1/5] دامنه و گواهی امنیتی SSL${C_RESET}\n"
    while true; do
      ask "Domain or Server IP (نام دامنه یا IP سرور، مثال: noc.example.ir)" "" raw_domain
      DOMAIN="$(normalize_domain "$raw_domain")"
      if is_valid_host "$DOMAIN"; then
        break
      fi
      warn "نام دامنه یا IP نامعتبر است. مثال: noc.example.ir یا 185.10.20.30"
    done

    if is_ipv4 "$DOMAIN"; then
      info "IP وارد شده است؛ SSL خودکار Let's Encrypt نیاز به نام دامنه دارد، بنابراین حالت HTTP فعال می‌شود."
      ENABLE_SSL="n"
    else
      if ask_yes_no "Enable free HTTPS SSL via Let's Encrypt? (فعال‌سازی SSL رایگان؟)" "y"; then
        ENABLE_SSL="y"
        while true; do
          ask "Email for SSL notifications (ایمیل جهت دریافت گواهی SSL)" "" SSL_EMAIL
          if is_valid_email "$SSL_EMAIL"; then
            break
          fi
          warn "ایمیل نامعتبر است. مثال: admin@example.ir"
        done
      else
        ENABLE_SSL="n"
      fi
    fi

    if [ "$ENABLE_SSL" = "n" ]; then
      while true; do
        ask "HTTP Port (پورت دسترسی وب)" "80" HTTP_PORT
        if is_valid_port "$HTTP_PORT"; then
          break
        fi
        warn "پورت باید عددی بین 1 تا 65535 باشد."
      done
    fi

    printf "\n${C_BLUE}[Step 2/5] تنظیمات امنیتی سرور${C_RESET}\n"
    info "کلید نشست (SESSION_SECRET) به‌صورت خودکار و تصادفی ساخته می‌شود."
    read_secret "Optional emergency ADMIN_PASSCODE (رمز مدیر اضطراری - برای رد شدن Enter بزنید): " ADMIN_PASSCODE

    printf "\n${C_BLUE}[Step 3/5] تنظیم درگاه‌های اعلان (همه اختیاری - بعداً از داخل پنل هم قابل تنظیم هستند)${C_RESET}\n"
    if ask_yes_no "Configure Melipayamak SMS? (تنظیم پیامک ملی‌پیامک؟)" "n"; then
      ask "Melipayamak Username (نام کاربری)" "" MELIPAYAMAK_USERNAME
      read_secret "Melipayamak Password/API Key (رمز عبور یا کلید): " MELIPAYAMAK_PASSWORD
      ask "Sender Number (شماره خط فرستنده)" "" MELIPAYAMAK_FROM
      ask "Pattern BodyId - New Ticket (کد پترن تیکت جدید، اختیاری)" "" MELIPAYAMAK_BODY_ID_TICKET
      ask "Pattern BodyId - Reply (کد پترن پاسخ تیکت، اختیاری)" "" MELIPAYAMAK_BODY_ID_REPLY
      ask "Pattern BodyId - Alert (کد پترن هشدار، اختیاری)" "" MELIPAYAMAK_BODY_ID_ALERT
    fi

    if ask_yes_no "Configure Bale Bot? (تنظیم ربات بله؟)" "n"; then
      read_secret "Bale Bot Token (توکن ربات بله): " BALE_BOT_TOKEN
      ask "Bale Admin Chat ID (آیدی چت مدیر بله، اختیاری)" "" BALE_ADMIN_CHAT_ID
    fi

    if ask_yes_no "Configure Telegram Bot? (تنظیم ربات تلگرام؟)" "n"; then
      read_secret "Telegram Bot Token (توکن ربات تلگرام): " TELEGRAM_BOT_TOKEN
      ask "Telegram Admin Chat ID (آیدی چت مدیر تلگرام، اختیاری)" "" TELEGRAM_ADMIN_CHAT_ID
    fi

    if ask_yes_no "Configure SMTP Email? (تنظیم ایمیل SMTP؟)" "n"; then
      ask "SMTP Host (مثلاً smtp.gmail.com)" "" SMTP_HOST
      while true; do
        ask "SMTP Port" "587" SMTP_PORT
        if is_valid_port "$SMTP_PORT"; then break; fi
        warn "پورت نامعتبر است."
      done
      if ask_yes_no "Use SSL/TLS on port 465? (استفاده از SMTP_SECURE؟)" "n"; then
        SMTP_SECURE="true"
      else
        SMTP_SECURE="false"
      fi
      ask "SMTP User (نام کاربری/ایمیل)" "" SMTP_USER
      read_secret "SMTP Password (رمز عبور SMTP): " SMTP_PASS
      ask "SMTP From Address (آدرس فرستنده)" "$SMTP_USER" SMTP_FROM
    fi

    printf "\n${C_BLUE}[Step 4/5] بکاپ خودکار روزانه${C_RESET}\n"
    if ask_yes_no "Enable daily online backup Cron at 03:00? (فعال‌سازی بکاپ خودکار ساعت 3 بامداد؟)" "y"; then
      SETUP_CRON="y"
    else
      SETUP_CRON="n"
    fi
  else
    if ! is_valid_host "$DOMAIN"; then
      err "نام دامنه یا IP نامعتبر است: $DOMAIN"
      exit 1
    fi
    if [ "$ENABLE_SSL" = "y" ] && ! is_valid_email "$SSL_EMAIL"; then
      err "ایمیل SSL نامعتبر است: $SSL_EMAIL"
      exit 1
    fi
  fi

  [ -z "$SESSION_SECRET" ] && SESSION_SECRET="$(ensure_openssl)"

  if [ "$ENABLE_SSL" = "y" ]; then
    APP_URL="https://${DOMAIN}"
  elif [ "$HTTP_PORT" = "80" ]; then
    APP_URL="http://${DOMAIN}"
  else
    APP_URL="http://${DOMAIN}:${HTTP_PORT}"
  fi

  if [ "$CLI_MODE" = "n" ]; then
    printf "\n${C_CYAN}---------------- خلاصه تنظیمات نصب ----------------${C_RESET}\n"
    printf "  دامنه / IP        : %s\n" "$DOMAIN"
    printf "  آدرس سامانه       : %s\n" "$APP_URL"
    printf "  SSL (Let's Encrypt): %s\n" "$ENABLE_SSL"
    [ "$ENABLE_SSL" = "y" ] && printf "  ایمیل SSL         : %s\n" "$SSL_EMAIL"
    [ "$ENABLE_SSL" = "n" ] && printf "  پورت HTTP         : %s\n" "$HTTP_PORT"
    printf "  ADMIN_PASSCODE    : %s\n" "$(mask_secret "$ADMIN_PASSCODE")"
    printf "  ملی‌پیامک         : %s\n" "${MELIPAYAMAK_USERNAME:-(تنظیم نشده)}"
    printf "  بات بله           : %s\n" "$(mask_secret "$BALE_BOT_TOKEN")"
    printf "  بات تلگرام        : %s\n" "$(mask_secret "$TELEGRAM_BOT_TOKEN")"
    printf "  ایمیل SMTP        : %s\n" "${SMTP_HOST:-(تنظیم نشده)}"
    printf "  بکاپ خودکار Cron  : %s\n" "$SETUP_CRON"
    printf "${C_CYAN}----------------------------------------------------${C_RESET}\n"
    if ! ask_yes_no "Start installation now? (شروع نصب و اجرای داکر؟)" "y"; then
      info "نصب توسط کاربر لغو شد."
      exit 0
    fi
  fi

  write_env_file "$APP_URL"
fi

printf "\n${C_BLUE}[Step 5/5] نصب و راه‌اندازی Docker Compose + Nginx + SSL${C_RESET}\n"
ensure_docker
chmod +x "$SCRIPT_DIR/deploy.sh" "$SCRIPT_DIR/backup.sh" 2>/dev/null || true

# Phase 1: Always start Nginx with HTTP config first so port 80 serves ACME challenges cleanly
write_nginx_http "${DOMAIN:-_}"
info "در حال ساخت و اجرای سرویس‌های noc-app و nginx..."
docker compose up -d --build noc-app nginx
wait_for_app_health || true

# Phase 2: Issue Let's Encrypt certificate if requested
FINAL_URL="http://${DOMAIN:-localhost}"
[ "$HTTP_PORT" != "80" ] && FINAL_URL="http://${DOMAIN:-localhost}:${HTTP_PORT}"

if [ "$ENABLE_SSL" = "y" ] && [ -n "$DOMAIN" ] && [ -n "$SSL_EMAIL" ]; then
  if issue_ssl_cert "$DOMAIN" "$SSL_EMAIL"; then
    FINAL_URL="https://${DOMAIN}"
  else
    # Keep APP_URL aligned with working HTTP URL until retry succeeds
    set_env_key APP_URL "$FINAL_URL" .env 2>/dev/null || true
  fi
fi

if [ "$SETUP_CRON" = "y" ] && [ "$USE_EXISTING_ENV" = "n" ]; then
  setup_backup_cron
fi

printf "\n${C_GREEN}============================================================${C_RESET}\n"
printf "${C_GREEN}  نصب سامانه خدمات پشتیبانی دهکده مجازی وب با موفقیت انجام شد!${C_RESET}\n"
printf "${C_GREEN}============================================================${C_RESET}\n"
printf "  آدرس سامانه : %s\n" "$FINAL_URL"
printf "  مسیر نصب    : %s\n" "$SCRIPT_DIR"
printf "\n  ${C_YELLOW}گام بعدی:${C_RESET} آدرس بالا را در مرورگر باز کنید و فرم راه‌اندازی اولیه مدیر\n"
printf "  (First-Run Admin Setup) را تکمیل کنید تا صفحه ساخت مدیر قفل شود.\n\n"
printf "  دستورات کاربردی:\n"
printf "    مشاهده وضعیت   : docker compose ps\n"
printf "    مشاهده لاگ‌ها   : docker compose logs -f noc-app\n"
printf "    به‌روزرسانی     : sudo bash deploy.sh --update\n"
printf "    بکاپ دستی       : sudo bash backup.sh\n"
if [ "$ENABLE_SSL" = "y" ] && [[ "$FINAL_URL" == http://* ]]; then
  printf "    تلاش مجدد SSL   : sudo bash deploy.sh --retry-ssl\n"
fi
printf "\n"
docker compose ps || true
