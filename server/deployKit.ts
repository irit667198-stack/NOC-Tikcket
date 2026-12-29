import * as archiverModule from 'archiver';
import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import { createOnlineBackupFile, UPLOADS_DIR } from './db.ts';

interface ZipArchiveLike {
  pipe(dest: NodeJS.WritableStream): void;
  append(source: string | Buffer, data: { name: string; mode?: number }): void;
  file(filepath: string, data: { name: string }): void;
  directory(dirpath: string, destpath: string | false): void;
  on(event: string, listener: (...args: unknown[]) => void): void;
  finalize(): Promise<void>;
}

const { ZipArchive } = archiverModule as unknown as {
  ZipArchive: new (options?: { zlib?: { level?: number } }) => ZipArchiveLike;
};

export const DOCKERFILE_CONTENT = `FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/data
RUN apk add --no-cache sqlite tzdata curl
ENV TZ=Asia/Tehran
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/src/shared ./src/shared
COPY --from=builder /app/tsconfig.json ./tsconfig.json
RUN mkdir -p /data/uploads /data/backups
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \\
  CMD curl -fsS http://localhost:3000/api/health || exit 1
CMD ["node", "server.ts"]
`;

export const DOCKER_COMPOSE_CONTENT = `services:
  noc-app:
    build: .
    container_name: dehkadeh-noc-app
    restart: unless-stopped
    env_file:
      - .env
    environment:
      - NODE_ENV=production
      - PORT=3000
      - DATA_DIR=/data
    volumes:
      - noc_data:/data
    expose:
      - "3000"
    networks:
      - noc_net

  nginx:
    image: nginx:1.27-alpine
    container_name: dehkadeh-noc-nginx
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx/default.conf:/etc/nginx/conf.d/default.conf:ro
      - certbot_conf:/etc/letsencrypt:ro
      - certbot_www:/var/www/certbot:ro
    depends_on:
      - noc-app
    networks:
      - noc_net

  certbot:
    image: certbot/certbot:latest
    container_name: dehkadeh-noc-certbot
    volumes:
      - certbot_conf:/etc/letsencrypt
      - certbot_www:/var/www/certbot
    entrypoint: "/bin/sh -c 'trap exit TERM; while :; do certbot renew; sleep 12h & wait \$\${!}; done;'"
    networks:
      - noc_net

volumes:
  noc_data:
  certbot_conf:
  certbot_www:

networks:
  noc_net:
    driver: bridge
`;

export const NGINX_CONF_CONTENT = `server {
    listen 80;
    server_name YOUR_DOMAIN.IR;

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl http2;
    server_name YOUR_DOMAIN.IR;

    ssl_certificate /etc/letsencrypt/live/YOUR_DOMAIN.IR/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/YOUR_DOMAIN.IR/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;

    client_max_body_size 50M;

    # Security Headers
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    # SSE Real-Time Stream (no buffering)
    location /api/events {
        proxy_pass http://noc-app:3000;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding off;
        proxy_read_timeout 24h;
    }

    location / {
        proxy_pass http://noc-app:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
        proxy_read_timeout 120s;
    }
}
`;

export const DEPLOY_SH_CONTENT = `#!/usr/bin/env bash
set -euo pipefail

echo "=== نصب سریع سامانه پشتیبانی دهکده مجازی وب روی اوبونتو ==="

DOMAIN="\${1:-}"
EMAIL="\${2:-}"

if [ -z "\$DOMAIN" ] || [ -z "\$EMAIL" ]; then
  echo "نحوه اجرا: sudo bash deploy.sh noc.yourdomain.ir admin@yourdomain.ir"
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "در حال نصب Docker..."
  curl -fsSL https://get.docker.com | sh
fi

if [ ! -f .env ]; then
  cp .env.example .env
  RAND_SECRET=\$(openssl rand -hex 32)
  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=\$RAND_SECRET|" .env
  sed -i "s|^APP_URL=.*|APP_URL=https://\$DOMAIN|" .env
  echo "فایل .env ایجاد شد. لطفاً در صورت نیاز کلیدهای ملی‌پیامک/بله/تلگرام را تکمیل کنید."
fi

sed -i "s/YOUR_DOMAIN.IR/\$DOMAIN/g" nginx/default.conf

echo "ساخت و اجرای سرویس اپلیکیشن..."
docker compose up -d --build noc-app

echo "دریافت گواهی SSL از Let's Encrypt..."
docker compose run --rm certbot certonly --webroot --webroot-path=/var/www/certbot \\
  -d "\$DOMAIN" --email "\$EMAIL" --agree-tos --no-eff-email || true

docker compose up -d nginx certbot
echo "نصب با موفقیت انجام شد! آدرس: https://\$DOMAIN"
`;

export const BACKUP_SH_CONTENT = `#!/usr/bin/env bash
set -euo pipefail

BACKUP_ROOT="\${BACKUP_ROOT:-/opt/dehkadeh-noc-backups}"
RETENTION_DAYS="\${RETENTION_DAYS:-14}"
STAMP="\$(date +%Y%m%d-%H%M%S)"
mkdir -p "\$BACKUP_ROOT"

echo "شروع بکاپ آنلاین SQLite (WAL safe)..."
docker exec dehkadeh-noc-app sqlite3 /data/noc.sqlite ".backup '/data/backups/noc-\$STAMP.sqlite'"
docker cp "dehkadeh-noc-app:/data/backups/noc-\$STAMP.sqlite" "\$BACKUP_ROOT/noc-\$STAMP.sqlite"
docker exec dehkadeh-noc-app rm -f "/data/backups/noc-\$STAMP.sqlite"

echo "آرشیو پوشه فایل‌های پیوست..."
docker cp dehkadeh-noc-app:/data/uploads "\$BACKUP_ROOT/uploads-\$STAMP"
tar -czf "\$BACKUP_ROOT/noc-full-\$STAMP.tar.gz" -C "\$BACKUP_ROOT" "noc-\$STAMP.sqlite" "uploads-\$STAMP"
rm -rf "\$BACKUP_ROOT/noc-\$STAMP.sqlite" "\$BACKUP_ROOT/uploads-\$STAMP"

find "\$BACKUP_ROOT" -name "noc-full-*.tar.gz" -mtime +\$RETENTION_DAYS -delete
echo "بکاپ با موفقیت ذخیره شد: \$BACKUP_ROOT/noc-full-\$STAMP.tar.gz"
`;

export const ENV_EXAMPLE_DEPLOY = `APP_URL=https://YOUR_DOMAIN.IR
DATA_DIR=/data
SESSION_SECRET=
ADMIN_PASSCODE=

# Melipayamak SMS (Server-side only)
MELIPAYAMAK_USERNAME=
MELIPAYAMAK_PASSWORD=
MELIPAYAMAK_FROM=
MELIPAYAMAK_BODY_ID_TICKET=
MELIPAYAMAK_BODY_ID_REPLY=
MELIPAYAMAK_BODY_ID_ALERT=

# Bale & Telegram Bots
BALE_BOT_TOKEN=
BALE_ADMIN_CHAT_ID=
TELEGRAM_BOT_TOKEN=
TELEGRAM_ADMIN_CHAT_ID=

# SMTP Email
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
`;

function loadDeployFile(relPath: string, fallback: string): string {
  try {
    const fullPath = path.resolve(relPath);
    if (fs.existsSync(fullPath)) {
      return fs.readFileSync(fullPath, 'utf8');
    }
  } catch {
    // Fall back to embedded copy
  }
  return fallback;
}

export const README_FA = `# راهنمای نصب آسان سامانه دهکده مجازی وب (Ubuntu + Docker + SSL)

1. دستور نصب تعاملی را اجرا کنید (تمام اطلاعات مثل نام دامنه، ایمیل SSL، کلیدهای اختیاری پیامک/بله/تلگرام/ایمیل و بکاپ خودکار در حین نصب از شما پرسیده می‌شود):
   \`\`\`bash
   chmod +x deploy.sh backup.sh
   sudo bash deploy.sh
   \`\`\`
2. دستورات کاربردی:
   - به‌روزرسانی از گیتهاب: \`sudo bash deploy.sh --update\`
   - تلاش مجدد دریافت SSL: \`sudo bash deploy.sh --retry-ssl\`
   - بکاپ دستی: \`sudo bash backup.sh\`
3. پس از اولین اجرا، آدرس سامانه را در مرورگر باز کرده و فرم راه‌اندازی اولیه مدیر (First-Run Setup) را تکمیل کنید.
`;

export function streamDeployKitZip(res: Response): void {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="dehkadeh-noc-ubuntu-deploy.zip"');

  const archive = new ZipArchive({ zlib: { level: 9 } });
  archive.pipe(res);

  archive.append(loadDeployFile('Dockerfile', DOCKERFILE_CONTENT), { name: 'Dockerfile' });
  archive.append(loadDeployFile('.dockerignore', 'node_modules\ndist\ndata\n.git\n.env*\n!.env.example\n'), { name: '.dockerignore' });
  archive.append(loadDeployFile('docker-compose.yml', DOCKER_COMPOSE_CONTENT), { name: 'docker-compose.yml' });
  archive.append(loadDeployFile('nginx/default.conf', NGINX_CONF_CONTENT), { name: 'nginx/default.conf' });
  archive.append(ENV_EXAMPLE_DEPLOY, { name: '.env.example' });
  archive.append(loadDeployFile('deploy.sh', DEPLOY_SH_CONTENT), { name: 'deploy.sh', mode: 0o755 });
  archive.append(loadDeployFile('backup.sh', BACKUP_SH_CONTENT), { name: 'backup.sh', mode: 0o755 });
  archive.append(README_FA, { name: 'README-FA.md' });

  archive.finalize().catch((err: unknown) => {
    console.error('ZIP finalize error:', err);
  });
}

export function streamManualBackupZip(res: Response): void {
  const snapshotPath = createOnlineBackupFile();
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="noc-backup-${stamp}.zip"`);

  const archive = new ZipArchive({ zlib: { level: 6 } });
  archive.on('end', () => {
    try {
      fs.unlinkSync(snapshotPath);
    } catch {
      // ignore cleanup errors
    }
  });
  archive.pipe(res);

  archive.file(snapshotPath, { name: 'noc.sqlite' });
  if (fs.existsSync(UPLOADS_DIR)) {
    archive.directory(UPLOADS_DIR, 'uploads');
  }
  archive.finalize().catch((err: unknown) => {
    console.error('Backup ZIP error:', err);
  });
}

export const WP_EXPORTER_PHP_CONTENT = `<?php
/**
 * Dehkadeh Web NOC - Standalone WordPress Migration Exporter
 * اسکریپت تک‌فایلی امن ویژه مدیر وردپرس جهت استخراج داده‌های تیکتینگ شبکه
 * نحوه استفاده: این فایل را در روت وردپرس آپلود کنید، با اکانت Administrator وارد شوید،
 * فایل JSON خروجی را دانلود کرده و سپس بلافاصله این فایل را از سرور حذف کنید.
 */
define('WP_USE_THEMES', false);
require_once __DIR__ . '/wp-load.php';

if (!is_user_logged_in() || !current_user_can('manage_options')) {
    wp_die('دسترسی غیرمجاز: فقط مدیر کل وردپرس مجاز به اجرای این اسکریپت است.', 'Unauthorized', array('response' => 403));
}

if (!isset($_GET['download'])) {
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8"><title>خروجی مهاجرت وردپرس به NOC دهکده وب</title>';
    echo '<style>body{font-family:Tahoma,sans-serif;background:#f4f7fa;padding:40px;color:#0f172a}.card{max-width:600px;margin:auto;background:#fff;padding:28px;border-radius:12px;border:1px solid #e2e8f0}a.btn{display:inline-block;background:#0f4c81;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold}</style></head>';
    echo '<body><div class="card"><h2>استخراج کامل داده‌های تیکتینگ شبکه</h2><p>این ابزار اطلاعات سازمان‌ها، کاربران (با متاهای شرکت، موبایل، سطح SLA، تخصص و آیدی بله)، تیکت‌های <code>network_ticket</code> / <code>netsupport_ticket</code>، پاسخ‌ها، مستندات و وظایف را به فرمت JSON صادر می‌کند.</p>';
    echo '<p><a class="btn" href="?download=1">دانلود فایل JSON مهاجرت</a></p>';
    echo '<p style="color:#b91c1c;font-size:12px">هشدار امنیتی: پس از دانلود، حتماً این فایل PHP را از هاست خود حذف کنید.</p></div></body></html>';
    exit;
}

$export = array(
    'exported_at' => gmdate('c'),
    'source' => home_url(),
    'organizations' => array(),
    'users' => array(),
    'tickets' => array(),
    'replies' => array(),
    'kb_docs' => array(),
    'tasks' => array(),
    'settings' => array(
        'siteName' => get_option('noc_site_name', get_bloginfo('name')),
        'subtitle' => get_option('noc_site_subtitle', ''),
        'emergencyPhone' => get_option('noc_emergency_phone', ''),
        'overdueFirstAlertMinutes' => (int) get_option('noc_overdue_minutes', 60),
        'overdueRepeatHours' => (int) get_option('noc_overdue_repeat_hours', 12),
        'autoCloseAnsweredHours' => (int) get_option('noc_autoclose_hours', 72),
    ),
);

// 1. Organizations (taxonomy or CPT)
$org_terms = get_terms(array('taxonomy' => 'noc_organization', 'hide_empty' => false));
if (!is_wp_error($org_terms)) {
    foreach ($org_terms as $term) {
        $export['organizations'][] = array(
            'wp_id' => 'term_' . $term->term_id,
            'name' => $term->name,
            'code' => strtoupper(substr($term->slug, 0, 8)),
            'sla_tier' => get_term_meta($term->term_id, 'sla_tier', true) ?: 'silver',
            'phone' => get_term_meta($term->term_id, 'phone', true) ?: '',
        );
    }
}

// 2. Users with NOC meta
$wp_users = get_users(array('number' => 5000));
foreach ($wp_users as $u) {
    $roles = (array) $u->roles;
    $mapped_role = (in_array('noc_technician', $roles) || in_array('editor', $roles)) ? 'technician' : 'customer';
    $company = get_user_meta($u->ID, 'company_name', true) ?: get_user_meta($u->ID, 'organization', true);
    $export['users'][] = array(
        'wp_id' => 'wp_u_' . $u->ID,
        'full_name' => $u->display_name,
        'email' => $u->user_email,
        'mobile' => get_user_meta($u->ID, 'mobile', true) ?: get_user_meta($u->ID, 'billing_phone', true),
        'role' => $mapped_role,
        'organization_name' => $company,
        'specialty' => get_user_meta($u->ID, 'specialty', true) ?: '',
        'bale_chat_id' => get_user_meta($u->ID, 'bale_chat_id', true) ?: '',
        'telegram_chat_id' => get_user_meta($u->ID, 'telegram_chat_id', true) ?: '',
        'created_at' => gmdate('c', strtotime($u->user_registered)),
    );
}

// 3. Tickets (network_ticket / netsupport_ticket)
$ticket_posts = get_posts(array(
    'post_type' => array('network_ticket', 'netsupport_ticket'),
    'post_status' => 'any',
    'numberposts' => -1,
));
foreach ($ticket_posts as $p) {
    $tid = 'wp_t_' . $p->ID;
    $export['tickets'][] = array(
        'wp_id' => $tid,
        'code' => get_post_meta($p->ID, '_ticket_code', true) ?: 'WP-' . $p->ID,
        'title' => $p->post_title,
        'description' => wp_strip_all_tags($p->post_content),
        'category' => get_post_meta($p->ID, '_ticket_category', true) ?: 'cisco_routing_switching',
        'priority' => get_post_meta($p->ID, '_ticket_priority', true) ?: 'P3',
        'status' => get_post_meta($p->ID, '_ticket_status', true) ?: 'new',
        'organization_name' => get_post_meta($p->ID, '_organization_name', true) ?: '',
        'customer_wp_id' => 'wp_u_' . $p->post_author,
        'customer_name' => get_the_author_meta('display_name', $p->post_author),
        'customer_mobile' => get_post_meta($p->ID, '_customer_mobile', true) ?: '',
        'device_name' => get_post_meta($p->ID, '_device_name', true) ?: '',
        'device_ip' => get_post_meta($p->ID, '_device_ip', true) ?: '',
        'root_cause_summary' => get_post_meta($p->ID, '_root_cause', true) ?: '',
        'cli_solution' => get_post_meta($p->ID, '_cli_solution', true) ?: '',
        'created_at' => gmdate('c', strtotime($p->post_date_gmt ?: $p->post_date)),
    );

    $comments = get_comments(array('post_id' => $p->ID, 'status' => 'all', 'order' => 'ASC'));
    foreach ($comments as $c) {
        $export['replies'][] = array(
            'wp_id' => 'wp_c_' . $c->comment_ID,
            'ticket_wp_id' => $tid,
            'sender_name' => $c->comment_author,
            'sender_role' => get_comment_meta($c->comment_ID, '_is_staff', true) ? 'technician' : 'customer',
            'body' => wp_strip_all_tags($c->comment_content),
            'is_internal' => (bool) get_comment_meta($c->comment_ID, '_is_internal', true),
            'created_at' => gmdate('c', strtotime($c->comment_date_gmt ?: $c->comment_date)),
        );
    }
}

// 4. KB Docs & Tasks if CPT exists
$kb_posts = get_posts(array('post_type' => array('noc_kb', 'network_kb'), 'numberposts' => -1));
foreach ($kb_posts as $k) {
    $export['kb_docs'][] = array(
        'wp_id' => 'wp_kb_' . $k->ID,
        'title' => $k->post_title,
        'organization_name' => get_post_meta($k->ID, '_organization_name', true) ?: 'عمومی',
        'problem_summary' => wp_strip_all_tags($k->post_excerpt ?: $k->post_content),
        'resolution_steps' => wp_strip_all_tags($k->post_content),
        'cli_commands' => get_post_meta($k->ID, '_cli_commands', true) ?: '',
        'created_at' => gmdate('c', strtotime($k->post_date_gmt ?: $k->post_date)),
    );
}

$task_posts = get_posts(array('post_type' => 'noc_task', 'numberposts' => -1));
foreach ($task_posts as $tk) {
    $export['tasks'][] = array(
        'wp_id' => 'wp_tsk_' . $tk->ID,
        'title' => $tk->post_title,
        'description' => wp_strip_all_tags($tk->post_content),
        'priority' => get_post_meta($tk->ID, '_priority', true) ?: 'P3',
        'status' => get_post_meta($tk->ID, '_status', true) ?: 'pending',
        'created_at' => gmdate('c', strtotime($tk->post_date_gmt ?: $tk->post_date)),
    );
}

$filename = 'dehkadeh-noc-wp-export-' . gmdate('Y-m-d') . '.json';
header('Content-Type: application/json; charset=utf-8');
header('Content-Disposition: attachment; filename="' . $filename . '"');
echo wp_json_encode($export, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
exit;
`;
