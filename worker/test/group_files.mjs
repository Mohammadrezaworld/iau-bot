// جزوه‌های گروه: ثبت فایل‌های گروه و کانال، پاسخ به «جزوه‌ی … کسی داره؟» با لینک پست، ورود خروجی تلگرام دسکتاپ
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync, mkdtempSync } from "fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath as __ftp } from "node:url";
// ساعت ثابت: ۱۲ ظهر تهران (تست ساعت سکوت «11-13» به ساعت اجرای تست وابسته نباشه)
const _now = Date.UTC(2026, 11, 3, 8, 30, 0); Date.now = () => _now;
const WORKER = __ftp(new URL("..", import.meta.url));
const worker = (await import(WORKER + "src/index.js")).default;
const { webhookSecret } = await import(WORKER + "src/telegram.js");
const G = await import(WORKER + "src/group_files.js");
const schema = readFileSync(WORKER + "schema.sql", "utf8");
const raw = new DatabaseSync(":memory:");
raw.exec(schema);
const wrap = (sql) => { const make = (args) => ({ first: async () => raw.prepare(sql).get(...args) ?? null, all: async () => ({ results: raw.prepare(sql).all(...args) }), run: async () => { const r = raw.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; } }); return { ...make([]), bind: (...a) => make(a) }; };
const sent = []; let mid = 900;
globalThis.fetch = async (u, o) => {
  const m = String(u).split("/").pop(); const b = o && o.body ? JSON.parse(o.body) : {};
  sent.push({ m, ...b });
  return Response.json({ ok: true, result: { message_id: ++mid } });
};
const CH = "-1004434418889";
const env = { TELEGRAM_BOT_TOKEN: "1:T", OWNER_ID: "5", JOZVE_CHANNEL: CH, JOZVE_PUBLIC_USERNAME: "iautcloud", DB: { prepare: wrap } };
const secret = await webhookSecret(env);
const hook = (u) => worker.fetch(new Request("https://x/tg-webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(u) }), env);
raw.exec("INSERT INTO settings (key,value) VALUES ('group_id','-100555')");
raw.exec("INSERT INTO settings (key,value) VALUES ('quiet','2-6')");
let fails = 0; const ok = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
const GROUP = { id: -100555, type: "supergroup" };
const text = (uid, t, id) => hook({ message: { message_id: id, date: 1, chat: GROUP, from: { id: uid }, text: t } });
const doc = (uid, id, file_name, caption, key, mime = "application/pdf") =>
  hook({ message: { message_id: id, date: 1, chat: GROUP, from: { id: uid }, caption, document: { file_name, mime_type: mime, file_unique_id: key } } });
const files = () => raw.prepare("SELECT * FROM group_files ORDER BY id").all();
const replies = () => sent.filter((x) => x.m === "sendMessage");

// ۱. تشخیص پرسش
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
ok("plain request gives search terms", eq(G.parseJozveRequest("جزوه مدار منطقی کسی داره؟"), ["مدار", "منطقی"]));
ok("colloquial request with zwnj and Persian digits", eq(G.parseJozveRequest("سلام بچه‌ها جزوه‌ی ریاضی ۲ رو کسی داره"), ["ریاضی", "2"]));
ok("exam-sample request is recognised", eq(G.parseJozveRequest("نمونه سوال فیزیک کسی داره؟"), ["فیزیک"]));
ok("Arabic ye/kaf normalised", eq(G.parseJozveRequest("جزوه مدار منطقي كسي داره؟"), ["مدار", "منطقی"]));
const notReq = ["جزوه رو فرستادم", "/jozve", "کلاس امروز هست؟", "", "جزوه " + "خیلی ".repeat(25) + "کسی داره؟"];
ok("statements, commands, unrelated and long messages are not requests", notReq.every((t) => G.parseJozveRequest(t) === null));
ok("request without a subject has no terms", eq(G.parseJozveRequest("جزوه کسی داره؟"), []));

// ۲. ثبت فایل گروه
sent.length = 0;
await doc(201, 3001, "Madar_Manteghi_S1.pdf", "جزوه مدار منطقی دکتر احمدی", "U1");
await doc(202, 3002, "riazi2.docx", "ریاضی ۲ فصل سوم", "U2", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
await hook({ message: { message_id: 3003, date: 1, chat: GROUP, from: { id: 203 }, caption: "مدار", photo: [{ file_id: "p" }] } });
await hook({ message: { message_id: 3004, date: 1, chat: GROUP, from: { id: 203 }, document: { file_name: "song.mp3", mime_type: "audio/mpeg" } } });
await hook({ message: { message_id: 3005, date: 1, chat: { id: -100777, type: "supergroup" }, from: { id: 203 }, document: { file_name: "madar.pdf", mime_type: "application/pdf" } } });
ok("pdf and docx in our group are indexed", files().length === 2 && files()[0].message_id === 3001 && files()[1].message_id === 3002);
ok("indexing sends nothing to the group", replies().length === 0);
await doc(201, 3001, "Madar_Manteghi_S1.pdf", "جزوه مدار منطقی دکتر احمدی", "U1");
ok("same message twice is indexed once", files().length === 2);

// ۳. پاسخ با لینک پست
sent.length = 0; await text(301, "جزوه مدار منطقی کسی داره؟", 4001);
let r = replies()[0];
ok("request gets a reply to the question", !!r && r.reply_to_message_id === 4001);
ok("reply links the group post", !!r && r.reply_markup.inline_keyboard[0][0].url === "https://t.me/c/555/3001");
ok("question message is kept", !sent.some((x) => x.m === "deleteMessage" && x.message_id === 4001));
sent.length = 0; await text(302, "جزوه‌های مدارهای منطقی کسی داره؟", 4002);
ok("plural forms still match", (replies()[0]?.reply_markup?.inline_keyboard || []).some((b) => b[0].url.endsWith("/3001")));

// ۴. تکراری: همان فایل دو بار فرستاده شده → یک نتیجه (جدیدتر)
await doc(204, 3010, "Madar_Manteghi_S1.pdf", "", "U1");
sent.length = 0; await text(303, "جزوه مدار منطقی کسی داره؟", 4003);
r = replies()[0];
ok("same file posted twice is listed once, newest", !!r && r.reply_markup.inline_keyboard.length === 1 && r.reply_markup.inline_keyboard[0][0].url.endsWith("/3010"));

// ۵. ضداسپم: همان کاربر در ۳۰ ثانیه
sent.length = 0; await text(303, "جزوه ریاضی کسی داره؟", 4004);
ok("second request within 30s from the same user is ignored", replies().length === 0);

// ۶. پیدا نشد: هیچ پیامی نمی‌ره
sent.length = 0; await text(304, "جزوه شیمی آلی کسی داره؟", 4005);
ok("not found: no reply in the group", replies().length === 0 && !sent.some((x) => x.m === "deleteMessage"));

// ۷. بدون موضوع: بی‌جواب
sent.length = 0; await text(305, "جزوه کسی داره؟", 4006);
ok("request without a subject gets no reply", replies().length === 0);

// ۸. فایل کانال جزوه هم پیدا می‌شه (لینک کانال عمومی)
sent.length = 0;
await hook({ channel_post: { message_id: 77, chat: { id: Number(CH), type: "channel" }, caption: "سیستم عامل | رضایی", document: { file_name: "os.pdf", file_size: 10 } } });
sent.length = 0; await text(306, "جزوه سیستم عامل رضایی کسی داره؟", 4007);
r = replies()[0];
ok("channel file is found with its public channel link", !!r && r.reply_markup.inline_keyboard.some((b) => b[0].url === "https://t.me/iautcloud/77"));

// ۹. /jozve_reindex فایل‌های قبلی کانال رو اضافه می‌کنه (تکراری‌ها نه)
raw.prepare("INSERT INTO exam_files (course, professor, title, file_name, file_size, channel_msg_id, created_utc) VALUES ('معماری کامپیوتر','کریمی','۱۴۰۲','',0,88,1)").run();
sent.length = 0;
await hook({ message: { message_id: 5, date: 1, chat: { id: 5, type: "private" }, from: { id: 5 }, text: "/jozve_reindex" } });
ok("owner reindex adds only the new channel file", replies().some((x) => x.text.includes("1 فایل")));
sent.length = 0; await text(307, "نمونه سوال معماری کامپیوتر کسی داره؟", 4008);
ok("reindexed exam file is found", replies()[0]?.reply_markup?.inline_keyboard?.[0]?.[0]?.url === "https://t.me/iautcloud/88");

// ۱۰. ساعت سکوت: فایل ثبت می‌شه، هیچ پیامی نمی‌ره
raw.exec("UPDATE settings SET value = '11-13' WHERE key = 'quiet'");
sent.length = 0;
await doc(208, 3020, "shabake.pdf", "جزوه شبکه", "U9");
await text(309, "جزوه شبکه کسی داره؟", 4009);
ok("quiet hours: file is indexed", files().some((f) => f.message_id === 3020));
ok("quiet hours: nothing is sent", sent.filter((x) => x.m !== "getMe").length === 0);
raw.exec("UPDATE settings SET value = '2-6' WHERE key = 'quiet'");

// ۱۱. ورود خروجی تلگرام دسکتاپ + فهرست بررسی دستی + برچسب درس/استاد
ok("numeric or generic file names are weak", ["12345.pdf", "IMG_2041.pdf", "scan 3.pdf", "CamScanner 10-12-2025.pdf", "فایل جدید.docx"].every(G.weakFileName));
ok("meaningful file names are not weak", !["مدار منطقی.pdf", "Madar_Manteghi_S1.pdf", "riazi2.docx"].some(G.weakFileName));
const dir = mkdtempSync(join(tmpdir(), "gimp-"));
const exp = { name: "g", type: "private_supergroup", id: 555, messages: [
  { id: 10, type: "message", date: "2025-10-01T10:00:00", date_unixtime: "1700000000", file: "(File not included)", file_name: "Fizik1.pdf", mime_type: "application/pdf", text: "جزوه فیزیک ۱" },
  { id: 11, type: "message", date_unixtime: "1700000001", file: "(File not included)", file_name: "v.mp4", mime_type: "video/mp4", media_type: "video_file", text: "" },
  { id: 12, type: "message", date_unixtime: "1700000002", text: [{ type: "plain", text: "سلام" }] },
  { id: 13, type: "message", date_unixtime: "1700000003", file: "(File not included)", file_name: "amar.pptx", mime_type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", text: [{ type: "bold", text: "آمار" }, " و احتمال"] },
  { id: 9, type: "message", date_unixtime: "1700000003", from_id: "user7", text: "جزوه معادلات استاد صالحی کسی داره؟" },
  { id: 14, type: "message", date_unixtime: "1700000004", from_id: "user8", reply_to_message_id: 9, file: "(File not included)", file_name: "1403125.pdf", mime_type: "application/pdf", text: "" },
  { id: 15, type: "message", date_unixtime: "1700000005", file: "(File not included)", file_name: "IMG_77.pdf", mime_type: "application/pdf", text: "" },
  { id: 16, type: "message", date_unixtime: "1700000006", file: "(File not included)", file_name: "tamrin.pdf", mime_type: "application/pdf", text: "" },
  { id: 17, type: "message", date_unixtime: "1700000007", file: "(File not included)", file_name: "CamScanner 12-28-2023 20.42.pdf", mime_type: "application/pdf", text: "✅جزوه شیمی عمومی استاد نوری" },
] };
writeFileSync(join(dir, "result.json"), JSON.stringify(exp));
const SCRIPT = WORKER + "scripts/import_group_export.mjs";
const run = spawnSync(process.execPath, [SCRIPT, join(dir, "result.json"), "--review", join(dir, "review.csv")], { encoding: "utf8" });
ok("import script succeeds", run.status === 0);
raw.exec(run.stdout); raw.exec(run.stdout);
const imported = raw.prepare("SELECT message_id, chat_id FROM group_files WHERE message_id BETWEEN 10 AND 17 ORDER BY message_id").all();
ok("import keeps only documents, with the -100 chat id", imported.length === 6 && imported[0].chat_id === "-100555" && imported[1].message_id === 13);
const csv = readFileSync(join(dir, "review.csv"), "utf8");
const csvIds = csv.split("\n").slice(1).filter(Boolean).map((l) => Number(l.split(",")[0].replace(/"/g, "")));
ok("review list holds only unclear names without a useful caption", JSON.stringify(csvIds) === "[14,15]");
ok("review list suggests the message the file replied to", csv.includes("جزوه معادلات استاد صالحی کسی داره؟"));
const runAll = spawnSync(process.execPath, [SCRIPT, join(dir, "result.json"), "--review", join(dir, "all.csv"), "--review-all"], { encoding: "utf8" });
const allIds = readFileSync(join(dir, "all.csv"), "utf8").split("\n").slice(1).filter(Boolean).map((l) => Number(l.split(",")[0].replace(/"/g, "")));
ok("--review-all adds caption-less files with clear names", runAll.status === 0 && JSON.stringify(allIds) === "[14,15,16]");
ok("review list has empty course and professor columns", csv.includes('"درس","استاد"') && csv.includes('"https://t.me/c/555/14"'));
sent.length = 0; await text(310, "جزوه آمار و احتمال کسی داره؟", 4010);
ok("imported file is found with its original post link", replies()[0]?.reply_markup?.inline_keyboard?.[0]?.[0]?.url === "https://t.me/c/555/13");
// برچسب دستی: ۱۴ = معادلات دیفرانسیل / دکتر صالحی، ۱۵ = بی‌ربط (-)، ۱۶ خالی
const filled = csv.split("\n").map((l) => {
  if (l.startsWith('"14"')) return l.replace(/,"",""$/, ',"معادلات دیفرانسیل","دکتر صالحی"');
  if (l.startsWith('"15"')) return l.replace(/,"",""$/, ',"-",""');
  return l;
}).join("\n");
writeFileSync(join(dir, "filled.csv"), filled);
const run2 = spawnSync(process.execPath, [SCRIPT, join(dir, "result.json"), "--labels", join(dir, "filled.csv")], { encoding: "utf8" });
ok("import with labels succeeds", run2.status === 0);
raw.exec(run2.stdout); raw.exec(run2.stdout);
const l14 = raw.prepare("SELECT course, professor FROM group_files WHERE message_id = 14").get();
ok("labelled file gets course and professor", l14 && l14.course === "معادلات دیفرانسیل" && l14.professor === "دکتر صالحی");
ok("file marked - is removed from the index", !raw.prepare("SELECT 1 FROM group_files WHERE message_id = 15").get());
ok("unlabelled row is untouched", raw.prepare("SELECT course FROM group_files WHERE message_id = 16").get()?.course === "");
sent.length = 0; await text(312, "جزوه معادلات دیفرانسیل صالحی کسی داره؟", 4012);
r = replies()[0];
ok("labelled file is found by course and professor, button shows them", r?.reply_markup?.inline_keyboard?.[0]?.[0]?.url === "https://t.me/c/555/14" && r.reply_markup.inline_keyboard[0][0].text === "معادلات دیفرانسیل — دکتر صالحی");

sent.length = 0; await text(313, "جزوه شیمی عمومی نوری کسی داره؟", 4013);
r = replies()[0];
ok("unclear file name with a caption: button shows the caption", r?.reply_markup?.inline_keyboard?.[0]?.[0]?.url === "https://t.me/c/555/17" && r.reply_markup.inline_keyboard[0][0].text.includes("شیمی عمومی استاد نوری"));

// کپشن نوشته‌شده توی فهرست جای کپشن اصلی؛ --drop-unlabeled ردیف بی‌کپشن/فقط‌اسم‌فایل رو حذف می‌کنه
writeFileSync(join(dir, "captions.csv"), 'message_id,نام فایل,کپشن,درس,استاد\n14,1403125.pdf,جزوه هندسه تحلیلی استاد کریمی,,\n16,tamrin.pdf,tamrin.pdf,,\n');
const run3 = spawnSync(process.execPath, [SCRIPT, join(dir, "result.json"), "--labels", join(dir, "captions.csv"), "--drop-unlabeled"], { encoding: "utf8" });
ok("import with written captions succeeds", run3.status === 0);
raw.exec(run3.stdout); raw.exec(run3.stdout);
ok("written caption replaces the export caption", raw.prepare("SELECT caption FROM group_files WHERE message_id = 14").get()?.caption === "جزوه هندسه تحلیلی استاد کریمی");
ok("--drop-unlabeled removes a row whose caption is only the file name", !raw.prepare("SELECT 1 FROM group_files WHERE message_id = 16").get());
ok("files not in the list are untouched", !!raw.prepare("SELECT 1 FROM group_files WHERE message_id = 17").get());
sent.length = 0; await text(314, "جزوه هندسه تحلیلی کریمی کسی داره؟", 4014);
r = replies()[0];
ok("file is found by the written caption, button shows it", r?.reply_markup?.inline_keyboard?.[0]?.[0]?.url === "https://t.me/c/555/14" && r.reply_markup.inline_keyboard[0][0].text.includes("هندسه تحلیلی استاد کریمی"));
sent.length = 0; await text(315, "جزوه معادلات دیفرانسیل صالحی کسی داره؟", 4015);
ok("old tokens of a re-labelled file are dropped", !replies().some((x) => JSON.stringify(x.reply_markup || {}).includes("/555/14")));

// عدد دقیق: «ریاضی ۱» فایل ریاضی ۲ با تاریخ 11-24 توی اسم رو جلو نمی‌ندازه
await G.indexFile(env, { source: "group", chat_id: "-100555", message_id: 501, file_name: "CamScanner 11-24-2024.pdf", caption: "جزوه ریاضی 2 استاد جلال حسن زاده", file_key: "k501", date_utc: 1 });
await G.indexFile(env, { source: "group", chat_id: "-100555", message_id: 500, file_name: "CamScanner 12-28-2023.pdf", caption: "جزوه ریاضی ۱ استاد حسن زاده", file_key: "k500", date_utc: 1 });
sent.length = 0; await text(316, "جزوه ریاضی ۱ حسن زاده کسی داره؟", 4016);
ok("single-digit course number matches exactly, not as a date prefix", replies()[0]?.reply_markup?.inline_keyboard?.[0]?.[0]?.url === "https://t.me/c/555/500");

// بولتن (برنامه کلاس، بولتن معارف/ساختمان) ثبت نمی‌شه، نه از گروه نه از خروجی
ok("isBulletin catches bulletins and class schedules", G.isBulletin("بولتن معارف۲.pdf", "") && G.isBulletin("alizadeh.pdf", "🔵 بولتن ساختمان علامه طباطبایی") && G.isBulletin("شنبه.pdf", "🔴برنامه کلاس‌های دانشکده فنی") && G.isBulletin("bultanons.pdf", "") && G.isBulletin("برنامه_کلاسهای_شنبه.pdf", ""));
ok("isBulletin leaves real notes alone", !G.isBulletin("جزوه ساختمان داده.pdf", "استاد جباری") && !G.isBulletin("مبانی برنامه سازی.pdf", ""));
const b0 = files().length;
await G.indexGroupMessage(env, { chat: { id: -100555 }, message_id: 600, date: 1, caption: "🔔بولتن دروس معارف ترم مهر", document: { file_name: "x.pdf", file_unique_id: "b600", mime_type: "application/pdf" } });
ok("bulletin posted in the group is not indexed", files().length === b0);
writeFileSync(join(dir, "bul.json"), JSON.stringify({ name: "g", type: "private_supergroup", id: 555, messages: [
  { id: 700, type: "message", date_unixtime: "1", file: "x", file_name: "بولتن معارف۲.pdf", mime_type: "application/pdf", text: "" },
  { id: 701, type: "message", date_unixtime: "1", file: "x", file_name: "جزوه گسسته.pdf", mime_type: "application/pdf", text: "" },
] }));
const runB = spawnSync(process.execPath, [SCRIPT, join(dir, "bul.json")], { encoding: "utf8" });
raw.exec(runB.stdout);
ok("import skips bulletins but keeps notes", runB.status === 0 && !raw.prepare("SELECT 1 FROM group_files WHERE message_id = 700").get() && !!raw.prepare("SELECT 1 FROM group_files WHERE message_id = 701").get());

// لیست دروس ارائه‌شده جزوه نیست؛ کپشن فقط دو خط اول؛ اسم فایل جلوتر از کپشن
ok("course-offering lists are skipped", G.isBulletin("لیست_دروس_ارائه_شده_گروه_کامپیوتر.pdf", "") && G.isBulletin("alizadeh_officiaal-Copy.pdf", "⭕ لیست دروس ارائه شده #عمومی_و_معارف") && G.isBulletin("x.pdf", "دروس تخصصی ارائه شده ترم بهمن") && G.isBulletin("Book1.xlsx", "دروس ارائه شده تا الان"));
ok("a note that mentions a course list is kept", !G.isBulletin("جزوه دروس عمومی.pdf", "") && !G.isBulletin("جزوه روش پژوهش و ارائه.pdf", ""));
ok("only the first two caption lines are searchable", !G.fileTokens({ file_name: "Alice_book.pdf", caption: "کتاب آلیس\nمقدمه\nفصل ۳: شبکه عصبی" }).includes("شبکه") && G.fileTokens({ file_name: "a.pdf", caption: "\nجزوه شبکه\nاستاد نوری" }).includes("نوری"));
await G.indexFile(env, { source: "group", chat_id: "-100555", message_id: 801, file_name: "intro.pdf", caption: "مقدمه\nمعرفی کتاب گراف", file_key: "k801", date_utc: 1 });
await G.indexFile(env, { source: "group", chat_id: "-100555", message_id: 800, file_name: "گراف جلسه اول.pdf", caption: "", file_key: "k800", date_utc: 1 });
sent.length = 0; await text(317, "جزوه گراف کسی داره؟", 4017);
ok("a match in the file name ranks above a match in the caption", replies()[0]?.reply_markup?.inline_keyboard?.[0]?.[0]?.url === "https://t.me/c/555/800");

// توضیح بلند کتاب (خط اول طولانی) جستجوپذیر نیست؛ «(1)» کپی دانلود شماره‌ی درس حساب نمی‌شه
ok("a long first caption line (book blurb) is not searchable", !G.fileTokens({ file_name: "Alice_book_volume_1.pdf", caption: "با توجه به فهرست مطالب، کتاب Alice's Adventures یک منبع جامع در زمینه یادگیری ماشین، شبکه‌های عصبی و مباحث ریاضی مرتبط است" }).includes("شبکه"));
ok("a short caption title is still searchable", G.fileTokens({ file_name: "a.pdf", caption: "جزوه شبکه استاد نوری" }).includes("شبکه"));
ok("download-copy suffix (1) is not a course number", !G.fileTokens({ file_name: "جزوه+ریاضی+2 (1).pdf", caption: "" }).includes("1") && G.fileTokens({ file_name: "ریاضی (1).pdf", caption: "" }).includes("ریاضی"));

// جدول مخفف و هم‌معنی: روی پرسش و فایل هر دو اجرا می‌شه
ok("OS in a request means سیستم عامل", eq(G.parseJozveRequest("جزوه OS کسی داره؟"), ["سیستم", "عامل"]));
ok("os2.pdf is indexed as سیستم عامل 2", eq(G.fileTokens({ file_name: "os2.pdf", caption: "" }), ["سیستم", "عامل", "2"]));
ok("ریاضیات گسسته and ساختمان‌های گسسته both mean گسسته", eq(G.tokensOf("ریاضیات گسسته"), ["گسسته"]) && eq(G.tokensOf("ساختمان‌های گسسته"), ["گسسته"]));
ok("داده ساختار and ساختار داده mean ساختمان داده", eq(G.tokensOf("داده‌ساختارها"), ["ساختمان", "داده"]) && eq(G.tokensOf("داده ساختار"), ["ساختمان", "داده"]) && eq(G.tokensOf("ساختارهای داده"), ["ساختمان", "داده"]));
ok("DS, database and AI aliases", eq(G.tokensOf("DS"), ["ساختمان", "داده"]) && eq(G.tokensOf("دیتابیس"), ["پایگاه", "داده"]) && eq(G.tokensOf("AI"), ["هوش", "مصنوعی"]));
ok("زبان ماشین no longer matches نظریه زبان و ماشین", !G.tokensOf("نظریه زبان‌ها و ماشین‌ها").includes("ماشین"));
ok("alias does not touch words that only start with it (ostad)", G.tokensOf("ostad").includes("ostad"));
ok("an alias does not make a file name look clear for its label", G.weakFileName("os2.pdf"));
await G.indexFile(env, { source: "group", chat_id: "-100555", message_id: 820, file_name: "سیستم عامل جلسه ۳.pdf", caption: "", file_key: "k820", date_utc: 1 });
sent.length = 0; await text(318, "جزوه OS کسی داره؟", 4018);
ok("a request for OS finds the سیستم عامل file", replies()[0]?.reply_markup?.inline_keyboard?.some((r) => r[0].url === "https://t.me/c/555/820"));

// فایل بی‌نشون (اسم نامفهوم، بی‌کپشن): پیام بعدی فرستنده، ریپلای به پرسش، یا /tag
const docAs = (uid, id, file_name, caption, key, extra = {}) =>
  hook({ message: { message_id: id, date: 1000, chat: GROUP, from: { id: uid }, caption, document: { file_name, mime_type: "application/pdf", file_unique_id: key }, ...extra } });
const textAt = (uid, t, id, date, extra = {}) => hook({ message: { message_id: id, date, chat: GROUP, from: { id: uid }, text: t, ...extra } });
const tokensFor = (mid) => raw.prepare("SELECT token FROM group_file_tokens WHERE file_id = (SELECT id FROM group_files WHERE chat_id = '-100555' AND message_id = ?) ORDER BY token").all(mid).map((r) => r.token);
const capOf = (mid) => raw.prepare("SELECT caption FROM group_files WHERE chat_id = '-100555' AND message_id = ?").get(mid)?.caption;
ok("unclear name + no caption needs a label; clear name does not", G.needsLabel("CamScanner 12-28-2023.pdf", "") && !G.needsLabel("مدار منطقی.pdf", "") && !G.needsLabel("IMG_1.pdf", "جزوه فیزیک"));
ok("hint text: filler words dropped, question/command/long text ignored", eq(G.hintTokens("اینم جزوه ریاضی"), ["ریاضی"]) && G.hintTokens("مرسی") === null && G.hintTokens("/week") === null && G.hintTokens("کی امتحان داریم؟") === null);
await docAs(401, 5001, "CamScanner 01-02-2025 10.11.pdf", "", "kp1");
sent.length = 0; await textAt(401, "اینم جزوه معادلات استاد رفعتی", 5002, 1060);
ok("sender's next text labels the unclear file", tokensFor(5001).includes("معادلات") && tokensFor(5001).includes("رفعتی") && capOf(5001) === "اینم جزوه معادلات استاد رفعتی");
ok("labelling is silent", replies().length === 0);
await docAs(402, 5003, "IMG_2231.pdf", "", "kp2");
await textAt(402, "جزوه زیست کسی داره؟", 5004, 1300); // بیشتر از ۳ دقیقه و پرسش
ok("text after 3 minutes or a request does not label the file", !tokensFor(5003).includes("زیست"));
await docAs(403, 5005, "1_2910290999.pdf", "", "kp3");
await textAt(403, "مرسی", 5006, 1010);
await textAt(403, "جزوه سیگنال", 5007, 1020);
ok("only the first text after the file counts", !tokensFor(5005).includes("سیگنال"));
await docAs(404, 5008, "scan 3.pdf", "", "kp4", { reply_to_message: { message_id: 4990, from: { id: 77 }, text: "جزوه مدار الکتریکی کسی داره؟" } });
ok("file sent as a reply to a request takes the request's words", tokensFor(5008).includes("الکتریکی"));
await docAs(405, 5009, "1_2910291111.pdf", "", "kp5");
sent.length = 0;
await hook({ message: { message_id: 5010, date: 1100, chat: GROUP, from: { id: 405 }, text: "/tag ریاضی ۱ حسن زاده", reply_to_message: { message_id: 5009, date: 1000, from: { id: 405 }, document: { file_name: "1_2910291111.pdf", mime_type: "application/pdf", file_unique_id: "kp5" } } } });
ok("/tag by the file's sender adds words and label", tokensFor(5009).includes("حسنزاده") && capOf(5009) === "ریاضی ۱ حسن زاده" && replies().some((r) => r.reply_to_message_id === 5009));
ok("/tag message is deleted", sent.some((x) => x.m === "deleteMessage" && x.message_id === 5010));
{
  const ackMsg = [...sent].reverse().find((x) => x.m === "sendMessage" && x.reply_to_message_id === 5009 && String(x.text).startsWith("🏷"));
  const row = raw.prepare("SELECT delete_at_utc AS d FROM metro_messages WHERE chat_id = -100555").all();
  const now = Math.floor(Date.now() / 1000);
  const short = row.filter((r) => r.d <= now + 600);
  ok("«ثبت شد» is queued for deletion in ~5 minutes", !!ackMsg && short.length === 1 && short[0].d >= now + 290 && short[0].d <= now + 310);
  const long = row.filter((r) => r.d > now + 600);
  ok("jozve answers in the group are queued for deletion after ~30 minutes", long.length >= 1 && long.every((r) => r.d >= now + 1790 && r.d <= now + 1810));
}
sent.length = 0;
await hook({ message: { message_id: 5011, date: 1200, chat: GROUP, from: { id: 499 }, text: "/tag تقلب", reply_to_message: { message_id: 5009, date: 1000, from: { id: 405 }, document: { file_name: "1_2910291111.pdf", mime_type: "application/pdf", file_unique_id: "kp5" } } } });
ok("/tag by someone else (not admin) is ignored", !tokensFor(5009).includes("تقلب") && replies().length === 0);
await hook({ message: { message_id: 5012, date: 1200, chat: GROUP, from: { id: 5 }, text: "/tag فیزیک ۲ استاد نوری", reply_to_message: { message_id: 4800, date: 900, from: { id: 406 }, document: { file_name: "old.pdf", mime_type: "application/pdf", file_unique_id: "kp6" } } } });
ok("/tag by admin on an unindexed file indexes and labels it", tokensFor(4800).includes("نوری"));
await hook({ message: { message_id: 5013, date: 1300, chat: GROUP, from: { id: 5 }, text: "/tag تمرین مدار الکتریکی مسعودی نیا", reply_to_message: { message_id: 4801, date: 900, from: { id: 407 }, document: { file_name: "madar Electeriki.pdf", mime_type: "application/pdf", file_unique_id: "kp7" } } } });
{
  sent.length = 0;
  await hook({ message: { message_id: 5014, date: 1400, chat: GROUP, from: { id: 408 }, text: "جزوه مسعودی نیا کسی داره؟" } });
  const btns = JSON.stringify(sent.filter((x) => x.m === "sendMessage").map((x) => x.reply_markup || ""));
  ok("/tag label is the button text even when the file name is readable Finglish", btns.includes("تمرین مدار الکتریکی مسعودی نیا") && !btns.includes("madar Electeriki"));
}

// تگ اشتباه: /tag دوباره جای قبلی رو می‌گیره؛ /untag فایل رو از جزوه‌ها درمیاره
{
  const f5009 = { message_id: 5009, date: 1000, from: { id: 405 }, document: { file_name: "1_2910291111.pdf", mime_type: "application/pdf", file_unique_id: "kp5" } };
  const f4801 = { message_id: 4801, date: 900, from: { id: 407 }, caption: "مدار", document: { file_name: "madar Electeriki.pdf", mime_type: "application/pdf", file_unique_id: "kp7" } };
  sent.length = 0;
  await hook({ message: { message_id: 5020, date: 1500, chat: GROUP, from: { id: 5 }, text: "/tag فیزیک ۱ کریمی", reply_to_message: f5009 } });
  ok("re-tag replaces the old tag words and label", tokensFor(5009).includes("کریمی") && !tokensFor(5009).includes("حسنزاده") && !tokensFor(5009).includes("ریاضی") && capOf(5009) === "فیزیک ۱ کریمی");
  await hook({ message: { message_id: 5021, date: 1500, chat: GROUP, from: { id: 5 }, text: "/tag تمرین مدار مسعودی نیا", reply_to_message: f4801 } });
  ok("re-tag keeps the file-name and original-caption words, drops the old tag's", tokensFor(4801).includes("madar") && tokensFor(4801).includes("مدار") && tokensFor(4801).includes("مسعودینیا") && !tokensFor(4801).includes("الکتریکی"));
  sent.length = 0;
  await hook({ message: { message_id: 5022, date: 1500, chat: GROUP, from: { id: 499 }, text: "/untag", reply_to_message: f5009 } });
  ok("/untag by someone else (not admin) is ignored", capOf(5009) === "فیزیک ۱ کریمی" && replies().length === 0);
  raw.prepare("DELETE FROM user_cooldowns WHERE user_id = 405").run(); // کول‌داون ۳۰ ثانیه‌ای /tag قبلی همین کاربر
  await hook({ message: { message_id: 5023, date: 1500, chat: GROUP, from: { id: 405 }, text: "/untag", reply_to_message: f5009 } });
  ok("/untag by the file's sender removes the file and its words", capOf(5009) === undefined && tokensFor(5009).length === 0 && replies().some((r) => /حذف شد/.test(r.text)));
  const left = raw.prepare("SELECT COUNT(*) AS n FROM group_file_tokens t LEFT JOIN group_files f ON f.id = t.file_id WHERE f.id IS NULL").get().n;
  ok("/untag leaves no orphan tokens", left === 0);
  ok("/untag message is deleted and its ack auto-deletes", sent.some((x) => x.m === "deleteMessage" && x.message_id === 5023)
    && raw.prepare("SELECT COUNT(*) AS n FROM metro_messages").get().n > 0);
  sent.length = 0;
  await hook({ message: { message_id: 5024, date: 1500, chat: GROUP, from: { id: 5 }, text: "/untag", reply_to_message: f5009 } });
  ok("/untag on a file that's not indexed says so", replies().some((r) => /ثبت نشده/.test(r.text)));
  sent.length = 0;
  await hook({ message: { message_id: 5025, date: 1600, chat: GROUP, from: { id: 408 }, text: "جزوه حسن زاده کسی داره؟" } });
  ok("search no longer finds the removed file", !JSON.stringify(replies()).includes("5009"));
}

// /tag خالی (یا فقط «جزوه»): راهنمای ساده زیر خود فایل، که ۱۰ دقیقه بعد پاک می‌شه؛ فایل دست نمی‌خوره
{
  const f = { message_id: 4801, date: 900, from: { id: 407 }, caption: "مدار", document: { file_name: "madar Electeriki.pdf", mime_type: "application/pdf", file_unique_id: "kp7" } };
  const before = tokensFor(4801).join(",");
  sent.length = 0; raw.prepare("DELETE FROM metro_messages").run();
  await hook({ message: { message_id: 5030, date: 1700, chat: GROUP, from: { id: 5 }, text: "/tag", reply_to_message: f } });
  ok("empty /tag by an admin who didn't send the file: no help", replies().length === 0);
  sent.length = 0;
  await hook({ message: { message_id: 5033, date: 1700, chat: GROUP, from: { id: 407 }, text: "/tag", reply_to_message: f } });
  const help = replies()[0];
  ok("empty /tag: friendly help under the file, with an example and /untag", !!help && help.reply_to_message_id === 4801 && /\/tag ریاضی/.test(help.text) && /\/untag/.test(help.text) && tokensFor(4801).join(",") === before);
  { const h = raw.prepare("SELECT delete_at_utc AS d FROM metro_messages").all(); const now = Math.floor(Date.now() / 1000);
  ok("empty /tag help is auto-deleted after ~10 minutes", h.length === 1 && h[0].d >= now + 590 && h[0].d <= now + 610); }
  sent.length = 0; raw.prepare("DELETE FROM user_cooldowns").run();
  await hook({ message: { message_id: 5031, date: 1800, chat: GROUP, from: { id: 407 }, text: "/tag جزوه", reply_to_message: f } });
  ok("/tag with only «جزوه» also gets the help", replies().length === 1 && replies()[0].text === G.TAG_HELP);
  sent.length = 0;
  await hook({ message: { message_id: 5032, date: 1700, chat: GROUP, from: { id: 498 }, text: "/tag", reply_to_message: f } });
  ok("empty /tag by someone else: no reply", replies().length === 0);
}

// روشن/خاموش ربات جزوه (فقط مالک)
const PRIV = (uid) => ({ id: uid, type: "private" });
const cbq = (uid, data) => hook({ callback_query: { id: "c" + data + uid, from: { id: uid }, data, message: { message_id: 9100, chat: PRIV(uid) } } });
const jozveSetting = () => raw.prepare("SELECT value FROM settings WHERE key = 'jozve_group_on'").get()?.value;
sent.length = 0;
await hook({ message: { message_id: 9001, date: 2000, chat: PRIV(5), from: { id: 5 }, text: "/jozve_bot" } });
ok("/jozve_bot shows owner a panel with a toggle button", sent.some((x) => x.m === "sendMessage" && /روشن/.test(x.text || "") && JSON.stringify(x.reply_markup || {}).includes("jt:0")));
await cbq(5, "jt:0");
ok("owner button turns it off", jozveSetting() === "0" && sent.some((x) => x.m === "editMessageText" && /خاموش/.test(x.text || "")));
sent.length = 0;
await textAt(501, "جزوه مدار منطقی کسی داره؟", 9002, 2100);
ok("off: no reply to a jozve request", replies().length === 0);
await docAs(502, 9003, "CamScanner 05-05-2025.pdf", "", "kt1");
ok("off: new group files are still indexed silently", capOf(9003) !== undefined);
await textAt(502, "جزوه ریاضی ۲", 9004, 1010);
ok("off: next text does not label the file", !tokensFor(9003).includes("ریاضی"));
const admRow = raw.prepare("SELECT user_id FROM admins LIMIT 1").get();
if (admRow && String(admRow.user_id) !== "5") {
  await cbq(Number(admRow.user_id), "jt:1");
  ok("non-owner admin cannot toggle", jozveSetting() === "0");
}
await cbq(5, "jt:1");
sent.length = 0;
await textAt(503, "جزوه مدار منطقی کسی داره؟", 9005, 2200);
ok("on again: replies to the request", jozveSetting() === "1" && replies().length === 1);
// /tag ضداسپم نداره: فرستنده می‌تونه پشت هم اصلاحش کنه
{
  const f = { message_id: 4901, date: 900, from: { id: 610 }, document: { file_name: "x1.pdf", mime_type: "application/pdf", file_unique_id: "kq1" } };
  sent.length = 0;
  await hook({ message: { message_id: 9010, date: 2400, chat: GROUP, from: { id: 610 }, text: "/tag ریاضی ۱", reply_to_message: f } });
  await hook({ message: { message_id: 9011, date: 2401, chat: GROUP, from: { id: 610 }, text: "/tag ریاضی ۲ استاد نوری", reply_to_message: f } });
  ok("two quick /tag by the sender both apply (no cooldown)", replies().filter((r) => /ثبت شد/.test(r.text)).length === 2 && capOf(4901) === "ریاضی ۲ استاد نوری");
}
// ضداسپم فقط بعد از جواب واقعی: پرسش بی‌نتیجه، امتحان دوباره‌ی فوری رو نمی‌سوزونه
raw.prepare("DELETE FROM user_cooldowns").run();
sent.length = 0;
await textAt(504, "جزوه زبان باستانی سومری کسی داره؟", 9006, 2300);
ok("no-result request: silent", replies().length === 0);
await textAt(504, "جزوه مدار منطقی کسی داره؟", 9007, 2301);
ok("immediate retry after a no-result request is still answered (cooldown not burnt)", replies().length === 1);
sent.length = 0;
await textAt(504, "جزوه مدار منطقی کسی داره؟", 9008, 2302);
ok("after a real answer, the 30s cooldown applies", replies().length === 0);

// ۱۲. پیام‌های قبلی گروه بی‌تغییر: دستور /week هنوز کار می‌کنه
sent.length = 0; await text(311, "زوج یا فرد؟", 4011);
ok("parity question still answered", replies().some((x) => /هفته/.test(x.text || "")));

// ۱۳. رتبه‌بندی دقیق (DB جدا): فیزیک عمومی ۲ = فیزیک ۲، آز درس جدا، چارت جزوه نیست، نمونه‌سوال برای «نمونه سوال»، دکمه‌ی هم‌اسم یکی
{
  const r2 = new DatabaseSync(":memory:"); r2.exec(schema);
  const w2 = (sql) => { const make = (a) => ({ first: async () => r2.prepare(sql).get(...a) ?? null, all: async () => ({ results: r2.prepare(sql).all(...a) }), run: async () => { const r = r2.prepare(sql).run(...a); return { meta: { changes: Number(r.changes) } }; } }); return { ...make([]), bind: (...a) => make(a) }; };
  const e2 = { DB: { prepare: w2 } };
  let m = 100;
  const add = (file_name, caption = "", file_key = "") => G.indexFile(e2, { source: "group", chat_id: "-100777", message_id: ++m, file_name, caption, file_key: file_key || `k${m}`, date_utc: 1 });
  await add("گزارش کار آزمایشگاه فیزیک 2.docx");
  await add("فیزیک هالیدی-جلد 2.pdf");
  await add("physics2.pdf", "جزوه فیزیک ۲- طالب زاده");
  await add("دستور کار آز فیزیک۲ .pdf");
  await add("Software-Chart.pdf", "چارت مهندسی نرم افزار");
  await add("DS.pdf", "جزوه ساختمان داده استاد جباری");
  await add("DS-Final.pdf", "جزوه ساختمان داده استاد جباری");
  await add("نمونه سوال ساختمان داده.pdf");
  const names = async (q) => (await G.searchFiles(e2, G.parseJozveRequest(q), G.requestKind(q))).map((r) => r.file_name);
  const f2 = await names("جزوه فیزیک ۲ کسی داره؟");
  ok("فیزیک ۲: lecture notes first, no lab files", f2[0] === "physics2.pdf" && !f2.some((n) => /آز|آزمایشگاه/.test(n)));
  ok("فیزیک عمومی ۲ is the same course as فیزیک ۲", eq(await names("جزوه فیزیک عمومی ۲ کسی داره؟"), f2));
  const lab = await names("جزوه آز فیزیک ۲ کسی داره؟");
  ok("آز فیزیک ۲ finds only the lab files", lab.length === 2 && lab.every((n) => /آز|آزمایشگاه/.test(n)));
  ok("آزمایشگاه فیزیک ۲ is the same as آز", eq((await names("جزوه آزمایشگاه فیزیک ۲ کسی داره؟")).sort(), lab.slice().sort()));
  ok("آز ساختمان داده with no lab file → nothing (not the course notes)", (await names("جزوه آز سیستم عامل کسی داره؟")).length === 0 && (await names("جزوه آزمایشگاه ساختمان داده کسی داره؟")).length === 0);
  await add("برنامه_آزمایشگاه‌ها_نرم_افزار_مهر.pdf");
  ok("a lab timetable is not a lab jozve", (await names("جزوه آزمایشگاه مهندسی نرم افزار کسی داره؟")).length === 0);
  ok("از without madda is a preposition, not a lab", eq(G.parseJozveRequest("کسی جزوه از فیزیک ۲ داره؟"), ["فیزیک", "2"]));
  ok("a course chart is not a jozve", (await names("جزوه مهندسی نرم افزار کسی داره؟")).length === 0);
  const ds = await names("جزوه ساختمان داده کسی داره؟");
  ok("same button label shown once, notes before exam samples", ds.length === 2 && ds[1] === "نمونه سوال ساختمان داده.pdf");
  ok("نمونه سوال puts exam samples first", (await names("نمونه سوال ساختمان داده کسی داره؟"))[0] === "نمونه سوال ساختمان داده.pdf");
  ok("مدارهای واسط / ریزپردازنده و زبان اسمبلی / سیگنال‌ها و سیستم‌ها canonical", eq(G.tokensOf("ریزپردازنده و زبان اسمبلی"), G.tokensOf("میکرو")) && eq(G.tokensOf("سیگنال‌ها و سیستم‌ها"), ["سیگنال"]) && eq(G.tokensOf("هوش مصنوعی و سیستم‌های خبره"), G.tokensOf("AI")));
  ok("زبان فارسی = فارسی, اقتصاد مهندسی = اقتصاد", eq(G.tokensOf("زبان فارسی"), ["فارسی"]) && eq(G.tokensOf("اقتصاد مهندسی"), ["اقتصاد"]));
  ok("official curriculum names match everyday names", [
    ["برنامه‌سازی پیشرفته", "برنامه نویسی پیشرفته"], ["مدارهای الکتریکی و الکترونیکی", "مدار الکتریکی"],
    ["داده‌کاوی", "data mining"], ["شبکه‌های کامپیوتری", "شبکه"], ["طراحی سیستم‌های دیجیتال", "سیستم دیجیتال"],
    ["آمار و احتمال مهندسی", "آمار"], ["مبانی کامپیوتر و برنامه‌سازی", "مبانی برنامه نویسی"],
  ].every(([x, y]) => eq(G.tokensOf(x), G.tokensOf(y))));
  ok("آز سخت افزار is the hardware lab", eq(G.parseJozveRequest("جزوه آز سخت افزار کسی داره؟"), ["ازمایشگاه", "سخت", "افزار"]));
  ok("riazi1 / fizik2 file names map to the Persian course", eq(G.tokensOf("riazi1 fizik2"), ["ریاضی", "1", "فیزیک", "2"]));

  // کتاب و تمرین: درخواست خودشون، کلمه‌ی نوع جستجو نمی‌شه، همون نوع اول میاد
  await add("کتاب مدار الکتریکی نیلسون.pdf");
  await add("جزوه مدار الکتریکی.pdf");
  await add("madar Electeriki.pdf", "تمرین مدار الکتریکی استاد مسعودی نیا");
  ok("کتاب/تمرین/پایان ترم are requests; kind words are not search terms",
    eq(G.parseJozveRequest("کتاب مدار الکتریکی کسی داره؟"), ["مدار", "الکتریکی"]) && G.requestKind("کتاب مدار الکتریکی کسی داره؟") === "book"
    && eq(G.parseJozveRequest("تمرینای مدار الکتریکی رو کسی داره؟"), ["مدار", "الکتریکی"]) && G.requestKind("تمرین مدار کسی داره؟") === "exercise"
    && eq(G.parseJozveRequest("کسی پایان ترم ریاضی ۱ رو داره؟"), ["ریاضی", "1"]) && G.requestKind("کسی پایان ترم ریاضی ۱ رو داره؟") === "exam"
    && G.requestKind("جزوه و کتاب مدار کسی داره؟") === "jozve");
  ok("chat about exams/books is not a search", G.parseJozveRequest("کی امتحان داریم؟") === null && G.parseJozveRequest("کتاب خوندی؟ خوب بود") === null && G.parseJozveRequest("امتحان ریاضی چطور بود؟") === null);
  await add("حل المسائل مدار الکتریکی نیلسون.pdf");
  ok("کتاب request puts the book first", (await names("کتاب مدار الکتریکی کسی داره؟"))[0] === "کتاب مدار الکتریکی نیلسون.pdf");
  const ex = await G.searchFiles(e2, G.parseJozveRequest("تمرین مدار الکتریکی کسی داره؟"), "exercise");
  ok("تمرین request puts exercise files first (the tagged Finglish file is among them)", G.matchesKind(ex[0], "exercise") && G.matchesKind(ex[1], "exercise") && ex.slice(0, 2).some((r) => r.file_name === "madar Electeriki.pdf"));
  ok("جزوه request still puts notes first", (await names("جزوه مدار الکتریکی کسی داره؟"))[0] === "جزوه مدار الکتریکی.pdf");
  const dsBook = await G.searchFiles(e2, G.parseJozveRequest("کتاب ساختمان داده کسی داره؟"), "book");
  ok("no book for the course: notes still shown, and they don't count as a book", dsBook.length > 0 && !dsBook.some((r) => G.matchesKind(r, "book")));
}

// ۱۴. کتاب پیدا نشد: بی‌صدا (جزوه جای کتاب نشون داده نمی‌شه)
await docAs(700, 7000, "جزوه ساختمان داده.pdf", "", "ds7000");
sent.length = 0; await text(701, "کتاب ساختمان داده کسی داره؟", 7001);
ok("book asked but none for the course: no reply", replies().length === 0);
sent.length = 0; await text(709, "جزوه ساختمان داده کسی داره؟", 7009);
ok("same course as جزوه still answers", replies().length === 1);
sent.length = 0; await text(710, "کسی پایان ترم ساختمان داده رو داره؟", 7010);
ok("exam asked but only notes for the course: no reply", replies().length === 0);

// ۱۵. عکس نمونه سوال: فقط عکسی که جواب یه درخواسته (یا کپشنش نوع فایل رو می‌گه) ثبت می‌شه
{
  const photo = (uid, id, extra = {}) => hook({ message: { message_id: id, date: 1500, chat: GROUP, from: { id: uid }, photo: [{ file_unique_id: `s${id}` }, { file_unique_id: `p${id}` }], ...extra } });
  const req = { message_id: 7100, date: 1490, chat: GROUP, from: { id: 702 }, text: "کسی پایان ترم شیمی استاد کریمی رو داره؟" };
  await photo(703, 7101, { reply_to_message: req });
  await photo(703, 7102, { reply_to_message: req, media_group_id: "al1" });
  await photo(704, 7103);
  await photo(704, 7104, { reply_to_message: { message_id: 7090, date: 1, chat: GROUP, from: { id: 705 }, text: "ببینید چه باحاله" } });
  await photo(704, 7105, { caption: "نمونه سوال میان ترم ریاضی ۲ حسینی" });
  ok("photo replying to a request is indexed with the request's words", tokensFor(7101).includes("شیمی") && tokensFor(7101).includes("کریمی") && /شیمی/.test(capOf(7101) || ""));
  ok("plain photo or photo replying to chat is not indexed", capOf(7103) === undefined && capOf(7104) === undefined);
  ok("photo whose caption says نمونه سوال is indexed", tokensFor(7105).includes("ریاضی"));
  sent.length = 0; await text(706, "نمونه سوال شیمی کریمی کسی داره؟", 7106);
  const kb = replies()[0] && replies()[0].reply_markup.inline_keyboard;
  ok("exam request finds the photo; album photos give one button", !!kb && kb.length === 1 && /7101|7102/.test(kb[0][0].url) && /^این‌ها پیدا شد/.test(replies()[0].text));
  sent.length = 0;
  await hook({ message: { message_id: 7107, date: 1600, chat: GROUP, from: { id: 5 }, text: "/tag پایان ترم فیزیک ۱ نوری", reply_to_message: { message_id: 7103, date: 1500, chat: GROUP, from: { id: 704 }, photo: [{ file_unique_id: "p7103" }] } } });
  ok("/tag works on a photo too", tokensFor(7103).includes("نوری"));
}

console.log(fails ? `FAILED ${fails}` : "ALL PASSED"); process.exit(fails ? 1 : 0);
