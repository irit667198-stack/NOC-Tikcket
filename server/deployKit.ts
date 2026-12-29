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
docker compose run --rm --entrypoint certbot certbot certonly --webroot --webroot-path=/var/www/certbot \\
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
 * Dehkadeh Web NOC - Standalone WordPress Migration Exporter (Auto-Discovery v2)
 * اسکریپت تک‌فایلی امن ویژه مدیر وردپرس جهت استخراج کامل داده‌های تیکتینگ شبکه
 * نحوه استفاده: این فایل را در روت وردپرس آپلود کنید، با اکانت Administrator وارد شوید،
 * پیش‌نمایش جداول/پست‌تایپ‌های کشف‌شده را بررسی کرده، فایل JSON را دانلود کنید و سپس بلافاصله این فایل را حذف کنید.
 */
define('WP_USE_THEMES', false);
require_once __DIR__ . '/wp-load.php';

if (!is_user_logged_in() || !current_user_can('manage_options')) {
    wp_die('دسترسی غیرمجاز: فقط مدیر کل وردپرس مجاز به اجرای این اسکریپت است.', 'Unauthorized', array('response' => 403));
}

global $wpdb;

function noc_pick_first_meta($id, $type, $keys) {
    foreach ($keys as $k) {
        if ($type === 'user') {
            $v = get_user_meta($id, $k, true);
        } elseif ($type === 'term') {
            $v = get_term_meta($id, $k, true);
        } elseif ($type === 'comment') {
            $v = get_comment_meta($id, $k, true);
        } else {
            $v = get_post_meta($id, $k, true);
        }
        if (is_string($v) && trim($v) !== '') {
            return trim($v);
        }
        if (is_numeric($v)) {
            return (string) $v;
        }
    }
    return '';
}

function noc_normalize_priority($raw) {
    $v = strtolower(trim((string) $raw));
    if (in_array($v, array('p1', 'critical', 'urgent', 'emergency', 'blocker', 'بحرانی', 'فوری'), true)) {
        return 'P1';
    }
    if (in_array($v, array('p2', 'high', 'major', 'important', 'بالا'), true)) {
        return 'P2';
    }
    if (in_array($v, array('p4', 'low', 'minor', 'info', 'کم', 'پایین'), true)) {
        return 'P4';
    }
    return 'P3';
}

function noc_is_junk_org($name) {
    $n = trim((string) $name);
    if ($n === '' || mb_strlen($n, 'UTF-8') < 2) {
        return true;
    }
    $lower = strtolower($n);
    if (in_array($lower, array('other', 'none', 'null', 'n/a', '-', '--', 'unknown', 'test'), true)) {
        return true;
    }
    if (strpos($n, 'انتخاب نام سازمان') !== false || strpos($n, 'انتخاب سازمان') !== false) {
        return true;
    }
    return false;
}

function noc_extract_org_from_name($display_name) {
    $s = trim((string) $display_name);
    if (preg_match('/\\(([^()]+)\\)\\s*$/u', $s, $m)) {
        $org = trim($m[1]);
        if (!noc_is_junk_org($org)) {
            return $org;
        }
    }
    return '';
}

function noc_is_staff_user($user_id) {
    if (!$user_id) return false;
    $u = get_userdata($user_id);
    if (!$u) return false;
    if (user_can($u, 'manage_options')) return 'admin';
    $roles = (array) $u->roles;
    foreach ($roles as $r) {
        if (preg_match('/admin|editor|manager|tech|staff|agent|support|noc|engineer/i', $r)) {
            return stripos($r, 'admin') !== false ? 'admin' : 'technician';
        }
    }
    return false;
}

function noc_discover_schema() {
    global $wpdb;
    $post_types = get_post_types(array(), 'names');
    $exclude_pt = array('post', 'page', 'attachment', 'revision', 'nav_menu_item', 'custom_css', 'customize_changeset', 'oembed_cache', 'user_request', 'wp_block', 'wp_template', 'wp_template_part', 'wp_global_styles', 'wp_navigation', 'wp_font_family', 'wp_font_face');
    $custom_cpts = array();
    foreach ($post_types as $pt) {
        if (in_array($pt, $exclude_pt, true)) continue;
        $counts = wp_count_posts($pt);
        $total = 0;
        if (is_object($counts)) {
            foreach (get_object_vars($counts) as $cnt) {
                $total += (int) $cnt;
            }
        }
        $custom_cpts[$pt] = $total;
    }

    $taxes = get_taxonomies(array(), 'names');
    $exclude_tx = array('category', 'post_tag', 'nav_menu', 'link_category', 'post_format', 'wp_theme', 'wp_template_part_area', 'wp_pattern_category');
    $custom_taxes = array();
    foreach ($taxes as $tx) {
        if (in_array($tx, $exclude_tx, true)) continue;
        $cnt = wp_count_terms(array('taxonomy' => $tx, 'hide_empty' => false));
        $custom_taxes[$tx] = is_wp_error($cnt) ? 0 : (int) $cnt;
    }

    $all_tables = $wpdb->get_col('SHOW TABLES');
    $std_suffixes = array('commentmeta', 'comments', 'links', 'options', 'postmeta', 'posts', 'term_relationships', 'term_taxonomy', 'termmeta', 'terms', 'usermeta', 'users');
    $custom_tables = array();
    if (is_array($all_tables)) {
        foreach ($all_tables as $tbl) {
            if (!preg_match('/^[A-Za-z0-9_]+$/', $tbl)) continue;
            $is_std = false;
            if (strpos($tbl, $wpdb->prefix) === 0) {
                $suffix = substr($tbl, strlen($wpdb->prefix));
                if (in_array($suffix, $std_suffixes, true)) {
                    $is_std = true;
                }
            }
            if (!$is_std) {
                $row_cnt = (int) $wpdb->get_var("SELECT COUNT(*) FROM \`$tbl\`");
                $custom_tables[$tbl] = $row_cnt;
            }
        }
    }

    $sample_meta_keys = $wpdb->get_col("SELECT DISTINCT meta_key FROM {$wpdb->usermeta} WHERE meta_key NOT LIKE 'wp_%' AND meta_key NOT LIKE 'closedpostboxes%' AND meta_key NOT LIKE 'metaboxhidden%' LIMIT 80");

    $org_taxes = array();
    $org_cpts = array();
    $kb_cpts = array();
    $task_cpts = array();
    $ticket_cpts = array();

    foreach (array_keys($custom_taxes) as $tx) {
        if (preg_match('/org|company|client|customer|corp|sazman|firm|dept|branch/i', $tx)) {
            $org_taxes[] = $tx;
        }
    }
    foreach (array_keys($custom_cpts) as $pt) {
        if (preg_match('/ticket|support/i', $pt)) {
            $ticket_cpts[] = $pt;
        } elseif (preg_match('/org|company|client|corp|sazman/i', $pt)) {
            $org_cpts[] = $pt;
        } elseif (preg_match('/kb|knowledge|doc|wiki|guide|faq|article|runbook|solution|danesh|manual|sop|note|archive|report|help/i', $pt)) {
            $kb_cpts[] = $pt;
        } elseif (preg_match('/task|todo|reminder|follow|schedule|checklist|vazif|yadav|agenda|event|plan/i', $pt)) {
            $task_cpts[] = $pt;
        }
    }

    // Ensure known legacy CPT names are always included if registered
    foreach (array('network_ticket', 'netsupport_ticket') as $lt) {
        if (post_type_exists($lt) && !in_array($lt, $ticket_cpts, true)) $ticket_cpts[] = $lt;
    }
    foreach (array('noc_kb', 'network_kb') as $lk) {
        if (post_type_exists($lk) && !in_array($lk, $kb_cpts, true)) $kb_cpts[] = $lk;
    }
    foreach (array('noc_task') as $ltk) {
        if (post_type_exists($ltk) && !in_array($ltk, $task_cpts, true)) $task_cpts[] = $ltk;
    }
    if (taxonomy_exists('noc_organization') && !in_array('noc_organization', $org_taxes, true)) {
        $org_taxes[] = 'noc_organization';
    }

    return array(
        'custom_cpts' => $custom_cpts,
        'custom_taxonomies' => $custom_taxes,
        'custom_tables' => $custom_tables,
        'sample_user_meta_keys' => is_array($sample_meta_keys) ? array_values($sample_meta_keys) : array(),
        'matched' => array(
            'org_taxonomies' => $org_taxes,
            'org_cpts' => $org_cpts,
            'kb_cpts' => $kb_cpts,
            'task_cpts' => $task_cpts,
            'ticket_cpts' => $ticket_cpts,
        ),
    );
}

$schema = noc_discover_schema();

if (!isset($_GET['download'])) {
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8"><title>خروجی مهاجرت وردپرس به NOC دهکده وب (نسخه ۲)</title>';
    echo '<style>body{font-family:Tahoma,sans-serif;background:#f4f7fa;padding:32px;color:#0f172a}.card{max-width:860px;margin:auto;background:#fff;padding:28px;border-radius:12px;border:1px solid #e2e8f0}a.btn{display:inline-block;background:#0f4c81;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;margin:10px 0}table{width:100%;border-collapse:collapse;font-size:12px;margin:12px 0}th,td{border:1px solid #e2e8f0;padding:6px 10px;text-align:right}th{background:#f8fafc}code{direction:ltr;display:inline-block;background:#f1f5f9;padding:1px 5px;border-radius:4px}</style></head>';
    echo '<body><div class="card"><h2>استخراج هوشمند و خودکار داده‌های تیکتینگ شبکه (نسخه ۲)</h2>';
    echo '<p>این اسکریپت به‌صورت خودکار تمام Custom Post Typeها، Taxonomyها، جداول سفارشی دیتابیس و متاهای کاربران را شناسایی کرده و سازمان‌ها، کاربران، تیکت‌ها، پاسخ‌ها، دانشنامه و وظایف را صادر می‌کند.</p>';
    echo '<p><a class="btn" href="?download=1">دانلود فایل JSON کامل مهاجرت</a></p>';
    echo '<p style="color:#b91c1c;font-size:12px"><strong>هشدار امنیتی:</strong> پس از دانلود فایل JSON، حتماً این فایل PHP را بلافاصله از روی هاست خود حذف کنید.</p>';

    echo '<h3>پست‌تایپ‌های سفارشی شناسایی‌شده (CPTs)</h3><table><tr><th>نام</th><th>تعداد رکورد</th></tr>';
    foreach ($schema['custom_cpts'] as $k => $v) {
        echo '<tr><td><code>' . esc_html($k) . '</code></td><td>' . (int) $v . '</td></tr>';
    }
    if (empty($schema['custom_cpts'])) echo '<tr><td colspan="2">موردی یافت نشد</td></tr>';
    echo '</table>';

    echo '<h3>تاکسونومی‌های سفارشی (Taxonomies)</h3><table><tr><th>نام</th><th>تعداد</th></tr>';
    foreach ($schema['custom_taxonomies'] as $k => $v) {
        echo '<tr><td><code>' . esc_html($k) . '</code></td><td>' . (int) $v . '</td></tr>';
    }
    if (empty($schema['custom_taxonomies'])) echo '<tr><td colspan="2">موردی یافت نشد</td></tr>';
    echo '</table>';

    echo '<h3>جداول سفارشی دیتابیس (Custom Tables)</h3><table><tr><th>نام جدول</th><th>تعداد ردیف</th></tr>';
    foreach ($schema['custom_tables'] as $k => $v) {
        echo '<tr><td><code>' . esc_html($k) . '</code></td><td>' . (int) $v . '</td></tr>';
    }
    if (empty($schema['custom_tables'])) echo '<tr><td colspan="2">جدول سفارشی یافت نشد</td></tr>';
    echo '</table>';

    echo '<h3>کلیدهای متای کاربران (نمونه)</h3><p style="font-size:12px;line-height:2">';
    foreach ($schema['sample_user_meta_keys'] as $mk) {
        echo '<code>' . esc_html($mk) . '</code> ';
    }
    echo '</p></div></body></html>';
    exit;
}

$export = array(
    'exported_at' => gmdate('c'),
    'source' => home_url(),
    'exporter_version' => '2.1-autodiscover',
    'schema_info' => $schema,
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

$seen_orgs = array();
$add_org = function($wp_id, $name, $code = '', $sla_tier = 'silver', $phone = '', $contact = '') use (&$export, &$seen_orgs) {
    $clean = trim((string) $name);
    if (noc_is_junk_org($clean)) return;
    $key = mb_strtolower($clean, 'UTF-8');
    if (isset($seen_orgs[$key])) return;
    $seen_orgs[$key] = true;
    $export['organizations'][] = array(
        'wp_id' => $wp_id,
        'name' => $clean,
        'code' => $code ?: strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $clean), 0, 8)),
        'sla_tier' => in_array($sla_tier, array('platinum', 'gold', 'silver', 'bronze'), true) ? $sla_tier : 'silver',
        'phone' => $phone,
        'contact_person' => $contact,
    );
};

// Helper to map a row from a custom MySQL table flexibly
$pick_col = function($row, $candidates) {
    foreach ($candidates as $c) {
        if (isset($row[$c]) && trim((string) $row[$c]) !== '') {
            return trim((string) $row[$c]);
        }
    }
    return '';
};

// 1. Organizations (auto-discovered taxonomies + CPTs + custom tables)
foreach ($schema['matched']['org_taxonomies'] as $tx) {
    $org_terms = get_terms(array('taxonomy' => $tx, 'hide_empty' => false));
    if (!is_wp_error($org_terms)) {
        foreach ($org_terms as $term) {
            $add_org(
                'term_' . $tx . '_' . $term->term_id,
                $term->name,
                strtoupper(substr($term->slug, 0, 8)),
                noc_pick_first_meta($term->term_id, 'term', array('sla_tier', 'sla', '_sla_tier')) ?: 'silver',
                noc_pick_first_meta($term->term_id, 'term', array('phone', 'tel', 'mobile', '_phone')),
                noc_pick_first_meta($term->term_id, 'term', array('contact_person', 'contact', 'manager'))
            );
        }
    }
}
foreach ($schema['matched']['org_cpts'] as $pt) {
    $posts = get_posts(array('post_type' => $pt, 'post_status' => 'any', 'numberposts' => -1));
    foreach ($posts as $p) {
        $add_org(
            'wp_org_' . $p->ID,
            $p->post_title,
            noc_pick_first_meta($p->ID, 'post', array('code', '_code', '_org_code')),
            noc_pick_first_meta($p->ID, 'post', array('sla_tier', '_sla_tier', 'sla')) ?: 'silver',
            noc_pick_first_meta($p->ID, 'post', array('phone', '_phone', 'mobile', 'tel')),
            noc_pick_first_meta($p->ID, 'post', array('contact_person', '_contact_person', 'manager'))
        );
    }
}

// 2. Users with broad NOC meta key discovery
$wp_users = get_users(array('number' => 5000));
foreach ($wp_users as $u) {
    $staff_role = noc_is_staff_user($u->ID);
    $mapped_role = $staff_role === 'admin' ? 'admin' : ($staff_role === 'technician' ? 'technician' : 'customer');
    $company = noc_pick_first_meta($u->ID, 'user', array(
        'company_name', 'organization', 'organization_name', 'org_name', 'user_company',
        'noc_org', 'netsupport_org', 'billing_company', 'company', 'sazman', 'client_company',
    ));
    if (noc_is_junk_org($company)) {
        $company = noc_extract_org_from_name($u->display_name);
    }
    if (!noc_is_junk_org($company)) {
        $add_org('u_org_' . md5($company), $company);
    }
    $mobile = noc_pick_first_meta($u->ID, 'user', array(
        'mobile', 'phone', 'user_phone', 'billing_phone', 'cellphone', 'tel',
        'noc_mobile', 'netsupport_mobile', '_mobile', '_phone', 'digits_phone', 'phone_number',
    ));
    $export['users'][] = array(
        'wp_id' => 'wp_u_' . $u->ID,
        'full_name' => $u->display_name,
        'email' => $u->user_email,
        'mobile' => $mobile,
        'role' => $mapped_role,
        'organization_name' => $company,
        'specialty' => noc_pick_first_meta($u->ID, 'user', array('specialty', 'noc_specialty', 'department', 'skills')),
        'bale_chat_id' => noc_pick_first_meta($u->ID, 'user', array('bale_chat_id', '_bale_chat_id', 'bale_id')),
        'telegram_chat_id' => noc_pick_first_meta($u->ID, 'user', array('telegram_chat_id', '_telegram_chat_id', 'telegram_id')),
        'created_at' => gmdate('c', strtotime($u->user_registered)),
    );
}

// 3. Tickets (auto-discovered CPTs + legacy names)
$ticket_cpts = !empty($schema['matched']['ticket_cpts']) ? $schema['matched']['ticket_cpts'] : array('network_ticket', 'netsupport_ticket');
$ticket_posts = get_posts(array(
    'post_type' => $ticket_cpts,
    'post_status' => 'any',
    'numberposts' => -1,
));
foreach ($ticket_posts as $p) {
    $tid = 'wp_t_' . $p->ID;
    $author_name = get_the_author_meta('display_name', $p->post_author);
    $org_name = noc_pick_first_meta($p->ID, 'post', array('_organization_name', 'organization_name', '_company_name', 'company_name', '_org_name', 'org_name'));
    if (noc_is_junk_org($org_name)) {
        $org_name = noc_extract_org_from_name($author_name);
    }
    if (!noc_is_junk_org($org_name)) {
        $add_org('t_org_' . md5($org_name), $org_name);
    }
    $raw_priority = noc_pick_first_meta($p->ID, 'post', array('_ticket_priority', 'ticket_priority', '_priority', 'priority'));
    $export['tickets'][] = array(
        'wp_id' => $tid,
        'code' => noc_pick_first_meta($p->ID, 'post', array('_ticket_code', 'ticket_code', '_code')) ?: 'WP-' . $p->ID,
        'title' => $p->post_title,
        'description' => wp_strip_all_tags($p->post_content),
        'category' => noc_pick_first_meta($p->ID, 'post', array('_ticket_category', 'ticket_category', '_category')) ?: 'cisco_routing_switching',
        'priority' => noc_normalize_priority($raw_priority),
        'status' => noc_pick_first_meta($p->ID, 'post', array('_ticket_status', 'ticket_status', '_status')) ?: 'new',
        'organization_name' => $org_name,
        'customer_wp_id' => 'wp_u_' . $p->post_author,
        'customer_name' => $author_name,
        'customer_mobile' => noc_pick_first_meta($p->ID, 'post', array('_customer_mobile', 'customer_mobile', '_mobile', 'mobile')),
        'device_name' => noc_pick_first_meta($p->ID, 'post', array('_device_name', 'device_name', '_device')),
        'device_ip' => noc_pick_first_meta($p->ID, 'post', array('_device_ip', 'device_ip', '_ip')),
        'root_cause_summary' => noc_pick_first_meta($p->ID, 'post', array('_root_cause', 'root_cause', '_root_cause_summary')),
        'cli_solution' => noc_pick_first_meta($p->ID, 'post', array('_cli_solution', 'cli_solution', '_solution')),
        'created_at' => gmdate('c', strtotime($p->post_date_gmt ?: $p->post_date)),
    );

    $comments = get_comments(array('post_id' => $p->ID, 'status' => 'all', 'order' => 'ASC'));
    foreach ($comments as $c) {
        $role = 'customer';
        $is_staff_meta = get_comment_meta($c->comment_ID, '_is_staff', true);
        $comment_author_trim = trim((string) $c->comment_author);
        if (strpos($comment_author_trim, 'سیستم هوشمند NOC') !== false || strpos($comment_author_trim, 'NOC System') !== false) {
            $role = 'system';
        } elseif ($is_staff_meta) {
            $role = 'technician';
        } elseif ($c->user_id) {
            $detected = noc_is_staff_user((int) $c->user_id);
            if ($detected) {
                $role = $detected;
            }
        } elseif (strtolower($comment_author_trim) === 'admin') {
            $role = 'admin';
        }
        $export['replies'][] = array(
            'wp_id' => 'wp_c_' . $c->comment_ID,
            'ticket_wp_id' => $tid,
            'sender_name' => $c->comment_author,
            'sender_role' => $role,
            'body' => wp_strip_all_tags($c->comment_content),
            'is_internal' => (bool) get_comment_meta($c->comment_ID, '_is_internal', true),
            'created_at' => gmdate('c', strtotime($c->comment_date_gmt ?: $c->comment_date)),
        );
    }
}

// 4. KB Docs (auto-discovered CPTs)
if (!empty($schema['matched']['kb_cpts'])) {
    $kb_posts = get_posts(array('post_type' => $schema['matched']['kb_cpts'], 'post_status' => 'any', 'numberposts' => -1));
    foreach ($kb_posts as $k) {
        $org_kb = noc_pick_first_meta($k->ID, 'post', array('_organization_name', 'organization_name', '_company_name', 'company_name', '_org'));
        $export['kb_docs'][] = array(
            'wp_id' => 'wp_kb_' . $k->ID,
            'title' => $k->post_title,
            'organization_name' => noc_is_junk_org($org_kb) ? 'عمومی' : $org_kb,
            'device_model' => noc_pick_first_meta($k->ID, 'post', array('_device_model', 'device_model', '_device')),
            'problem_summary' => wp_strip_all_tags($k->post_excerpt ?: $k->post_content),
            'resolution_steps' => wp_strip_all_tags($k->post_content),
            'cli_commands' => noc_pick_first_meta($k->ID, 'post', array('_cli_commands', 'cli_commands', '_cli')),
            'created_at' => gmdate('c', strtotime($k->post_date_gmt ?: $k->post_date)),
        );
    }
}

// 5. Tasks / Reminders (auto-discovered CPTs)
if (!empty($schema['matched']['task_cpts'])) {
    $task_posts = get_posts(array('post_type' => $schema['matched']['task_cpts'], 'post_status' => 'any', 'numberposts' => -1));
    foreach ($task_posts as $tk) {
        $raw_pr = noc_pick_first_meta($tk->ID, 'post', array('_priority', 'priority', '_task_priority'));
        $export['tasks'][] = array(
            'wp_id' => 'wp_tsk_' . $tk->ID,
            'title' => $tk->post_title,
            'description' => wp_strip_all_tags($tk->post_content),
            'organization_name' => noc_pick_first_meta($tk->ID, 'post', array('_organization_name', 'organization_name', '_org_name')),
            'priority' => noc_normalize_priority($raw_pr),
            'status' => noc_pick_first_meta($tk->ID, 'post', array('_status', 'status', '_task_status')) ?: 'pending',
            'due_at' => noc_pick_first_meta($tk->ID, 'post', array('_due_at', 'due_at', '_due_date', 'due_date', '_remind_at')),
            'created_at' => gmdate('c', strtotime($tk->post_date_gmt ?: $tk->post_date)),
        );
    }
}

// 6. Scan custom MySQL tables for orgs / KB docs / tasks
foreach ($schema['custom_tables'] as $tbl => $cnt) {
    if ($cnt <= 0 || $cnt > 5000) continue;
    $lower_tbl = strtolower($tbl);
    $rows = $wpdb->get_results("SELECT * FROM \`$tbl\` LIMIT 2000", ARRAY_A);
    if (!is_array($rows) || empty($rows)) continue;

    if (preg_match('/org|company|client|sazman|customer_org|corp/i', $lower_tbl)) {
        foreach ($rows as $r) {
            $name = $pick_col($r, array('name', 'title', 'org_name', 'organization_name', 'company_name', 'company'));
            if ($name === '') continue;
            $add_org(
                'tbl_' . $tbl . '_' . ($r['id'] ?? md5($name)),
                $name,
                $pick_col($r, array('code', 'slug', 'short_code')),
                $pick_col($r, array('sla_tier', 'sla', 'tier')) ?: 'silver',
                $pick_col($r, array('phone', 'tel', 'mobile')),
                $pick_col($r, array('contact_person', 'contact', 'manager', 'owner'))
            );
        }
    } elseif (preg_match('/kb|knowledge|doc|wiki|guide|faq|article|runbook|danesh|manual|sop|note|archive|report|help/i', $lower_tbl)) {
        foreach ($rows as $r) {
            $title = $pick_col($r, array('title', 'name', 'subject', 'question'));
            if ($title === '') continue;
            $body = $pick_col($r, array('resolution_steps', 'content', 'description', 'body', 'solution', 'answer'));
            $export['kb_docs'][] = array(
                'wp_id' => 'tbl_' . $tbl . '_' . ($r['id'] ?? md5($title)),
                'title' => $title,
                'organization_name' => $pick_col($r, array('organization_name', 'org_name', 'company', 'company_name')) ?: 'عمومی',
                'device_model' => $pick_col($r, array('device_model', 'device', 'model')),
                'problem_summary' => wp_strip_all_tags($pick_col($r, array('problem_summary', 'summary', 'excerpt')) ?: $body),
                'resolution_steps' => wp_strip_all_tags($body),
                'cli_commands' => $pick_col($r, array('cli_commands', 'cli', 'commands', 'code')),
                'created_at' => $pick_col($r, array('created_at', 'date', 'post_date')) ?: gmdate('c'),
            );
        }
    } elseif (preg_match('/task|todo|reminder|follow|schedule|checklist|vazif|yadav|agenda|event|plan/i', $lower_tbl)) {
        foreach ($rows as $r) {
            $title = $pick_col($r, array('title', 'name', 'subject', 'task'));
            if ($title === '') continue;
            $export['tasks'][] = array(
                'wp_id' => 'tbl_' . $tbl . '_' . ($r['id'] ?? md5($title)),
                'title' => $title,
                'description' => wp_strip_all_tags($pick_col($r, array('description', 'content', 'body', 'note', 'notes'))),
                'organization_name' => $pick_col($r, array('organization_name', 'org_name', 'company', 'company_name')),
                'priority' => noc_normalize_priority($pick_col($r, array('priority', 'urgency'))),
                'status' => $pick_col($r, array('status', 'state')) ?: 'pending',
                'due_at' => $pick_col($r, array('due_at', 'due_date', 'remind_at', 'reminder_at', 'deadline')),
                'created_at' => $pick_col($r, array('created_at', 'date')) ?: gmdate('c'),
            );
        }
    }
}

$filename = 'dehkadeh-noc-wp-export-' . gmdate('Y-m-d') . '.json';
header('Content-Type: application/json; charset=utf-8');
header('Content-Disposition: attachment; filename="' . $filename . '"');
echo wp_json_encode($export, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
exit;
`;
