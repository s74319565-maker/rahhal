# تشغيل سَيرو بأسعار حقيقية

كل الخطوات تقدر تسويها من متصفح الجوال. أي مزود ما تربطه، يتجاوزه التطبيق ويكمل بالباقي.

## 1. نشر التطبيق

1. افتح **Settings ← Pages** في المستودع.
2. عند **Source** اختر **GitHub Actions**.
3. من تبويب **Actions** شغّل **Deploy app (GitHub Pages)**.

الرابط: `https://s74319565-maker.github.io/rahhal/`. يشتغل ببيانات تجريبية حتى تكمل الخطوات الجاية.

## 2. حساب Cloudflare للخادم (مجاني)

1. سجّل في **dash.cloudflare.com**.
2. افتح **Workers & Pages** مرة وحدة، واختر اسم النطاق الفرعي `workers.dev`.
3. أنشئ رمز API من **My Profile ← API Tokens ← Create Token**:
   - استخدم قالب **Edit Cloudflare Workers**.
   - أضف صلاحية **Account ← D1 ← Edit**.
4. انسخ **Account ID** من صفحة Workers & Pages.

## 3. مفاتيح المزودين

### الفنادق: LiteAPI
بدون أي تسجيل، يستخدم الخادم مفتاح الاختبار المنشور في وثائق LiteAPI، فتظهر أسعار فنادق تجريبية من أول نشر. لمفتاحك الخاص سجّل في **liteapi.travel** وانسخ مفتاح الـ sandbox.

### الطيران بالعمولة: Travelpayouts
1. سجّل في **travelpayouts.com** واختر برنامج **Aviasales**.
2. من **Profile ← API token** انسخ الرمز، وهذا هو `TP_TOKEN`.
3. انسخ رقم الشريك (Partner ID / marker)، وهذا هو `TP_MARKER`. عليه تُحسب العمولة.

### رحلات تفصيلية للتجربة: Duffel
1. سجّل في **duffel.com** واختر الاستخدام الشخصي.
2. فعّل **Developer test mode**، وأنشئ رمزاً يبدأ بـ `duffel_test_`.

## 4. أسرار GitHub

افتح **Settings ← Secrets and variables ← Actions ← New repository secret**، وأضف:

| الاسم | القيمة |
|---|---|
| `CLOUDFLARE_API_TOKEN` | رمز Cloudflare من الخطوة 2 |
| `CLOUDFLARE_ACCOUNT_ID` | رقم الحساب |
| `ADMIN_TOKEN` | كلمة سر طويلة تختارها (16 حرفاً على الأقل) لدخول لوحة الإحالات |
| `TP_TOKEN` و`TP_MARKER` | من Travelpayouts |
| `DUFFEL_TOKEN` | من Duffel (اختياري) |
| `LITEAPI_KEY` | من LiteAPI (اختياري) |

`LINK_SECRET` يُولَّد تلقائياً عند أول نشر.

## 5. نشر الخادم

من **Actions** شغّل **Deploy API (Cloudflare Worker)**. ينشئ قاعدة البيانات ويطبّق الجداول وينشر الخادم ويضع الأسرار.

بعد النجاح، رابط الخادم يكون: `https://sayro-api.<اسمك>.workers.dev`

## 6. ربط التطبيق بالخادم

1. افتح **Settings ← Secrets and variables ← Actions ← Variables ← New variable**.
2. الاسم `API_BASE`، والقيمة رابط الخادم بدون `/` في آخره.
3. شغّل **Deploy app (GitHub Pages)** مرة ثانية.

افتح التطبيق ثم **الإعدادات ← مصدر البيانات**، ولازم تشوف المزودين المربوطين.

## 7. لوحة الإحالات

افتح `https://s74319565-maker.github.io/rahhal/admin.html` وأدخل `ADMIN_TOKEN`. كل نقرة "احجز" تُسجَّل برقم فريد يُرسل لـ Aviasales كـ SubID، فتقدر تطابقه مع تقارير Travelpayouts.

## إذا تغيّر رابط التطبيق

لو نقلته لنطاق خاص، عدّل `ALLOWED_ORIGINS` في `worker/wrangler.toml` ليطابق الرابط الجديد، وإلا يرفض الخادم الطلبات.


## إضافات ما بعد التدقيق (ديسمبر 2026)

| المكان | الاسم | الغرض |
|---|---|---|
| Secrets | `VAPID_PUBLIC_KEY`، `VAPID_PRIVATE_KEY` | إشعارات نزول السعر. ولّدها بـ `node scripts/gen-vapid.mjs` |
| Variables | `CONTACT_EMAIL` | بريد التواصل الظاهر في الإعدادات، ومرسل الإشعارات (VAPID) |
| Variables | `CONTACT_PHONE`، `COMPANY_NAME`، `COMPANY_REG` | بيانات الإفصاح التجاري الظاهرة في الإعدادات |
| Variables | `WRANGLER_VERSION` | إصدار wrangler المثبّت للنشر والنسخ الاحتياطي |

- النشر يمر الآن عبر `scripts/build.mjs`، وهو يوقف النشر إذا فشل أي استبدال.
- قبل الإنتاج: شغّل `worker.yml` يدوياً على `staging` أولاً.
- التشغيل اليومي: راجع `docs/RUNBOOK.md`.
