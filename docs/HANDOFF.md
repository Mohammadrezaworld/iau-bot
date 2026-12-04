# Handoff: iaut-bot — تأیید دستی اسکرپ، پنل حالت ارسال، قفل خودکار

## ۱. وضعیت در یک نگاه
- ریپو: `Mohammadrezaworld/iaut-bot` (مسیر محلی: `/home/claude/iaut-bot`، ورکر در `worker/`)
- PR: #1 از `feat/scrape-batch-approval` به `main`
- آخرین commit روی شاخه: `0a20073`
- **merge: انجام نشده. deploy: انجام نشده (از چت قبلی هیچ deploy‌ای نبوده).**
- webhook ربات اصلی: دست‌نخورده. گروه یا محیط تست جدا: هنوز ساخته نشده.
- قانون کاری: **merge و deploy فقط با تأیید صریح کاربر.**

## ۲. commitهای PR (از قدیم به جدید)
1. `a26aeee` تأیید دسته‌ای اسکرپ قبل از ارسال به گروه
2. `c96c3be` ignore local wrangler state
3. `7e57f8c` بازیابی ایمن دسته‌ی ناقص و وضعیت نهایی پست‌ها
4. `07414b3` مرحله ۱ (هفت ایراد تأیید دسته‌ها) + مرحله ۲ (پنل حالت)
5. `9052c85` اصلاح تکمیلی (N1–N6 از بررسی مستقل)
6. `0a20073` R1 (دسته‌ی متوقف‌شده پیش از شروع)، R2 (nonce یکتا)، قفل انتشار خودکار

## ۳. معماری مختصر
- **دسته‌ها:** `scrape_batches` (state: pending|sending|sent|rejected|expired|empty)، `scrape_batch_items` (post_id، batch_id، unit).
  - پست جدید → `prepareBatch` → یک دسته pending → پیش‌نمایش برای مالک با `sb:s|r:<bid>`.
  - `approveBatch`: CAS با `pending→sending`، سپس واحد به واحد: قبل از هر تماس تازه `stopReason` (سکوت/توقف/مجوز خودکار)، و `effects` برای هر واحد (intent → done/failed).
  - واحد مبهم (AmbiguousError) خودکار تکرار نمی‌شود؛ در /review با `rv:*` تعیین تکلیف می‌شود.
- **effects:** op_key، state (intent|done|failed)، lease؛ `claimExternal`، `finishExternal`.
- **update_queue:** صف updateها با lease. شناسه‌ی منفی = ارسال خودکار (`autoApprove`)، payload شامل `batch` و `epoch`.
- **post_outcomes:** delivered، owner_applied، telegram_refused، held_flood، skipped_resume، junk، baseline، old، undated، dry_run (اولین نتیجه برنده است).
- **حالت ارسال (`scrapeMode`):** `stop` (اگر scrape_paused=1) > `auto` (اگر scrape_auto=1 **و** `SCRAPE_AUTO_ALLOWED=1` در env) > `manual` (پیش‌فرض).
  - `readModeSnapshot` هر سه تنظیم را با هم می‌خواند؛ `writeMode` در یک تراکنش `env.DB.batch` می‌نویسد.
- **خودکار:** `scrape_auto_since` (cutoff) — فقط پست‌های با `first_seen_utc > since` خودکار می‌روند. `ctx.auto` و `ctx.epoch` در هر تماس تازه احراز می‌شوند.
- **تأیید خودکار:** nonce تصادفی (UUID) در `scrape_auto_token` به شکل `nonce|issuedAt`؛ TTL = ۳۰۰ ثانیه؛ مصرف اتمیک با `UPDATE … WHERE value = ?`.

## ۴. تنظیمات (جدول settings)
| کلید | معنی | پیش‌فرض |
|---|---|---|
| `scrape_paused` | 1 = توقف انتشار | 0 |
| `scrape_auto` | 1 = خودکار (فقط با قفل باز) | 0 |
| `scrape_auto_since` | cutoff خودکار (unix ثانیه) | — |
| `scrape_auto_token` | nonce|زمان تأیید خودکار | '' |
| `quiet` | بازه‌ی سکوت تهران | 2-6 |
| `group_id` | شناسه‌ی گروه | — |

- قفل خودکار: متغیر محیطی `SCRAPE_AUTO_ALLOWED` (در `wrangler.toml` **تنظیم نشده**؛ پیش‌فرض بسته). مقدار D1 قفل را دور نمی‌زند.

## ۵. دستورها و callbackها
- مالک (پیوی): `/review`، `/retry_update <id>`، `/resolve_update <id> applied|not_applied`، `/scrape_settings`، `/scrape_status`، `/scrape_pause`، `/scrape_resume [all]`.
  - `/scrape_resume` فقط از حالت توقف کار می‌کند: پیش‌فرض معوق‌ها کنار گذاشته؛ `all` = پیشنهاد معوق‌ها برای تأیید (هیچ‌وقت خودکار نمی‌فرستد).
- callbackها: `sb:s|c|k|r:<bid>` (دسته)، `rv:r|a|n:<id>` (فهرست بررسی)، `ss:manual|stop|m|locked`، `ss:auto`، `ss:autoy:<nonce>`، `ss:go:<target>:<backlog>[:<nonce>]`.

## ۶. تست‌ها (داخل مخزن: `worker/test/`)
- اجرای همه: `node worker/test/run.mjs` (از ریشه‌ی ریپو). runner هر suite را با `noon_preload.cjs` (ساعت ۱۲ تهران) و DB موقت اجرا می‌کند و با `judge.mjs` قضاوت می‌کند.
- آخرین نتیجه (`0a20073`): judge_selftest 6 · webhook_v2 50 · batch_approval 70 · scrape_mode 60 · flood_guard 16 · dm_menu 38 · group_moved 14 · group_guidance 6 · quiet_all کامل. **همه OK.**
- scrape_mode شامل M0–M12 (پنل و تغییر حالت)، R0–R12 (بازتولید ایرادهای بررسی‌ها + قفل + nonce).
- mock تلگرام در هر suite: `G.sent`، `G.gc`، `G.failAt`، `G.fail`، `G.dropToken`، `G.photoFail`، `G.quietAfterOne`، `G.afterOne`، `G.htmlThenQuiet`؛ ساعت با `clock.ms`.
- D1 محلی: `WRANGLER_SEND_METRICS=false npx --yes wrangler@3.114.17 d1 execute iaut-db --local --file=schema.sql` (۴۸ statement، دو بار موفق).
- **تست‌های SQLite/mock و D1 محلی هستند. تست آنلاین، تلگرام واقعی، چند Worker و گروه تست هنوز اجرا نشده‌اند.**

## ۷. هنوز باز (عمداً خارج از این PR)
- wizard: A2 (retry ورودی را دوباره مصرف می‌کند)، A5 (callbackها به session/step bind نیستند)، A6 (effect ویزارد در /review نیست)
- محدودیت کلیک DM: B2 (read-then-write غیراتمی)، B3 (منوی تکراری)، B4 (cooldown مشترک /week)
- مترو: B1 (آپلود بدون بررسی نقش فعلی)
- A3 (resolve نسخه‌ی جدید را بازنویسی می‌کند)، A4 (reclaim بدون مالکیت صف)
- D2: یادآوری‌ها محافظ سکوت ندارند (`reminders.js` دست‌نخورده)
- D3: بکاپ ناکامل
- C1–C3: شکاف‌های برنامه
- effects خارج از دسته‌ها (copy-jozve) تضمین `finishExternal` ندارند

## ۸. محدودیت‌های شناخته‌شده
- همزمانی و اتمیک بودن نوشتن حالت فقط روی SQLite محلی تست شده، نه D1 واقعی با چند Worker.
- `tg()` تلاش داخلی ندارد؛ اگر اضافه شود، guard تماس تازه باید حفظ شود.
- `effects` و `post_outcomes` بدون retention رشد می‌کنند.
- پیش‌نمایش مالک عکس را نشان نمی‌دهد؛ شناسه‌ی پیام هر عکس ذخیره نمی‌شود.
- پست‌های سیل‌شده (`held_flood`) مسیر ارسال مجدد ندارند.

## ۹. مانده تا merge (به ترتیب، هر کدام با تأیید کاربر)
1. بازبینی محدود R1، R2 و قفل خودکار (اختیاری؛ کاربر تصمیم می‌گیرد).
2. ساخت محیط تست جدا: Worker و D1 جدا، ربات تستی، گروه تست خصوصی، `OWNER_ID` = مالک؛ `SCRAPE_AUTO_ALLOWED` تنظیم نشود.
3. تست دستی روی محیط تست: متن، تک‌عکس، آلبوم، رد/تأیید، تغییر حالت، سکوت، خطای واقعی، /review.
4. تست واقعی D1 و چند Worker.
5. فعال‌سازی خودکار فقط با تأیید جداگانه.

## ۱۰. ترجیحات کاربر
- زبان: فارسی. پاسخ کوتاه و مستقیم؛ تعداد تست‌ها را به‌صورت جدا برای هر محیط گزارش کنید.
- ZIP سورس commit و خروجی تست را همراه هر تحویل بدهید.
- بدون merge یا deploy بدون تأیید صریح.
- ایرادهای قدیمی را با این PR ترکیب نکنید؛ صریحاً «باز» گزارش شوند.

## جزوه‌های گروه (شاخه‌ی feat/group-jozve-index)
- فایل‌های PDF/Word/PowerPoint/Excel/ZIP/RAR گروه اصلی با نام فایل و کپشن در `group_files` و `group_file_tokens` ثبت می‌شن (در ساعت سکوت هم، بدون پیام).
- فایل بی‌نشون (اسم نامفهوم و بی‌کپشن): اگه ریپلای به پرسش جزوه باشه کلمه‌های پرسش رو می‌گیره؛ وگرنه اولین پیام متنی همون فرستنده تا ۳ دقیقه بعد (جمله‌ی کوتاه، نه پرسش/دستور) کپشنش می‌شه (`group_pending`، موقت، بکاپ نمی‌شه). `/tag درس استاد` با ریپلای روی فایل، برای ادمین یا خود فرستنده؛ پیام دستور پاک می‌شه و ربات «🏷 ثبت شد» زیر فایل می‌ذاره. `/tag` دوباره جای تگ قبلی رو می‌گیره (کلمه‌ها از نو: اسم فایل + کپشن اصلی + تگ تازه). `/untag` با ریپلای (ادمین یا فرستنده) فایل رو کلاً از ایندکس درمیاره. `/tag` خالی (یا فقط «جزوه») راهنمای ساده زیر فایل می‌ذاره که اونم ۱۰ دقیقه بعد پاک می‌شه. پیام «ثبت شد/حذف شد» بعد از ۱۰ دقیقه پاک می‌شه.
- جدول مخفف/هم‌معنی (`ALIASES` در group_files.js) روی پرسش و فایل هر دو اجرا می‌شه (OS، DS، دیتابیس، AI، ریاضیات گسسته، اتوماتا…). تغییرش یعنی group_import.sql دوباره ساخته بشه و `/jozve_reindex`.
- روشن/خاموش: `/jozve_bot` یا دکمه‌ی «ربات جزوه گروه» در منوی ادمین (فقط مالک، تنظیم `jozve_group_on`، پیش‌فرض روشن). خاموش = بدون جواب، بدون /tag و برچسب؛ ثبت بی‌صدای فایل‌ها ادامه داره.
- دیپلوی: جدول جدید `group_pending` با اجرای schema.sql روی D1 ریموت (CREATE IF NOT EXISTS) ساخته می‌شه، فقط با تأیید.
- پرسش آزاد «جزوه‌ی … کسی داره؟» یا «نمونه سوال … کسی داره؟» → ریپلای با حداکثر ۳ دکمه‌ی لینک پست (گروه: `t.me/c/…`، کانال: `t.me/iautcloud/…`). پیدا نشد → هیچ پیامی (خواسته‌ی کاربر). ضداسپم ۳۰ ثانیه‌ای مشترک با دستورهای عمومی.
- فایل‌های کانال جزوه هم هنگام ثبت ایندکس می‌شن؛ فایل‌های قبلی کانال با `/jozve_reindex` (مالک، پیوی) یک بار اضافه می‌شن.
- جزوه‌های فعلی گروه (اولویت کاربر): `node worker/scripts/import_group_export.mjs result.json --review review.csv > group_import.sql`. review.csv = فایل‌های با اسم عددی/نامفهوم یا بدون کپشن؛ کاربر ستون‌های «درس» و «استاد» رو پر می‌کنه («-» = بی‌ربط، حذف). بعد همون دستور با `--labels review.csv` و پس از تأیید `wrangler d1 execute --remote --file`. دکمه‌ی پاسخ برای فایل برچسب‌دار «درس — استاد» رو نشون می‌ده.
- محدودیت: پیام پاک‌شده از گروه در ایندکس می‌مونه (Bot API خبر حذف نمی‌ده)؛ لینک `t.me/c` فقط برای اعضای گروه باز می‌شه. جستجو متنیه نه معنایی.
- merge و deploy: انجام نشده.

## مدیریت محتوای کانال در پیوی (شاخه‌ی feat/owner-content-mgmt)
- فقط مالک: دکمه‌ی «مدیریت محتوا» (ته ADMIN_MENU) یا `/manage`. غیرمالک (حتی ادمین) برای `/manage` و `cm:*` هیچ جوابی نمی‌گیره.
- نوع (جزوه/نمونه‌سوال/کتاب/دوره/چنل مفید) → فهرست ۸ تایی با «قبلی/بعدی» (صفحه‌بندی با کلید شناسه، بدون OFFSET/COUNT) → نمای مورد با ✏️ هر فیلد، 🗑 حذف، بازگشت.
- ویرایش: مقدار تازه با پیام بعدی؛ DB + `editMessageCaption` پست کانال با همون فرمت کپشن (شکست کپشن = DB به‌روز و پیام کوتاه). دسته مال درسه (course_categories)، کپشن رو عوض نمی‌کنه. `/cancel` لغو.
- حذف: «بله، حذف» → حذف ردیف + `deleteMessage` پست کانال (خطا نادیده).
- افزودن: فایل (سند یا عکس؛ مسیر کانال فقط همین دو رو قبول می‌کنه) → فیلدها → «ثبت» → `copyMessage` از پیوی مالک به JOZVE_CHANNEL با کپشن ساخته‌شده (claimExternal/finishExternal) → `handleJozvePost` مستقیم با پیام ساخته‌شده (ربات پست خودش رو به‌صورت channel_post نمی‌گیره).
- ایندکس جستجو: ویرایش از پیوی کپشن ردیف source='channel' همون پست (chat_id = JOZVE_CHANNEL، message_id = پست) رو به همون فرمت indexChannelFile می‌سازه و کلمه‌هاش رو با fileTokens از نو می‌سازه (`syncChannelIndex`)؛ حذف از پیوی و /jozve_remove ردیف، کلمه‌ها و ردیف group_file_backup احتمالی رو پاک می‌کنن (`dropChannelIndex`). افزودن از مسیر handleJozvePost ایندکس می‌شه. ردیف‌های source='group' و /tag دست‌نخورده. ویرایشِ پستی که ردیف ایندکس نداره (مثلاً کتاب قدیمی قبل از ایندکس) ردیف تازه نمی‌سازه.
- تست: `worker/test/owner_manage.mjs`؛ ایندکس‌ها در `d1_indexes.mjs`. merge و deploy: انجام نشده.
