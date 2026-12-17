# Kiding — ارسال تصویر دوربین به ربات تلگرام با Cloudflare Worker

این پروژه بخش فرانت‌اند (GitHub Pages) را از ارسال توکن تلگرام جدا نگه می‌دارد:
- فرانت‌اند (`index.html`، `style.css`، `script.js`) پیش‌نمایش دوربین را نمایش می‌دهد و تصویر ثبت‌شده را همراه با هدر `X-Upload-Key` به Worker می‌فرستد.
- Cloudflare Worker (`src/worker.js`) کلید دسترسی را در سمت سرور بررسی می‌کند و تصویر را با `sendPhoto` به ربات تلگرام شخصی شما ارسال می‌کند، بدون اینکه `TELEGRAM_BOT_TOKEN` یا `TELEGRAM_CHAT_ID` در کد مرورگر یا ریپوی عمومی قرار بگیرد.

## پیش‌نیازها
- Node.js (نسخهٔ 20 یا بالاتر؛ برای `wrangler` نسخهٔ 4)
- یک ربات تلگرام (از `@BotFather`) و `chat_id` شخصی شما
- یک حساب Cloudflare دلخواه (می‌توانید با حساب دیگری غیر از حساب فعلی سیستم وارد شوید)

## مراحل راه‌اندازی و دیپلوی روی حساب Cloudflare دیگر

### ۱. ساخت ربات تلگرام و گرفتن Chat ID
1. در تلگرام به `@BotFather` پیام بده و با `/newbot` یک ربات بساز تا `TELEGRAM_BOT_TOKEN` بگیری.
2. یک بار به ربات خودت `/start` بفرست و `TELEGRAM_CHAT_ID` عددی خودت را بردار (مثلاً از `@userinfobot` یا متد `getUpdates`).
3. یک رمز دلخواه به‌عنوان `UPLOAD_KEY` انتخاب کن تا فقط خودت اجازهٔ ارسال به Worker را داشته باشی.

### ۲. نصب وابستگی‌ها
```bash
npm install
```

### ۳. ورود به حساب Cloudflare دیگر
اگر قبلاً با حساب دیگری وارد شده‌ای، ابتدا خارج شو یا یک پروفایل جدا بساز:
```bash
npx wrangler logout
npx wrangler login
npx wrangler whoami
```
*(یا اگر با چند حساب کار می‌کنی: `npx wrangler auth create telegram-bot` و سپس `npx wrangler auth activate telegram-bot` در همین پوشه، یا استفاده از `CLOUDFLARE_API_TOKEN` و `CLOUDFLARE_ACCOUNT_ID` در ترمینال.)*

### ۴. ثبت Secretهای تلگرام و کلید دسترسی
```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put UPLOAD_KEY
```

### ۵. دیپلوی Worker
```bash
npm run deploy
```
خروجی دستور آدرس Worker را نشان می‌دهد، مثلاً:
```text
https://selfie-log.<your-subdomain>.workers.dev
```

### ۶. اتصال به دامنه و GitHub Pages
1. صفحهٔ اصلی روی ساب‌دامین Cloudflare Worker در دسترس است: `https://kiding.startstar.ir/` (و نسخهٔ GitHub Pages نیز در `https://amirarsalanaslania.github.io/Kiding/` فعال است).
2. آدرس پیش‌فرض Worker (`https://kiding.startstar.ir`) و کلید دسترسی در `script.js` تنظیم شده‌اند و در هر بار باز شدن یا ریفرش صفحه به‌طور خودکار اعمال می‌شوند.
3. صفحه پس از بارگذاری مستقیماً پیش‌نمایش دوربین را باز می‌کند و پس از ثبت تصویر، آن را به ربات تلگرام می‌فرستد. در صورت نیاز می‌توانید با دکمهٔ «تنظیمات اتصال / تغییر کلید» مقادیر را موقتاً در همان نشست تغییر دهید.
