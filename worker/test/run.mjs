// اجرای همه‌ی تست‌های worker. نیاز به Node 22+ (node:sqlite). ساعت روی ۱۲:۰۰ تهران ثابت می‌شه (quiet_all خودش ۰۳ را تنظیم می‌کند).
// استفاده: node worker/test/run.mjs
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { judgeSuite } from "./judge.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const SUITES = [
  "judge_selftest.mjs", // آزمون منفی خود runner: خروجی بد باید شکست بخورد
  "webhook_v2.mjs", // صف webhook، lease، effects، مهاجرت (SQLite محلی)
  "batch_approval.mjs", // دسته‌های اسکرپ: ادامه، CAS، عکس، image-only تلگرام و متن کوتاه
  "scrape_mode.mjs", // پنل حالت ارسال: تأیید دستی / خودکار / توقف، تغییر حالت و استقرار
  "flood_guard.mjs", // محافظ سیل و حالت آزمایشی
  "dm_menu.mjs", // منوی پیوی
  "group_moved.mjs", // پیام انتقال گروه
  "group_guidance.mjs", // راهنمای گروه
  "quiet_all.mjs", // ساعت سکوت: گروه ساکت، پیوی فعال
  "backup_coverage.mjs", // پشتیبان: همه‌ی جدول‌های ماندگار schema پوشش داده شده‌اند
  "phase2_guards.mjs", // ایرادهای قدیمی فاز ۲: retry ویزارد، دکمه‌ی قدیمی ویزارد، شمارنده‌ی کلیک DM
  "phase1_guards.mjs", // ایرادهای قدیمی فاز ۱: یادآوری در ساعت سکوت، سطح دسترسی تأیید مترو
  "reminder_approval.mjs", // یادآوری رویداد: پرسش از مالک، ۰۶:۳۰، ۷ روز قبل میان‌ترم، دیر ثبت‌شده‌ها
  "wizard_cancel.mjs", // دکمه‌ی لغوِ ویزارد: جلسه‌ی تمام‌شده «دیگه فعال نیست» می‌گوید
  "callback_ack_handlers.mjs", // پاسخ زودهنگام callbackهای keyword، holiday و جوزوه
  "event_list_kind.mjs", // لیست رویدادهای ادمین: نوع رویداد تکراری نشان داده نمی‌شه
  "menu_tagged.mjs", // فایل‌های /tag گروه زیر درس در منوی پیوی
  "tag_log_guard.mjs", // /tag بی‌درس رد می‌شه؛ لاگ تگ در مدیریت محتوای مالک با حذف
  "query_robust.mjs", // «نظریه ماشین» = نظریه زبان؛ کلمه‌ی بی‌فایل غیر درس (غلط تایپی، اسم کوچیک استاد) حذف می‌شه
  "group_chat_rules.mjs", // «X جزوه داره» بی‌؟، «پیش‌نیاز»، «مگه»، «تدریس»، «میان ترم داره؟» گپه
  "group_kinds_lab_exam.mjs",
  "group_photo_news.mjs",
  "group_album_label.mjs",
  "owner_untagged_digest.mjs", // خلاصه‌ی هفتگی فایل‌های بی‌درس برای مالک // فایل‌های یه آلبوم اسم درس هم رو می‌گیرن // عکس خبر/اطلاعیه امتحانات ثبت نمی‌شه // «گزارش کار» = آز، «سوالات X» = نمونه سوال؛ آز بی اسم درس بی‌صدا
  "metro_cleanup_cap.mjs", // کران دقیقه‌ای: پاک‌سازی حداکثر ۱۵ پیام و حذف با یک کوئری (سقف ۵۰ درخواست/کوئری پلن رایگان)
  "photo_upload_fallback.mjs", // تلگرام لینک عکس رو نگرفت (failed to get HTTP URL content): ورکر دانلود و آپلود می‌کنه
  "tag_duplicate.mjs", // /tag روی فایل تکراری (فوروارد/دوباره فرستادن): «قبلاً ثبت شده»
  "tag_backup.mjs", // بکاپ /tag در کانال خصوصی؛ انتقال به iautcloud فقط وقتی پست گروه پاک شده
  "dm_search.mjs", // پیوی: «جزوه X» تایپی → لینک از ایندکس گروه؛ پیدا نشد → منو
  "dm_search_more.mjs", // «➕ بیشتر» زیر جستجوی پیوی
  "week_ahead.mjs", // جمعه از ۱۸: /week = هفته‌ی پیش رو؛ نوار پیشرفت ترم
  "parity_tomorrow.mjs", // «فردا هفته فرد؟»: هفته‌ای که فردا در آنه؛ جمعه‌شب هفته‌ی بعد
  "parity_announce.mjs", // اعلام جمعه‌شب: هفته‌ی آینده زوج/فرد، ۲۳:۳۰ تهران، یک بار برای هر هفته
  "parity_question_words.mjs", // پرسش زوج/فرد با کلمه‌های حاشیه‌ای و «زوجیم»
  "group_answer_note.mjs", // پاسخ تکراری /week و پرسش: واکنش 👀 و یادآوری «جواب بالاست» (حداکثر یکی در ۶۰ ثانیه)
  "parity_question.mjs", // پرسش آزاد «زوج یا فرد؟» در گروه = /week
  "jozve_upload.mjs", // جزوه/کتاب/دوره/چنل: عکس، آلبوم، پیام تأیید ۱۲۰ ثانیه، منوی پیوی
  "group_files.mjs", // جزوه‌های گروه: ثبت فایل، پاسخ «جزوه‌ی … کسی داره؟» با لینک، کانال، ساعت سکوت، ورود خروجی دسکتاپ
  "posts_index.mjs", // ایندکس ingest: آخرین پست‌های کانال بدون خواندن کل کانال
  "bale_image_only.mjs", // اسکرپر بله: پست تصویری بدون کپشن نگه داشته می‌شود؛ بدون عکس و بدون متن کنار گذاشته می‌شود
  "bale_image_only_junk.mjs", // ورکر: پست تصویری بدون کپشن جنک نیست
  "telegram_scraper_image_only.mjs", // اسکرپر تلگرام: عکس از HTML واقعی، حذف پست بی‌متن و بی‌عکس
  "telegram_workflow.mjs", // ورک‌فلو تلگرام فقط با اجرای دستی و بدون schedule داخلی
  "owner_manage.mjs", // مدیریت محتوای کانال در پیوی (فقط مالک): فهرست صفحه‌ای، ویرایش + کپشن، حذف با تأیید، افزودن به کانال
  "d1_indexes.mjs", // ایندکس‌های کوئری‌های پرخواندن D1: بدون اسکن کامل جدول
  "metro_thursday.mjs", // مترو: پنجشنبه‌ها جدول جمعه/تعطیلی
  "deploy_workflow_policy.mjs", // deploy production دستی و با تأیید صریح
];

let failed = 0;
for (const s of SUITES) {
  const env = {
    ...process.env,
    WRANGLER_SEND_METRICS: "false",
    QTEST_DB: join(tmpdir(), `iaut-test-${s}.db`),
    TEHRAN_HOUR: "3",
  };
  const r = spawnSync(process.execPath, ["-r", join(here, "noon_preload.cjs"), join(here, s)], { env, encoding: "utf8" });
  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const verdict = judgeSuite(s, r.status, out);
  const passed = (out.match(/^PASS/gm) || []).length;
  console.log(`${verdict.ok ? "OK  " : "FAIL"} ${s} (PASS lines: ${passed})${verdict.ok ? "" : ` — ${verdict.reason}`}`);
  if (!verdict.ok) {
    failed += 1;
    console.log(out.split("\n").filter((l) => /^FAIL|rror|unexpected/.test(l)).slice(0, 10).join("\n"));
  }
}
console.log(failed ? `\n${failed} suite(s) failed` : "\nall suites passed");
process.exit(failed ? 1 : 0);
