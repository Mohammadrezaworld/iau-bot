// /tag بی‌درس رد می‌شه (جز ادمین) و لاگ /tag و /untag در «مدیریت محتوا»ی مالک با دکمه‌ی حذف
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath as __ftp } from "node:url";
const WORKER = __ftp(new URL("..", import.meta.url));
const worker = (await import(WORKER + "src/index.js")).default;
const { webhookSecret } = await import(WORKER + "src/telegram.js");
const { labelHasCourse, TAG_NO_COURSE, TAG_LOG_KEEP } = await import(WORKER + "src/group_files.js");
const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(WORKER + "schema.sql", "utf8"));
const db = { async batch(stmts) { const out = []; for (const st of stmts) out.push(await st.run()); return out; }, prepare(sql) { const st = raw.prepare(sql); const run = (...a) => { const r = st.run(...a); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }; return { bind: (...a) => ({ first: async () => st.get(...a) ?? null, all: async () => ({ results: st.all(...a) }), run: async () => run(...a) }), first: async () => st.get() ?? null, all: async () => ({ results: st.all() }), run: async () => run() }; } };
const sent = []; let mid = 900;
globalThis.fetch = async (u, o) => {
  const m = String(u).split("/").pop(); const b = o && o.body ? JSON.parse(o.body) : {};
  sent.push({ m, ...b });
  if (m === "getChatMember") return Response.json({ ok: true, result: { status: "member" } });
  return Response.json({ ok: true, result: { message_id: ++mid } });
};
const OWNER = 5;
const GROUP = { id: -100555, type: "supergroup" };
const env = { TELEGRAM_BOT_TOKEN: "1:T", OWNER_ID: String(OWNER), JOZVE_CHANNEL: "-1004434418889", JOZVE_PUBLIC_USERNAME: "iautcloud", BACKUP_CHANNEL: "6093339877", DB: db };
const secret = await webhookSecret(env);
const hook = (u) => worker.fetch(new Request("https://x/tg-webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(u) }), env);
raw.exec("INSERT INTO settings (key,value) VALUES ('group_id','-100555')");
let fails = 0; const ok = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
let upd = 1;
const acks = () => sent.filter((x) => x.m === "sendMessage").map((x) => x.text);
const course = (m) => { const r = raw.prepare("SELECT course FROM group_files WHERE message_id = ?").get(m); return r ? r.course : null; };
const file = (m, from, name) => ({ message_id: m, date: 1000 + m, chat: GROUP, from: { id: from, first_name: "Ali" }, document: { file_name: name, mime_type: "application/pdf", file_unique_id: "u" + m, file_size: 1000 + m } });
const tag = (m, from, f, label) => hook({ update_id: upd++, message: { message_id: m, date: 2000 + m, chat: GROUP, from: { id: from, first_name: "Ali" }, text: `/tag ${label}`, reply_to_message: f } });

// برچسب‌ها
ok("joke labels have no course", !labelHasCourse("آینده مهندسی کامپیوتر") && !labelHasCourse("سلام") && !labelHasCourse("تست"));
ok("real labels have a course", ["ساختمان داده جباری ۲", "جزوه مدار سرهنگ زاده", "ریاضی ۱ حسن زاده", "OS", "زبان عمومی", "نمونه سوال سیستم نهفته استاد دادجویان"].every(labelHasCourse));

// ۱) فرستنده با برچسب شوخی: ثبت نمی‌شه، راهنمای کوتاه
const f1 = file(100, 401, "1_2345.pdf");
await hook({ update_id: upd++, message: f1 });
sent.length = 0;
await tag(101, 401, f1, "آینده مهندسی کامپیوتر");
ok("sender's joke /tag is rejected with a hint", !course(100) && acks().includes(TAG_NO_COURSE));
ok("rejected /tag is not logged", raw.prepare("SELECT COUNT(*) n FROM group_tag_log").get().n === 0);

// ۲) ادمین آزاده (درس تازه)
await tag(102, OWNER, f1, "کارگاه نجوم");
ok("admin can tag a label outside the course list", course(100) === "کارگاه نجوم");

// ۳) تگ درست ثبت و لاگ می‌شه
const f2 = file(200, 402, "x.pdf");
await hook({ update_id: upd++, message: f2 });
await tag(201, 402, f2, "جزوه سیستم عامل استاد X");
const logs = raw.prepare("SELECT * FROM group_tag_log ORDER BY id").all();
ok("valid /tag is logged with user, file and label", course(200) === "جزوه سیستم عامل استاد X" && logs.length === 2 && logs[1].action === "tag" && logs[1].user_name === "Ali" && logs[1].message_id === 200 && logs[1].label === "جزوه سیستم عامل استاد X");

// ۴) مالک لاگ رو می‌بینه و از همون‌جا حذف می‌کنه
const cb = (data) => hook({ update_id: upd++, callback_query: { id: "q" + upd, from: { id: OWNER }, data, message: { message_id: 1, chat: { id: OWNER, type: "private" } } } });
const lastView = () => [...sent].reverse().find((x) => (x.m === "sendMessage" || x.m === "editMessageText") && x.reply_markup);
const btns = (v) => (v ? v.reply_markup.inline_keyboard.flat() : []);
sent.length = 0; await cb("cm:k");
ok("manage menu has the tag log button", btns(lastView()).some((b) => b.callback_data === "cm:tl:0"));
sent.length = 0; await cb("cm:tl:0");
let v = lastView();
ok("tag log lists newest first with link", v.text.indexOf("جزوه سیستم عامل استاد X") < v.text.indexOf("کارگاه نجوم") && v.text.includes("https://t.me/c/555/200"));
const del = btns(v).find((b) => b.text === "🗑 1");
ok("live tags get a delete button", del && del.callback_data.startsWith("cm:tu:"));
sent.length = 0; await cb(del.callback_data);
v = lastView();
const yes = btns(v).find((b) => b.text === "بله، حذف");
ok("delete asks to confirm", yes && !!course(200));
sent.length = 0; await cb(yes.callback_data);
ok("confirm removes the file from the index", course(200) === null && lastView().text.startsWith("🗑 حذف شد: جزوه سیستم عامل استاد X"));
ok("removed tag has no delete button anymore", !btns(lastView()).some((b) => b.text === "🗑 1" && b.callback_data === del.callback_data));
sent.length = 0; await cb(yes.callback_data);
ok("stale confirm is harmless", lastView().text.startsWith("این تگ دیگه ثبت نیست."));

// ۵) /untag هم لاگ می‌شه
await tag(103, OWNER, f1, "کارگاه نجوم");
await hook({ update_id: upd++, message: { message_id: 104, date: 3000, chat: GROUP, from: { id: OWNER, first_name: "Owner" }, text: "/untag", reply_to_message: f1 } });
ok("/untag is logged", raw.prepare("SELECT action, label FROM group_tag_log ORDER BY id DESC LIMIT 1").get().action === "untag");

// ۶) غیرمالک چیزی نمی‌بینه
sent.length = 0;
await hook({ update_id: upd++, callback_query: { id: "z", from: { id: 999 }, data: "cm:tl:0", message: { message_id: 1, chat: { id: 999, type: "private" } } } });
ok("non-owner gets no tag log", !sent.some((x) => (x.m === "sendMessage" || x.m === "editMessageText") && /تگ‌های گروه/.test(x.text || "")));

// ۷) لاگ محدوده
for (let i = 0; i < TAG_LOG_KEEP + 5; i++) await tag(5000 + i, OWNER, f1, `ریاضی ${i}`);
ok(`log keeps only the last ${TAG_LOG_KEEP}`, raw.prepare("SELECT COUNT(*) n FROM group_tag_log").get().n === TAG_LOG_KEEP);
sent.length = 0; await cb("cm:tl:0");
const older = btns(lastView()).find((b) => b.text === "قدیمی‌تر »");
ok("tag log pages to older entries", older && /^cm:tl:\d+$/.test(older.callback_data));

console.log(fails ? `FAILED ${fails}` : "ALL PASSED"); process.exit(fails ? 1 : 0);
