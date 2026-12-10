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


const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// «نظریه ماشین» همون «نظریه زبان و ماشین‌ها»ست؛ غلط تایپی/اسم کوچیک استاد که توی هیچ فایلی نیست جستجو رو خراب نمی‌کنه
await doc(7, 11, "جزوه نظریه زبان استاد دشتی.pdf", "", "k1");
await doc(7, 12, "__نظریه زبان و ماشین ها دشتی_.pdf", "", "k2");
await doc(7, 13, "مدار منطقی.pdf", "", "k3");
ok("alias نظریه ماشین", eq(G.tokensOf("نظریه ماشین"), ["نظریه", "زبان"]));
sent.length = 0;
await text(8, "سلام \n\n\nکسی جزوه نظریه ماشین فاطمه دشتی رو داره دوشتان؟", 50);
const r1 = replies().find((x) => x.reply_to_message_id === 50);
ok("member request with typo + first name answered", !!r1 && r1.reply_markup.inline_keyboard.length >= 1);
const rows = await G.searchFiles(env, ["نظریه", "زبان", "فاطمه", "دشتی", "دوشتان"]);
ok("search drops zero-hit non-course words", rows.length >= 1 && rows.every((r) => /نظریه/.test(r.file_name)));
// کلمه‌ی درس بی‌فایل حذف نمی‌شه (جزوه مدار الکتریکی نباید مدار منطقی بیاره)
const r2 = await G.searchFiles(env, ["مدار", "الکتریکی"]);
await doc(7, 14, "سوالات_امتحان_پایانترم_نظریه_زبان_فاطمه_دشتی.PDF", "", "k4");
const r3 = await G.searchFiles(env, ["نظریه", "زبان", "فاطمه", "دشتی"]);
ok("first-name match does not hide other prof files", r3.length >= 2);
ok("missing course word still required", r2.length === 0);
sent.length = 0;
await text(8, "کسی جزوه پایگاه داده داره؟", 51);
ok("no file = silent", !replies().some((x) => x.reply_to_message_id === 51));
// گپ «به نظرتون امتحانات هم مجازی میشه یا نه» (۱۰ آذر ۱۴۰۵): نه گروه جواب می‌ده نه پیوی؛ «نه» به «نهفته/نهم» نمی‌خوره
await doc(7, 15, "سیستم نهفته.pdf", "کلاس مجازی", "k5");
await doc(7, 16, "هفته پنجم جلسه نهم.pdf", "", "k6");
const chat = "به نظرتون امتحانات هم مجازی میشه یا نه";
ok("نه/نظرتون are not search words", !G.dmSearchTerms(chat).includes("نه") && !G.dmSearchTerms(chat).includes("نظرتون"));
ok("kind word + «میشه» alone is not a group request", G.parseJozveRequest(chat + "؟") === null && G.parseJozveRequest(chat) === null);
ok("DM chat line gets no file buttons", (await G.dmSearchRows(env, chat)) === null);
ok("DM: unknown word + non-course word = no result", (await G.searchFiles(env, ["نظرتون", "مجازی"])).length === 0);
ok("«میشه جزوه X بفرستید» still a request", eq(G.parseJozveRequest("میشه جزوه نظریه زبان رو بفرستید؟"), ["نظریه", "زبان"]));
ok("«امتحان X کسی داره» still a request", !!G.parseJozveRequest("نمونه سوال امتحان نظریه زبان کسی داره؟"));
// اسکن خروجی گروه (۱۰ آذر ۱۴۰۵): گپ درباره‌ی جزوه/امتحان درخواست نیست؛ درخواست‌های واقعی می‌مونن
const chatLines = [
  "امتحان از جزوه میاد؟", "سؤالاش از جزوه بود؟ نمره داده؟ ارفاق میکنه؟", "آیین زندگی هم جزو‌معارفه؟", "دفاع مقدس جزو معارف میشه؟",
  "دانش خانواده چرا نمیتونم بردارم ؟ میگه جزو‌ گیرندگان نیست", "هر کسی نمیتونه برداره باید جزو ۲ درصد دانشمند باشی",
  "من جزوه ریاضی یک خوب دارم خواستی میفرستم", "جزوه ریاضی عمومی ۲ سعید زوارقی کسی خواست پیام بده",
  "کسی الان امتحان دانش خانواده داره؟", "امتحان زبان پیش کی هست؟", "کسی فردا امتحان طراحی الگوریم با جلیل جباری داره؟",
  "کسی تایم امتحان دیفرانسیل رو میدونه؟", "برنامه میانترم رو کسی داره؟", "۵ امتحان دارم", "باغمیشه جزوه میده؟",
  "دوستان میانترم مدار تو طباطبایی هست؟", "امار چون جزوش انقدر زیاد میشه فک کنم تابستون حجمش کمتر باشه",
  "کسی می‌دونه پایان ترم زبان مجازیه یا حضوری؟",
];
const leaked = chatLines.filter((t) => { const r = G.parseJozveRequest(t); return r && r.length; });
ok("chat about notes/exams is not a request: " + leaked.join(" | "), leaked.length === 0);
const asks = {
  "کسی جزوه ریاضی ۲ استاد رفعتی رو داره؟": ["ریاضی", "2", "رفعتی"],
  "کسی پایان ترم ریاضی ۱ رو داره؟": ["ریاضی", "1"],
  "سلام کسی جزوه ریاضی یک استاد بالاسید قصیر رو داره؟": ["ریاضی", "1", "بالاسید", "قصیر"],
  "کسی جزو ریاضی پیش داره؟": ["ریاضی", "پیش"],
  "سوالات دیفرانسیل میان ترم نادر رفعتی رو دارین؟ و امتحانش چطور سوال میده؟": ["دیفرانسیل", "نادر", "رفعتی"],
  "واسه داده ساختار جباری جزوه ندارین؟": ["ساختمان", "داده", "جباری"],
  "صادق فرهی تاریخ تمدن کیمین جزوسه وار ؟": null,
  "کسی سوالات پایانترم مدار منطقی ترم های قبل استاد برهانی رو داره؟": ["مدار", "منطقی", "برهانی"],
  "سلام کسی جزوه آمار  چرندابی رو داره ؟": ["امار", "چرندابی"],
};
const bad = Object.entries(asks).filter(([t, want]) => { const r = G.parseJozveRequest(t); return !r || !r.length || (want && !eq(r, want)); });
ok("real requests still parsed: " + bad.map(([t]) => t + " => " + JSON.stringify(G.parseJozveRequest(t))).join(" | "), bad.length === 0);
ok("generic-only request has no search words", eq(G.parseJozveRequest("جزوه کامل رو دارین؟"), []) && eq(G.parseJozveRequest("شما نمونه سوالات ترم قبل رو دارین ؟"), []));
ok("ریاضی یک = ریاضی 1 in file names too", G.tokensOf("جزوه ریاضی عمومی یک.pdf").includes("1"));
sent.length = 0;
await text(8, chat + "؟", 52);
ok("group: chat question gets no reply", !replies().some((x) => x.reply_to_message_id === 52));
// اسم استاد (۱۰ آذر ۱۴۰۵): استاد خواسته‌شده نیست = بی‌صدا؛ «محمد نژاد» = «محمدنژاد»؛ اسم کوچیک نتیجه رو خالی نمی‌کنه
ok("split surname joins", eq(G.tokensOf("اندیشه ۱ محمد نژاد"), G.tokensOf("اندیشه ۱ محمدنژاد")) && eq(G.tokensOf("حسن‌زاده"), G.tokensOf("حسن زاده")));
await doc(7, 21, "جزوه ریاضی 2 دستمالچی.pdf", "", "p1");
await doc(7, 22, "دیفرانسیل رفعتی.pdf", "", "p2");
await doc(7, 23, "اندیشه 1 محمد نژاد.pdf", "", "p3");
await doc(7, 24, "ریاضی 2 کیمیا طاهری.pdf", "", "p4");
sent.length = 0;
await text(8, "جزوه ریاضی ۲ استاد رفعتی رو کسی داره؟", 60);
ok("asked prof with no file of that course = silent", !replies().some((x) => x.reply_to_message_id === 60));
await text(9, "کسی جزوه ریاضی ۲ جلال حسن زاده رو داره؟", 61);
ok("unknown prof name = silent, not another prof", !replies().some((x) => x.reply_to_message_id === 61));
await text(10, "کسی جزوه اندیشه ۱ رضا محمدنژاد رو داره؟", 62);
const r62 = replies().find((x) => x.reply_to_message_id === 62);
ok("first name + joined surname finds split-name file", !!r62 && r62.reply_markup.inline_keyboard.length === 1 && /اندیشه/.test(r62.reply_markup.inline_keyboard[0][0].text));
await text(11, "کسی جزوه ریاضی ۲ رو داره؟", 63);
ok("course only still answers", replies().some((x) => x.reply_to_message_id === 63));
ok("profTerms after استاد", eq([...G.profTerms("جزوه ریاضی ۲ استاد جلال حسن زاده")], ["جلال", "حسنزاده"]));
if (fails) { console.log("FAILED", fails); process.exit(1); } else console.log("ALL PASSED");
