// /tag روی فایلی که قبلاً با برچسب ثبت شده (فوروارد یا دوباره فرستادن): «قبلاً ثبت شده» + لینک، بدون ثبت دوم
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath as __ftp } from "node:url";
const WORKER = __ftp(new URL("..", import.meta.url));
const worker = (await import(WORKER + "src/index.js")).default;
const { webhookSecret } = await import(WORKER + "src/telegram.js");
const { nameKey } = await import(WORKER + "src/group_files.js");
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
const GROUP = { id: -100555, type: "supergroup" };
const env = { TELEGRAM_BOT_TOKEN: "1:T", OWNER_ID: "5", JOZVE_CHANNEL: "-1004434418889", JOZVE_PUBLIC_USERNAME: "iautcloud", BACKUP_CHANNEL: "6093339877", DB: db };
const secret = await webhookSecret(env);
const hook = (u) => worker.fetch(new Request("https://x/tg-webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(u) }), env);
raw.exec("INSERT INTO settings (key,value) VALUES ('group_id','-100555')");
let fails = 0; const ok = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
let upd = 1;
const acks = () => sent.filter((x) => x.m === "sendMessage").map((x) => x.text);
const tagged = () => raw.prepare("SELECT id, message_id, course FROM group_files WHERE course != '' ORDER BY id").all();

ok("nameKey drops the (1) download suffix", nameKey("ساختمان داده ها (1).pdf") === nameKey("ساختمان داده ها.pdf"));

// ۱) نسخه‌ی اصلی
const orig = { message_id: 100, date: 1000, chat: GROUP, from: { id: 401 }, document: { file_name: "ساختمان داده ها.pdf", mime_type: "application/pdf", file_unique_id: "U1", file_size: 850000 } };
await hook({ update_id: upd++, message: orig });
await hook({ update_id: upd++, message: { message_id: 101, date: 1001, chat: GROUP, from: { id: 401 }, text: "/tag نمونه سوال ساختمان داده استاد جباری", reply_to_message: orig } });
ok("original gets tagged", tagged().length === 1);

// ۲) فوروارد همون فایل (همون file_unique_id) و /tag توسط فورواردکننده
sent.length = 0;
const fwd = { message_id: 200, date: 2000, chat: GROUP, from: { id: 402 }, forward_origin: { type: "user" }, document: { file_name: "ساختمان داده ها.pdf", mime_type: "application/pdf", file_unique_id: "U1", file_size: 850000 } };
await hook({ update_id: upd++, message: fwd });
await hook({ update_id: upd++, message: { message_id: 201, date: 2001, chat: GROUP, from: { id: 402 }, text: "/tag ساختمان داده جباری ۲", reply_to_message: fwd } });
ok("forward of the same file is not tagged again", tagged().length === 1 && tagged()[0].message_id === 100);
ok("bot says it is already registered, with the original label and link", acks().some((t) => t.startsWith("📌 این فایل قبلاً ثبت شده: نمونه سوال ساختمان داده استاد جباری") && t.includes("https://t.me/c/555/100")));
ok("no backup copy for the duplicate", !sent.some((x) => x.m === "copyMessage"));

// ۳) فایل قدیمی بدون شناسه (از اکسپورت) ولی با حجم: اسم و حجم یکی → تکراری
raw.exec("INSERT INTO group_files (source, chat_id, message_id, file_name, file_key, date_utc, course) VALUES ('group','-100555',50,'جزوه مدار (1).pdf','',10,'جزوه مدار استاد X')");
const oldId = raw.prepare("SELECT id FROM group_files WHERE message_id = 50").get().id;
raw.prepare("INSERT INTO group_file_meta (file_id, file_size, name_key) VALUES (?,?,?)").run(oldId, 123456, nameKey("جزوه مدار (1).pdf"));
sent.length = 0;
const again = { message_id: 300, date: 3000, chat: GROUP, from: { id: 403 }, document: { file_name: "جزوه مدار.pdf", mime_type: "application/pdf", file_unique_id: "U9", file_size: 123456 } };
await hook({ update_id: upd++, message: again });
await hook({ update_id: upd++, message: { message_id: 301, date: 3001, chat: GROUP, from: { id: 403 }, text: "/tag جزوه مدار", reply_to_message: again } });
ok("same name and size as an old exported file counts as duplicate", acks().some((t) => t.startsWith("📌 این فایل قبلاً ثبت شده: جزوه مدار استاد X")) && !tagged().some((r) => r.message_id === 300));

// ۴) همون اسم ولی حجم دیگه → فایل جدا، ثبت می‌شه
sent.length = 0;
const other = { message_id: 400, date: 4000, chat: GROUP, from: { id: 404 }, document: { file_name: "جزوه مدار.pdf", mime_type: "application/pdf", file_unique_id: "U10", file_size: 999 } };
await hook({ update_id: upd++, message: other });
await hook({ update_id: upd++, message: { message_id: 401, date: 4001, chat: GROUP, from: { id: 404 }, text: "/tag جزوه مدار استاد Y", reply_to_message: other } });
ok("same name, different size is a different file and gets tagged", tagged().some((r) => r.message_id === 400) && acks().some((t) => t.startsWith("🏷 ثبت شد")));

// ۴ب) حجم یکسان ولی اسم دیگه → فایل جدا
sent.length = 0;
const sameSize = { message_id: 500, date: 4100, chat: GROUP, from: { id: 405 }, document: { file_name: "جزوه ریاضی.pdf", mime_type: "application/pdf", file_unique_id: "U11", file_size: 123456 } };
await hook({ update_id: upd++, message: sameSize });
await hook({ update_id: upd++, message: { message_id: 501, date: 4101, chat: GROUP, from: { id: 405 }, text: "/tag جزوه ریاضی ۱", reply_to_message: sameSize } });
ok("same size, different name is a different file and gets tagged", tagged().some((r) => r.message_id === 500) && !acks().some((t) => t.startsWith("📌")));

// ۵) تگ دوباره‌ی خود نسخه‌ی اصلی همچنان کار می‌کنه
sent.length = 0;
await hook({ update_id: upd++, message: { message_id: 102, date: 5000, chat: GROUP, from: { id: 401 }, text: "/tag نمونه سوال ساختمان داده استاد جباری ۱۴۰۴", reply_to_message: orig } });
ok("re-/tag of the original still updates it", raw.prepare("SELECT course FROM group_files WHERE message_id = 100").get().course === "نمونه سوال ساختمان داده استاد جباری ۱۴۰۴");

// ۶) /untag نسخه‌ی اصلی → فایل تکراری حالا ثبت می‌شه
sent.length = 0;
await hook({ update_id: upd++, message: { message_id: 103, date: 5100, chat: GROUP, from: { id: 401 }, text: "/untag", reply_to_message: orig } });
ok("/untag removes meta too", !raw.prepare("SELECT 1 FROM group_file_meta m JOIN group_files g ON g.id=m.file_id WHERE g.message_id = 100").get());
await hook({ update_id: upd++, message: { message_id: 202, date: 5200, chat: GROUP, from: { id: 402 }, text: "/tag ساختمان داده جباری", reply_to_message: fwd } });
ok("after the original is untagged, the forward can be tagged", tagged().some((r) => r.message_id === 200));

console.log(fails ? `FAILED ${fails}` : "ALL PASSED"); process.exit(fails ? 1 : 0);
