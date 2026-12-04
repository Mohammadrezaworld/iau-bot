// جمعه از ۱۸ به بعد /week و «زوج یا فرد؟» هفته‌ی پیش رو رو می‌گن؛ نوار پیشرفت ترم
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath as __ftp } from "node:url";
const WORKER = __ftp(new URL("..", import.meta.url));
const worker = (await import(WORKER + "src/index.js")).default;
const { webhookSecret } = await import(WORKER + "src/telegram.js");
const { isParityQuestion, asksTomorrow } = await import(WORKER + "src/public.js");
const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(WORKER + "schema.sql", "utf8"));
const db = { prepare(sql) { const st = raw.prepare(sql); return { bind: (...a) => ({ first: async () => st.get(...a) ?? null, all: async () => ({ results: st.all(...a) }), run: async () => { st.run(...a); return { meta: { changes: 1 } }; } }), first: async () => st.get() ?? null, all: async () => ({ results: st.all() }), run: async () => { st.run(); return {}; } }; } };
const sent = []; let mid = 1500;
globalThis.fetch = async (u, o) => {
  const m = String(u).split("/").pop(); const b = o && o.body ? JSON.parse(o.body) : {};
  const id = ++mid; sent.push({ m, ...b, _id: id });
  return Response.json({ ok: true, result: m === "setMessageReaction" ? true : { message_id: id } });
};
const env = { TELEGRAM_BOT_TOKEN: "1:T", OWNER_ID: "5", DB: db };
const secret = await webhookSecret(env);
const hook = (u) => worker.fetch(new Request("https://x/tg-webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(u) }), env);
raw.exec("INSERT INTO settings (key,value) VALUES ('group_id','-100555')");
let fails = 0; const ok = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
// ساعت تهران = UTC+3:30
const at = (y, mo, d, h, mi) => { Date.now = () => Date.UTC(y, mo - 1, d, h - 3, mi - 30); };
let uid = 300; let msgId = 7000;
const ask = async (text) => { sent.length = 0; uid++; await hook({ message: { message_id: ++msgId, chat: { id: -100555, type: "supergroup" }, from: { id: uid }, text } }); return sent.find((x) => x.m === "sendMessage" && String(x.chat_id) === "-100555"); };


const { buildAnswer } = await import(WORKER + "src/public.js");
const { weekAheadNow, termProgress } = await import(WORKER + "src/calendar.js");
// ترم از ۱۲ سپتامبر ۲۰۲۶؛ هفته‌ی ۶ = ۱۷ تا ۲۳ اکتبر (جمعه ۲۳ اکتبر)
ok("weekAheadNow: Fri 17:59 Tehran is still this week", !weekAheadNow(Date.UTC(2026, 9, 23, 14, 29)));
ok("weekAheadNow: Fri 18:00 Tehran is the week ahead", weekAheadNow(Date.UTC(2026, 9, 23, 14, 30)));
ok("weekAheadNow: Thu 22:00 Tehran stays this week (Thursday classes)", !weekAheadNow(Date.UTC(2026, 9, 22, 18, 30)));
ok("weekAheadNow: Sat 00:30 Tehran is a normal day", !weekAheadNow(Date.UTC(2026, 9, 23, 21, 0)));

at(2026, 10, 22, 22, 0); // پنجشنبه ۲۲:۰۰
const thu = await ask("/week");
ok("Thu 22:00 /week answers the current week (week ۶)", thu && thu.text.includes("هفته ۶") && !thu.text.includes("پیش رو"));
ok("/week shows the bar on its own line", thu && /\n[▓░]{10}\n/.test(thu.text) && !thu.text.includes("پیشرفت"));
ok("/week says percent gone and days left", thu && /[۰-۹]+٪ ترم گذشته، [۰-۹]+ روز تا آخر کلاس‌ها مونده/.test(thu.text));
ok("last day of classes says so", buildAnswer("/week", "2026-09-12", "2027-01-01").includes("امروز آخرین روز کلاس‌هاست"));

at(2026, 10, 23, 17, 0); // جمعه ۱۷:۰۰
const fri5 = await ask("/week");
ok("Fri 17:00 /week still answers week ۶", fri5 && fri5.text.includes("هفته ۶") && !fri5.text.includes("پیش رو"));

at(2026, 10, 23, 19, 0); // جمعه ۱۹:۰۰
const fri7 = await ask("/week");
ok("Fri 19:00 /week answers the week ahead (week ۷ فرد)", fri7 && fri7.text.includes("هفته‌ی پیش رو") && fri7.text.includes("هفته ۷") && fri7.text.includes("فرد"));
const fri7q = await ask("زوج یا فرد؟");
ok("Fri 19:00 «زوج یا فرد؟» answers the week ahead too", fri7q && fri7q.text.includes("هفته ۷") || sent.some((x) => x.text === "جواب بالاست ↑"));

// DM: همان قانون
sent.length = 0;
await hook({ message: { message_id: ++msgId, chat: { id: 5, type: "private" }, from: { id: 5 }, text: "/week" } });
const dm = sent.find((x) => x.m === "sendMessage" && String(x.chat_id) === "5" && /هفته/.test(x.text || ""));
ok("Fri 19:00 /week in DM answers the week ahead", dm && dm.text.includes("هفته ۷"));

// پایان ترم: جمعه‌ی هفته‌ی ۱۶، پیش رو = تمام
ok("last Friday evening: week ahead is past the term", buildAnswer("/week", "2026-09-12", "2027-01-01", { ahead: true }) === "کلاس‌های این ترم تمام شده.");
// قبل از ترم: جمعه‌ی قبل از شروع، پیش رو = هفته‌ی ۱ بدون نوار
const pre = buildAnswer("/week", "2026-09-12", "2026-09-11", { ahead: true });
ok("Friday before term start: week ahead is week ۱ with no bar", pre.includes("هفته ۱") && !pre.includes("ترم گذشته"));
ok("termProgress: day 1 ≈1%, last day 100%", termProgress("2026-09-12", "2026-09-12").pct === 1 && termProgress("2026-09-12", "2027-01-01").pct === 100);
ok("/next is unchanged", !buildAnswer("/next", "2026-09-12", "2026-10-23", { ahead: true }).includes("پیش رو"));

console.log(fails ? `FAILED ${fails}` : "ALL PASSED"); process.exit(fails ? 1 : 0);
