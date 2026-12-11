# Setlifest — Personal Life OS

![Setlifest](client/src/assets/setlifest-logo.png)

ستلایفست یک «سیستم‌عامل زندگی شخصی» فارسی/انگلیسی است: عادت‌ها، هدف‌ها و
کارها، نقشه راه گره‌ای (Roadmap)، بخش ترید (ژورنال، زمان سشن‌ها، خبرهای
تقویم اقتصادی)، کتابخانه (دوره‌ها، کتاب‌ها، فیلم و سریال، لیست خرید،
بهترین لحظات، سفرها، چالش‌ها و مدیریت مالی دلاری/پس‌انداز/هدف مالی)،
تقویم شمسی، «زمان» (تایمر، پومودورو و آلارم بیداری با چالش)، ماشین حساب
علمی و دستیار هوش مصنوعی داخل برنامه که به همه بخش‌ها دسترسی دارد.

ورود برنامه ماندگار است: یک بار که رمز را بزنید، دفعات بعد برنامه مستقیم
بدون پرسیدن رمز باز می‌شود؛ برای قفل‌کردن دوباره از تنظیمات گزینه
«خروج از حساب» را بزنید.

## پیش‌نیاز

- [Bun](https://bun.sh) نسخه 1.3 یا جدیدتر (مدیر بسته و ران‌تایم سرور)
- Node.js نسخه 24 یا جدیدتر فقط برای Capacitor CLI (ساخت اپ اندروید)
- پایتون 3 فقط برای ساخت دوباره فایل ZIP پروژه لازم است (اختیاری)

## نصب و اجرا

```bash
bun install
```

### حالت توسعه (دو ترمینال)

```bash
# ترمینال ۱ — سرور بک‌اند (پورت 8787)
bun run server

# ترمینال ۲ — فرانت‌اند با Vite (پورت 5173، درخواست‌های /actions پروکسی می‌شوند)
bun run dev
```

بعد در مرورگر باز کنید: <http://localhost:5173>

### حالت نهایی (Production)

```bash
bun run build   # ساخت فرانت‌اند در client/dist
bun run start   # سرور مستقل: هم فایل‌های ساخته‌شده را سرو می‌کند هم /actions را
```

بعد در مرورگر باز کنید: <http://localhost:8787> — پورت با متغیر محیطی
`PORT` عوض می‌شود (نمونه در `.env.example`).

### بررسی تایپ‌ها

```bash
bun run typecheck
```

## ورود پیش‌فرض — حتماً عوضش کنید

- نام کاربری: `admin` — رمز: `123`
- بعد از اولین ورود، از **تنظیمات ← اطلاعات ورود** نام کاربری و رمز را
  عوض کنید. ورود ماندگار است و فقط با «خروج از حساب» در تنظیمات یا
  تغییر اطلاعات ورود، دفعه بعد دوباره رمز پرسیده می‌شود.
- «رمز همیشگی» بازیابی (فراموشی رمز) داخل کد و داخل این ZIP نیست؛ فقط
  هش SHA-256 نمک‌دار آن روی سرور خودتان نگه داشته می‌شود تا از روی
  ریپوی عمومی قابل حدس‌زدن نباشد. برای فعال‌کردنش روی سرور خودتان:
  یک نمک و هش تازه بسازید و در فایل `.env` (کنار `package.json`، از روی
  `.env.example`) بگذارید؛ مقادیر واقعی را هرگز روی GitHub نگذارید.

  ```bash
  python3 -c "import hashlib, secrets; salt = secrets.token_hex(16); pw = input('permanent password: '); print('SETLIFEST_PERMANENT_PASSWORD_SALT=' + salt); print('SETLIFEST_PERMANENT_PASSWORD_HASH=' + hashlib.sha256(f'{salt}:{pw}'.encode()).hexdigest())"
  ```

  تا وقتی این دو متغیر تنظیم نشده باشند، بررسی رمز همیشگی همیشه رد
  می‌شود و بقیه برنامه عادی کار می‌کند.

## ساختار پروژه

```
setlifest/
├── client/
│   ├── index.html              # نقطه ورود Vite
│   ├── public/
│   │   ├── manifest.webmanifest# مانیفست PWA (قابل نصب شدن)
│   │   ├── sw.js               # سرویس‌ورکر (آفلاین + نصب)
│   │   ├── icons/              # آیکون‌های PWA (۱۹۲/۵۱۲/ماسک‌پذیر/اپل)
│   │   ├── data/               # اسنپ‌شات نرخ دلار و تقویم اقتصادی (حالت استاتیک)
│   │   ├── CNAME               # دامنه setlifest.cv برای GitHub Pages
│   │   └── favicon.png
│   └── src/
│       ├── App.tsx             # بدنه اصلی برنامه (همه بخش‌ها)
│       ├── RoadmapWorkspace.tsx# بوم گره‌ای نقشه راه
│       ├── TradeSection.tsx    # ترید: ژورنال / زمان / خبر
│       ├── TradeJournal.tsx    # ژورنال و تحلیل معاملات
│       ├── TradeTime.tsx       # سشن‌های بازار و ساعت
│       ├── PersianCalendar.tsx # تقویم شمسی و مناسبت‌ها
│       ├── CalculatorBox.tsx   # ماشین حساب علمی
│       ├── Widgets.tsx         # ماژول‌های ویجت (۱×۱، ۵×۳ ترید، ۲×۲ کارها، پومودورو/تایمر)
│       ├── storageMirror.ts    # ذخیره‌سازی مطمئن (localStorage + آینه IndexedDB)
│       ├── api.ts              # سه فراخوانی بک‌اند؛ با سرور از ./actions، بدون سرور مستقیم از منبع عمومی
│       ├── main.tsx            # ورود React
│       ├── theme.css           # Tailwind CSS v4
│       └── assets/             # لوگو و آیکون ۱۰۲۴×۱۰۲۴
├── server/
│   └── src/
│       ├── core.ts             # منطق بک‌اند (بدون فریم‌ورک)
│       ├── standalone.ts       # سرور مستقل Bun (استاتیک + /actions)
│       ├── actions.ts          # آداپتر Muse (در اجرای مستقل لازم نیست)
│       └── schema.ts           # اسکیمای دیتابیس (فعلاً خالی؛ داده در مرورگر است)
├── android/                    # پروژه اندروید Capacitor (ساخت APK)
├── drizzle/                    # مایگریشن‌های SQL
├── scripts/
│   ├── make-github-zip.py      # ساخت دوباره ZIP کامل پروژه
│   └── fetch-static-data.ts    # تازه‌کردن اسنپ‌شات‌های حالت استاتیک
├── .github/workflows/
│   ├── pages.yml               # دیپلوی GitHub Pages (+ تازه‌سازی داده هر ۴ ساعت)
│   └── android.yml             # ساخت APK اندروید
├── capacitor.config.ts         # پیکربندی اپ اندروید (cv.setlifest.app)
├── CNAME                       # دامنه setlifest.cv
├── vite.config.ts
├── package.json
├── tsconfig.base.json
├── .gitignore
└── .env.example
```

## بک‌اند

سرور فقط سه کار انجام می‌دهد و بقیه برنامه سمت مرورگر است:

| اکشن | کار |
|---|---|
| `verifyPermanentPassword` | بررسی رمز همیشگی بازیابی (هش نمک‌دار سمت سرور) |
| `getUsdTomanRate` | قیمت لحظه‌ای دلار آزاد از TGJU (هر یک دقیقه در برنامه به‌روز می‌شود) |
| `getForexCalendar` | تقویم اقتصادی هفته از Forex Factory (کش ۱۲ ساعته) |

همه با `POST /actions` و بدنه `{ "action": "...", "args": { ... } }`
صدا زده می‌شوند. منطق مشترک در `server/src/core.ts` است؛
`server/src/standalone.ts` آن را برای اجرای مستقل سرو می‌کند و
`server/src/actions.ts` همان منطق را داخل Muse ارائه می‌دهد.

### حالت استاتیک (GitHub Pages و اپ اندروید، بدون سرور)

همان بیلد روی هاست استاتیک هم کامل کار می‌کند؛ کلاینت خودش تشخیص
می‌دهد سروری هست یا نه (`client/src/api.ts`):

- **قیمت دلار** مستقیم از TGJU خوانده می‌شود (آینه‌های TGJU هدر CORS
  دارند) و هر یک دقیقه خودکار به‌روز می‌شود.
- **تقویم اقتصادی** مستقیم از فید Forex Factory خوانده می‌شود؛ چون
  این فید هدر CORS ندارد و مرورگر جلوی خواندن مستقیمش را می‌گیرد،
  روی وب از اسنپ‌شات هم‌دامنه `data/forex-calendar.json` استفاده
  می‌شود که ورک‌فلوی Pages قبل از هر دیپلوی و هر ۴ ساعت یک بار با
  `bun run fetch-data` تازه‌اش می‌کند (در اپ اندروید خواندن مستقیم
  با HTTP بومی Capacitor انجام می‌شود).
- **ورود ماندگار** و همه داده‌ها سمت مرورگر/اپ هستند و بدون سرور هم
  سالم می‌مانند.
- فقط **رمز همیشگی بازیابی** به سرور نیاز دارد (هش آن نباید داخل کد
  عمومی باشد)؛ روی هاست استاتیک آن بررسی همیشه رد می‌شود و بقیه
  برنامه عادی کار می‌کند.

## داده‌ها و ذخیره‌سازی

- همه داده‌ها (متن، عکس، ویس، تراکنش، معامله، کار، عادت و…) همان لحظه
  در مرورگر ذخیره و در IndexedDB آینه می‌شوند تا با بستن و بازکردن
  برنامه یا پاک‌شدن حافظه مرورگر از بین نروند.
- از **تنظیمات ← بکاپ‌گیری** می‌توانید بکاپ کامل (همه اطلاعات + عکس‌ها و
  ویس‌ها) بگیرید و بازیابی کنید؛ با وصل‌کردن حساب گوگل، همین بکاپ کامل
  خودکار در Google Drive شما ذخیره می‌شود.
- برای کارکردن ورود گوگل روی دامنه خودتان، باید آدرس دامنه (Origin) را
  در Google Cloud Console در OAuth Client ثبت کنید.
- هوش مصنوعی داخل برنامه از **تنظیمات ← ثبت هوش مصنوعی** با کلید API
  خودتان (Gemini و…) فعال می‌شود؛ کلید فقط در مرورگر شما می‌ماند.

## وب، PWA و اپ اندروید

### GitHub Pages و دامنه setlifest.cv

1. محتویات این پروژه را در ریشه ریپو بگذارید (نه خود فایل ZIP و نه
   داخل یک پوشه اضافه) و روی شاخه `main` پوش کنید.
2. در ریپو: **Settings ← Pages ← Build and deployment ← Source** را
   روی **GitHub Actions** بگذارید. ورک‌فلوی
   `.github/workflows/pages.yml` با هر پوش، دستی از تب Actions، و هر
   ۴ ساعت (برای تازه‌ماندن تقویم اقتصادی) بیلد استاتیک را دیپلوی
   می‌کند.
3. دامنه از فایل `CNAME` خوانده می‌شود (`setlifest.cv`). در پنل DNS
   دامنه این رکوردها را بسازید تا دامنه به GitHub Pages وصل شود:

   | نوع | نام | مقدار |
   |---|---|---|
   | A | `@` | `185.199.108.153` |
   | A | `@` | `185.199.109.153` |
   | A | `@` | `185.199.110.153` |
   | A | `@` | `185.199.111.153` |
   | AAAA | `@` | `2606:50c0:8000::153` |
   | AAAA | `@` | `2606:50c0:8001::153` |
   | AAAA | `@` | `2606:50c0:8002::153` |
   | AAAA | `@` | `2606:50c0:8003::153` |
   | CNAME | `www` | `padraeth.github.io` |

4. بعد از سبز شدن بررسی DNS در **Settings ← Pages**، گزینه
   **Enforce HTTPS** را روشن کنید.
5. برای ورود گوگل روی دامنه، آدرس `https://setlifest.cv` را در
   Google Cloud Console در OAuth Client به‌عنوان Authorized
   JavaScript origin ثبت کنید.

### PWA (نصب روی گوشی و دسکتاپ)

بیلد وب یک PWA کامل است: `manifest.webmanifest` و سرویس‌ورکر
(`client/public/sw.js`) با آیکون‌های ۱۹۲/۵۱۲/ماسک‌پذیر. روی
setlifest.cv در مرورگر گوشی «Add to Home Screen / نصب برنامه» را
بزنید؛ برنامه مثل یک اپ جدا باز می‌شود و آفلاین هم بالا می‌آید
(داده‌ها روی خود گوشی می‌مانند).

### اپ اندروید (Capacitor)

پروژه اندروید در پوشه `android/` آماده است (`capacitor.config.ts`،
شناسه `cv.setlifest.app`). ساده‌ترین راه ساخت APK همان GitHub است:
ورک‌فلوی `.github/workflows/android.yml` با هر پوش روی `main` (یا
دستی از تب Actions) APK را می‌سازد؛ فایل آماده در همان اجرای
ورک‌فلو، بخش **Artifacts** با نام `setlifest-apk` قابل دانلود و
نصب مستقیم روی گوشی است.

ساخت محلی (Android Studio یا SDK + JDK 21):

```bash
bun install
bun run cap:sync        # بیلد وب + همگام‌سازی با پروژه اندروید
cd android
./gradlew assembleDebug # APK در app/build/outputs/apk/debug/
```

APK دیباگ برای نصب شخصی کافی است؛ برای انتشار (Play Store) باید
بیلد Release با کی‌استور خودتان امضا شود — کی‌استور را هرگز روی
GitHub نگذارید (در `.gitignore` هست).

### ویجت‌ها

ماژول‌های ویجت داخل کد هستند (`client/src/Widgets.tsx`): میانبر ۱×۱
بخش‌ها، ویجت ۵×۳ ترید (سشن‌ها + تقویم اقتصادی)، ویجت ۲×۲ کارهای هفتگی
و ویجت پومودورو/تایمر. فعلاً در رابط کاربری نمایش داده نمی‌شوند؛
آیکون ۱۰۲۴×۱۰۲۴ در `client/src/assets/setlifest-icon.png` و لوگوی
شفاف در `client/src/assets/setlifest-logo.png` است.

## ساخت دوباره ZIP پروژه

```bash
bun run zip
# یا: python3 scripts/make-github-zip.py
```

ZIP تازه با نام `setlifest-github.zip` در ریشه پروژه ساخته می‌شود؛
فایل برنامه داخل خود سایت نیست و دکمه دانلودی برای آن در برنامه وجود
ندارد — همین فایل جدا را هرجا خواستید بفرستید یا آپلود کنید.

## گذاشتن روی GitHub

```bash
git init
git add .
git commit -m "Setlifest — Personal Life OS"
git branch -M main
git remote add origin https://github.com/<username>/setlifest.git
git push -u origin main
```

---

## English summary

Setlifest is a Persian/English personal life OS: habits, goals and
tasks, a node-based roadmap, a trade section (journal, market-session
times, Forex Factory economic calendar), a library (courses, books,
movies/series, shopping, best moments, trips, challenges, dollar
finance / savings / financial goals), a Jalali calendar, timer /
pomodoro / wake-up alarms, a scientific calculator, and an in-app AI
assistant with access to every section. Login is persistent: enter the
password once and the app opens straight inside next time; use
**Settings → Log Out** to lock it again.

Run it with Bun: `bun install`, then `bun run server` + `bun run dev`
for development, or `bun run build` + `bun run start` for production
(<http://localhost:8787>). Default login is `admin` / `123` — change
it in Settings right away. All data lives in the browser
(localStorage mirrored to IndexedDB) with full backup/restore and
optional Google Drive sync. The backend (`server/src/core.ts`) only
verifies the permanent recovery password (salted hash), fetches the
TGJU dollar rate, and fetches the Forex Factory calendar.

Deployment: the same build runs statically on GitHub Pages (custom
domain `setlifest.cv` via `CNAME`; `.github/workflows/pages.yml`
deploys on push and every 4 hours to refresh the data snapshots in
`client/public/data/`), as an installable PWA (manifest + service
worker), and as an Android app through Capacitor (`android/`,
`capacitor.config.ts`, app id `cv.setlifest.app`;
`.github/workflows/android.yml` builds a downloadable APK artifact).
Without a server the client reads the TGJU rate directly and the
Forex Factory calendar directly (Android) or from the shipped
same-origin snapshot (web, because that feed sends no CORS headers);
only the permanent recovery password needs a server.
