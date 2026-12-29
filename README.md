# خدمات پشتیبانی دهکده مجازی وب (سامانه NOC)

سامانه مستقل، حرفه‌ای و تمام‌فارسی (**RTL**) پشتیبانی و تیکتینگ تخصصی شبکه (**NOC**) بدون هیچ وابستگی به وردپرس؛ آماده نصب روی سرور **Ubuntu** مستقیماً از گیت‌هاب با **Docker Compose + Nginx + Certbot SSL** و پایگاه داده **SQLite (حالت WAL)**.

> **توجه درباره GitHub Pages:** گیت‌هاب محل نگهداری و نسخه‌بندی کد است و **GitHub Pages** فقط فایل‌های استاتیک را میزبانی می‌کند؛ بنابراین اجرای بک‌اند `Node.js`، دیتابیس `SQLite` و جریان آنی `SSE` روی GitHub Pages ممکن نیست. روش صحیح، نگهداری کد در گیت‌هاب (ترجیحاً مخزن **Private**) و اجرای آن روی سرور اوبونتو با مراحل زیر است.

---

## فهرست مطالب

- [پیش‌نیازها و آماده‌سازی سرور اوبونتو](#پیش‌نیازها-و-آماده‌سازی-سرور-اوبونتو)
- [روش ۱ (پیشنهادی): نصب آسان تعاملی از گیت‌هاب](#روش-۱-پیشنهادی-نصب-آسان-تعاملی-از-گیت‌هاب)
- [روش ۲: نصب و کانفیگ دستی با Docker Compose](#روش-۲-نصب-و-کانفیگ-دستی-با-docker-compose)
- [راهنمای کامل متغیرهای محیطی (`.env`)](#راهنمای-کامل-متغیرهای-محیطی-env)
- [تنظیم نام دامنه و گواهی SSL رایگان](#تنظیم-نام-دامنه-و-گواهی-ssl-رایگان)
- [اولین ورود و قفل‌کردن راه‌اندازی مدیر](#اولین-ورود-و-قفل‌کردن-راه‌اندازی-مدیر)
- [بکاپ‌گیری خودکار و به‌روزرسانی از گیت‌هاب](#بکاپ‌گیری-خودکار-و-به‌روزرسانی-از-گیت‌هاب)
- [دستورات کاربردی و عیب‌یابی](#دستورات-کاربردی-و-عیب‌یابی)
- [اجرای محلی (محیط توسعه)](#اجرای-محلی-محیط-توسعه)
- [امکانات اصلی](#امکانات-اصلی)
- [نکات امنیتی](#نکات-امنیتی)

---

## پیش‌نیازها و آماده‌سازی سرور اوبونتو

- **سیستم‌عامل:** Ubuntu 22.04 LTS یا 24.04 LTS (حداقل ۱ هسته CPU و ۲ گیگابایت RAM)
- **دامنه (برای HTTPS):** یک رکورد DNS نوع `A` که دامنه شما (مثلاً `noc.yourdomain.ir`) را به IP عمومی سرور اوبونتو متصل کند.
- **دسترسی SSH** به سرور با کاربر دارای مجوز `sudo`

### گام ۱: به‌روزرسانی سیستم و نصب ابزارهای پایه

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl openssl ca-certificates
```

### گام ۲: باز کردن پورت‌های فایروال (UFW)

اگر فایروال `ufw` فعال است، پورت‌های `22` (SSH)، `80` (HTTP و تایید Let's Encrypt) و `443` (HTTPS) را باز کنید:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw status
```

---

## روش ۱ (پیشنهادی): نصب آسان تعاملی از گیت‌هاب

تمام فایل‌های استقرار (`Dockerfile`، `.dockerignore`، `docker-compose.yml`، `nginx/default.conf`، `deploy.sh` و `backup.sh`) مستقیماً در ریشه همین مخزن قرار دارند و **نیازی به دانلود فایل ZIP نیست**.

### ۱. کلون کردن مخزن از گیت‌هاب

به‌جای `USERNAME` و `REPO_NAME` نام کاربری و نام مخزن خود را بگذارید:

```bash
git clone https://github.com/USERNAME/REPO_NAME.git /opt/dehkadeh-noc
cd /opt/dehkadeh-noc
```

> اگر مخزن گیت‌هاب شما **Private** است:
> - می‌توانید به‌جای رمز عبور از **Personal Access Token** گیت‌هاب استفاده کنید؛ یا
> - با کلید SSH کلون بگیرید: `git clone git@github.com:USERNAME/REPO_NAME.git /opt/dehkadeh-noc`

### ۲. اجرای ویزارد نصب تعاملی

```bash
chmod +x deploy.sh backup.sh
sudo bash deploy.sh
```

اسکریپت `deploy.sh` به‌صورت قدم‌به‌قدم این موارد را از شما می‌پرسد:

1. **نام دامنه یا IP سرور** (مثلاً `noc.yourdomain.ir` — اگر IP وارد کنید، خودکار حالت HTTP انتخاب می‌شود)
2. **فعال‌سازی SSL رایگان (Let's Encrypt)** و **ایمیل دریافت گواهی** (فقط برای دامنه)
3. **پورت دسترسی وب** (فقط در حالت HTTP؛ پیش‌فرض `80`)
4. **رمز مدیر اضطراری (`ADMIN_PASSCODE`)** — اختیاری *(کلید `SESSION_SECRET` خودکار تولید می‌شود)*
5. **تنظیمات درگاه‌های اعلان** — همگی **اختیاری** *(بعداً از داخل پنل مدیریت هم قابل ثبت هستند)*:
   - پیامک **ملی‌پیامک**
   - بات **بله**
   - بات **تلگرام**
   - ایمیل **SMTP**
6. **فعال‌سازی بکاپ خودکار روزانه** (هر شب ساعت `03:00` بامداد در Cron)

پس از تایید خلاصه تنظیمات (رمزها به‌صورت مخفی نمایش داده می‌شوند)، اسکریپت به‌طور خودکار Docker را نصب می‌کند، فایل `.env` را با دسترسی امن `600` می‌سازد، Nginx را روی پورت `80` بالا می‌آورد، کانتینر `noc-app` را بیلد و بررسی سلامت می‌کند، گواهی SSL را دریافت کرده، Nginx را به **HTTPS (HTTP/2 + HSTS + SSE بدون بافر)** ارتقا می‌دهد و تمدید خودکار `certbot` را روشن نگه می‌دارد.

---

## روش ۲: نصب و کانفیگ دستی با Docker Compose

اگر ترجیح می‌دهید تمام مراحل را خودتان دستی انجام دهید:

### ۱. نصب Docker Engine و افزونه Docker Compose

```bash
curl -fsSL https://get.docker.com | sh
sudo systemctl enable --now docker
docker --version && docker compose version
```

### ۲. کلون کردن پروژه

```bash
git clone https://github.com/USERNAME/REPO_NAME.git /opt/dehkadeh-noc
cd /opt/dehkadeh-noc
```

### ۳. ساخت و ویرایش فایل متغیرهای محیطی (`.env`)

```bash
cp .env.example .env
chmod 600 .env
SESSION_KEY="$(openssl rand -hex 32)"
sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=${SESSION_KEY}|" .env
nano .env
```

مهم‌ترین مقادیری که باید در `.env` بررسی یا ویرایش کنید:

```env
APP_URL=https://noc.yourdomain.ir
DOMAIN=noc.yourdomain.ir
ENABLE_SSL=y
SSL_EMAIL=admin@yourdomain.ir
HTTP_PORT=80
HTTPS_PORT=443
DATA_DIR=/data
SESSION_SECRET=یک_رشته_تصادفی_۶۴_کاراکتری
```

### ۴. بیلد و اجرای اولیه سرویس‌ها (حالت HTTP)

فایل `nginx/default.conf` پیش‌فرض روی پورت `80` تنظیم شده تا سرویس بدون خطای نبود گواهی SSL بالا بیاید و مسیر `/.well-known/acme-challenge/` را برای Let's Encrypt آماده کند:

```bash
docker compose up -d --build noc-app nginx
```

بررسی سلامت اپلیکیشن:

```bash
docker compose ps
docker exec dehkadeh-noc-app curl -fsS http://127.0.0.1:3000/api/health
```

### ۵. دریافت گواهی SSL و فعال‌سازی HTTPS

```bash
docker compose run --rm --entrypoint certbot certbot certonly \
  --webroot --webroot-path=/var/www/certbot \
  -d noc.yourdomain.ir \
  --email admin@yourdomain.ir \
  --agree-tos --no-eff-email
```

پس از دریافت موفق گواهی، فایل `nginx/default.conf` را به نسخه HTTPS تغییر دهید (`noc.yourdomain.ir` را با دامنه واقعی خود جایگزین کنید):

```nginx
server {
    listen 80;
    server_name noc.yourdomain.ir;

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl;
    http2 on;
    server_name noc.yourdomain.ir;

    ssl_certificate /etc/letsencrypt/live/noc.yourdomain.ir/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/noc.yourdomain.ir/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;

    client_max_body_size 50M;

    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    # جریان آنی SSE بدون بافر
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
```

سپس تنظیمات Nginx را بررسی، بازخوانی و سرویس تمدید خودکار `certbot` را اجرا کنید:

```bash
docker compose exec -T nginx nginx -t
docker compose exec -T nginx nginx -s reload
docker compose up -d certbot
```

> برای اجرای سریع دستی با آرگومان (بدون پاسخ به سوالات تعاملی) می‌توانید از این دستور هم استفاده کنید:
> ```bash
> sudo bash deploy.sh noc.yourdomain.ir admin@yourdomain.ir
> ```

---

## راهنمای کامل متغیرهای محیطی (`.env`)

تمام کلیدها و رمزها **فقط سمت سرور** خوانده می‌شوند و هرگز به مرورگر ارسال نمی‌گردند.

| متغیر | الزامی | پیش‌فرض | توضیحات |
|---|---|---|---|
| `APP_URL` | بله | `http://localhost:3000` | آدرس عمومی سامانه (مثلاً `https://noc.yourdomain.ir`) |
| `DOMAIN` | بله (SSL) | — | نام دامنه یا IP سرور (استفاده‌شده در `deploy.sh` و `--retry-ssl`) |
| `ENABLE_SSL` | خیر | `y` | وضعیت SSL خودکار (`y` یا `n`) |
| `SSL_EMAIL` | بله (SSL) | — | ایمیل برای صدور و هشدار تمدید گواهی Let's Encrypt |
| `HTTP_PORT` | خیر | `80` | پورت بیرونی HTTP در Docker Compose |
| `HTTPS_PORT` | خیر | `443` | پورت بیرونی HTTPS در Docker Compose |
| `DATA_DIR` | بله | `/data` (Docker) / `./data` (محلی) | مسیر ذخیره فایل `noc.sqlite` و پوشه پیوست‌ها (`uploads`) |
| `SESSION_SECRET` | بله | — | کلید امضای نشست‌ها (با `openssl rand -hex 32` تولید کنید) |
| `ADMIN_PASSCODE` | خیر | خالی | رمز اضطراری سمت سرور برای ورود مدیر اصلی |
| `MELIPAYAMAK_USERNAME` | خیر | خالی | نام کاربری پنل ملی‌پیامک |
| `MELIPAYAMAK_PASSWORD` | خیر | خالی | رمز عبور یا API Key ملی‌پیامک |
| `MELIPAYAMAK_FROM` | خیر | خالی | شماره خط فرستنده پیامک |
| `MELIPAYAMAK_BODY_ID_TICKET` | خیر | خالی | کد پترن (`BaseServiceNumber`) ثبت تیکت جدید |
| `MELIPAYAMAK_BODY_ID_REPLY` | خیر | خالی | کد پترن پاسخ کارشناس به تیکت |
| `MELIPAYAMAK_BODY_ID_ALERT` | خیر | خالی | کد پترن هشدار تاخیر / یادآور |
| `BALE_BOT_TOKEN` | خیر | خالی | توکن ربات پیام‌رسان بله |
| `BALE_ADMIN_CHAT_ID` | خیر | خالی | Chat ID مدیر یا گروه NOC در بله |
| `TELEGRAM_BOT_TOKEN` | خیر | خالی | توکن ربات تلگرام |
| `TELEGRAM_ADMIN_CHAT_ID` | خیر | خالی | Chat ID مدیر یا گروه NOC در تلگرام |
| `SMTP_HOST` | خیر | خالی | آدرس سرور ایمیل (مثلاً `smtp.gmail.com`) |
| `SMTP_PORT` | خیر | `587` | پورت SMTP (`587` یا `465`) |
| `SMTP_SECURE` | خیر | `false` | مقدار `true` برای پورت `465` (SSL/TLS) |
| `SMTP_USER` | خیر | خالی | نام کاربری / ایمیل SMTP |
| `SMTP_PASS` | خیر | خالی | رمز عبور یا App Password ایمیل |
| `SMTP_FROM` | خیر | خالی | آدرس نمایش‌داده‌شده فرستنده ایمیل |

> **توجه:** پس از هر تغییر در فایل `.env`، سرویس اپلیکیشن را مجدد راه‌اندازی کنید:
> ```bash
> docker compose up -d noc-app
> ```

---

## تنظیم نام دامنه و گواهی SSL رایگان

### بررسی انتشار DNS قبل از دریافت SSL

مطمئن شوید خروجی دستور زیر دقیقاً IP سرور اوبونتو شما را نشان می‌دهد:

```bash
dig +short noc.yourdomain.ir
```

### تلاش مجدد دریافت SSL (در صورت تاخیر در انتشار DNS)

اگر هنگام نصب اولیه DNS هنوز آماده نبود، سامانه موقتاً روی HTTP بالا می‌آید. پس از تنظیم DNS کافی است بزنید:

```bash
cd /opt/dehkadeh-noc
sudo bash deploy.sh --retry-ssl
```

### بررسی تمدید خودکار گواهی

کانتینر `certbot` هر ۱۲ ساعت به‌صورت خودکار تاریخ انقضا را بررسی می‌کند. برای تست خشک:

```bash
docker compose run --rm certbot renew --dry-run
```

---

## اولین ورود و قفل‌کردن راه‌اندازی مدیر

1. آدرس سامانه (`https://noc.yourdomain.ir` یا آدرس HTTP انتخاب‌شده) را در مرورگر باز کنید.
2. **فرم راه‌اندازی اولیه مدیر (First-Run Admin Setup)** را با نام، ایمیل/موبایل و رمز عبور قوی (حداقل ۸ کاراکتر) تکمیل کنید.
3. بلافاصله پس از ثبت اولین حساب مدیر، مسیر راه‌اندازی اولیه به‌صورت دائمی قفل می‌شود.

---

## بکاپ‌گیری خودکار و به‌روزرسانی از گیت‌هاب

### بکاپ آنلاین دستی (سازگار با SQLite WAL)

```bash
sudo bash /opt/dehkadeh-noc/backup.sh
```

فایل فشرده (شامل دیتابیس `noc.sqlite` و پوشه `uploads/`) در مسیر `/opt/dehkadeh-noc-backups/` ذخیره می‌شود و بکاپ‌های قدیمی‌تر از ۱۴ روز خودکار پاک می‌شوند.

### بکاپ خودکار روزانه با Cron

اگر هنگام نصب تعاملی گزینه بکاپ را فعال نکرده‌اید، دستور `crontab -e` را بزنید و خط زیر را اضافه کنید:

```cron
0 3 * * * /bin/bash /opt/dehkadeh-noc/backup.sh >> /var/log/dehkadeh-noc-backup.log 2>&1
```

### به‌روزرسانی به نسخه جدید از گیت‌هاب

```bash
cd /opt/dehkadeh-noc
sudo bash deploy.sh --update
```

یا به‌صورت دستی:

```bash
cd /opt/dehkadeh-noc
git pull --ff-only && docker compose up -d --build
```

> اطلاعات دیتابیس و فایل‌های پیوست داخل Volume پایدار داکر (`noc_data` متصل به `/data`) نگهداری می‌شوند و در به‌روزرسانی‌ها **حذف نمی‌شوند**.

---

## دستورات کاربردی و عیب‌یابی

| کار | دستور |
|---|---|
| مشاهده وضعیت سرویس‌ها | `docker compose ps` |
| مشاهده زنده لاگ اپلیکیشن | `docker compose logs -f noc-app` |
| مشاهده لاگ Nginx | `docker compose logs -f nginx` |
| تست سلامت API | `docker exec dehkadeh-noc-app curl -fsS http://127.0.0.1:3000/api/health` |
| بررسی پیکربندی Nginx | `docker compose exec -T nginx nginx -t` |
| ری‌استارت کامل سرویس‌ها | `docker compose restart` |

### مشکلات رایج

- **خطای اشغال بودن پورت `80` یا `443`:** سرویس وب قبلی (مثل Apache یا Nginx روی هاست) را متوقف کنید یا برای حالت HTTP از پورت دیگر (مثلاً `8080`) استفاده نمایید:
  ```bash
  sudo ss -tulpn | grep -E ':80|:443'
  ```
- **خطای دریافت SSL از Let's Encrypt:** خروجی `dig +short noc.yourdomain.ir`، باز بودن پورت `80` در فایروال و غیرفعال بودن موقت پروکسی (مثل کلودفلر نارنجی در لحظه صدور اولیه) را بررسی کرده و سپس `sudo bash deploy.sh --retry-ssl` را اجرا کنید.
- **قطع شدن جریان آنی (SSE):** مطمئن شوید بخش `location /api/events` با `proxy_buffering off;` در `nginx/default.conf` وجود دارد.

---

## اجرای محلی (محیط توسعه)

```bash
cp .env.example .env
npm install
npm run dev
```

برنامه به‌صورت پیش‌فرض روی `http://localhost:3000` اجرا می‌شود.

---

## امکانات اصلی

- **پرتال مشتریان (دارای پشتیبانی کامل PWA):** ثبت تیکت، انتخاب سازمان و دسته‌بندی تخصصی شبکه، اولویت‌بندی `P1` تا `P4`، مشخصات تجهیز و IP، آپلود چند پیوست (`PNG/JPG/PDF/LOG/PCAP`)، راهنمای `Get-System-Info.bat`، پیگیری لحظه‌ای و چت آنلاین.
- **میزکار کارشناسان شبکه:** فیلترهای سریع (`تیکت‌های من`، `صف آزاد NOC`، `همه`)، تغییر وضعیت فوری، تماس مستقیم، **ثبت تیکت از طرف مشتری با پیش‌نمایش و ارسال پیامک (ملی‌پیامک)**، یادداشت داخلی محرمانه، یادداشت فنی (`Root Cause` و دستورات `CLI`) با تبدیل مستقیم به مستند فنی، نمایشگر Lightbox تصاویر و ابزار عیب‌یابی شبکه.
- **کنسول مدیریت (NOC):** مدیریت سازمان‌ها و SLA، کاربران و کارشناسان شیفت، برندینگ، تنظیمات اعلان‌ها (ملی‌پیامک، بله، تلگرام، SMTP، چت آنلاین و زمان‌بند هشدار)، وظایف و یادآورهای دوره‌ای، دانلود بسته استقرار و بکاپ دستی، و ویزارد مهاجرت از وردپرس.
- **چت آنلاین زنده، پایگاه دانش فنی و گزارش‌های تحلیلی SLA** با به‌روزرسانی آنی (**SSE**).

---

## نکات امنیتی

- هرگز فایل `.env`، رمزها، توکن بات‌ها یا پوشه `data/` را در گیت‌هاب آپلود نکنید (در `.gitignore` و `.dockerignore` مسدود شده‌اند).
- فایل `.env` ساخته‌شده با دسترسی `600` نگهداری می‌شود و تمام کلیدهای درگاه‌ها فقط سمت سرور در دسترس هستند.
- رمزهای عبور با الگوریتم `scrypt` هش می‌شوند، توکن‌های نشست سمت سرور اعتبارسنجی می‌شوند و تمام کوئری‌های دیتابیس به‌صورت پارامتری (Prepared Statements) اجرا می‌گردند.
- پس از نصب روی سرور، بلافاصله **فرم راه‌اندازی اولیه مدیر** را تکمیل کنید تا دسترسی ساخت مدیر قفل شود.
