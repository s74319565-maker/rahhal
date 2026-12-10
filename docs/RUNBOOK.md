# دليل التشغيل (Runbook)

## المراقبة والتنبيه
- **فحص التوفر:** `.github/workflows/uptime.yml` يفحص `/api/health` كل 15 دقيقة. عند الفشل يفتح Issue بوسم `incident` (يصلك إشعار GitHub بالبريد)، ويغلقه عند التعافي.
- **`/api/health`:** يرجّع 200 فقط إذا كانت قاعدة البيانات وتوقيع الروابط ومزوّد طيران واحد على الأقل تعمل، وإلا 503 مع `checks` يبيّن المكوّن المعطّل.
- **السجلات:** Workers Logs مفعّل (`[observability]` في `worker/wrangler.toml`). كل سطر JSON فيه `level` و`event`. ابحث عن: `provider_failed`، `circuit_open`، `http_5xx`، `ratelimit_binding_missing`، `cron_alerts`، `push_sent`، `admin_denied`. كل رد فيه ترويسة `x-request-id` تطابق `rid` في السجل.
- **مؤشرات أسبوعية:** `/admin/stats` يعرض القمع (`search_flight`، `search_hotel`، `clickout_*`)، ومشتركي الإشعارات، ومحاولات الدخول الفاشلة للوحة.

## النسخ الاحتياطي والاستعادة
- **Time Travel (تلقائي):** D1 يسمح بالاستعادة لأي دقيقة خلال آخر 30 يوماً. RPO الفعلي ≈ دقيقة واحدة.
  - معرفة العلامة: `npx wrangler d1 time-travel info sayro-db --timestamp=2026-12-10T10:00:00Z`
  - الاستعادة: `npx wrangler d1 time-travel restore sayro-db --bookmark=<BOOKMARK>` (تعيد علامة للتراجع عن الاستعادة نفسها).
- **نسخة منطقية يومية:** `d1-backup.yml` يصدّر القاعدة يومياً ويتحقق منها باستعادتها في SQLite قبل حفظها 30 يوماً كـ artifact.
- **قبل كل هجرة:** `worker.yml` يصدّر القاعدة ويحفظ علامة Time Travel قبل `migrations apply`.
- **تمرين الاستعادة:** `node scripts/d1-restore-drill.mjs` (محلي) أو مع مسار ملف تصدير حقيقي للتحقق منه. نفّذه شهرياً على staging وسجّل الزمن.
- **RTO المستهدف:** 15 دقيقة (استعادة Time Travel + إعادة نشر).

## التراجع (Rollback)
- **الخادم:** `npx wrangler rollback` من مجلد `worker` يعيد النسخة السابقة فوراً. أو أعد تشغيل `worker.yml` على commit سابق.
- **الواجهة:** أعد تشغيل `pages.yml` على commit سابق؛ كل نشر يغيّر اسم كاش الـService Worker فتتحدث الأجهزة.
- **الهجرات إضافية فقط** (لا حذف أعمدة). لإلغاء هجرة: استعد بـTime Travel للعلامة المحفوظة قبلها.

## الاستجابة للحوادث
1. Issue `incident` مفتوح ← افتح `/api/health` وشوف `checks`.
2. `flights:false` أو `circuit_open` في السجلات ← المورد متعطل أو يحدّنا؛ الواجهة تعرض «المزوّد مشغول». تحقق من حصة Travelpayouts.
3. `database:false` ← حالة Cloudflare D1، ثم Time Travel إذا كان تلفاً في البيانات.
4. 5xx مرتفع بعد نشر ← `wrangler rollback`.
5. بعد الحل: اكتب سبباً جذرياً مختصراً في الـIssue قبل إغلاقه.
6. تسرب بيانات شخصية: بلّغ سدايا خلال 72 ساعة حسب نظام حماية البيانات الشخصية (تحقق من المستشار).

## بيئة staging
`worker.yml` ← Run workflow ← `staging`: نفس الكود بقاعدة `sayro-db-staging` واسم `sayro-api-staging`. اختبر عليها الهجرات واختبار الحمل قبل الإنتاج.

## الإشعارات (Web Push)
- مرة واحدة: `node scripts/gen-vapid.mjs` ← ضع `VAPID_PUBLIC_KEY` و`VAPID_PRIVATE_KEY` في GitHub Secrets، و`CONTACT_EMAIL` في Variables.
- لا تغيّر المفتاح بعد الإطلاق: تغييره يُبطل كل الاشتراكات.
