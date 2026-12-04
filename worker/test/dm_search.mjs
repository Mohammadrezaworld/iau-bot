// جستجوی تایپی جزوه در پیوی از ایندکس گروه
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath as __ftp } from "node:url";
const WORKER = __ftp(new URL("..", import.meta.url)); // worker/ (مسیر نسبی، بدون مسیر ماشین)
const worker = (await import(WORKER + "src/index.js")).default;
const { webhookSecret } = await import(WORKER + "src/telegram.js");
const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(WORKER + "schema.sql", "utf8"));
// Use SQLite's real row-change count so INSERT OR IGNORE duplicate webhook IDs are modeled correctly.
const timeline = [];
const db = { prepare(sql) { const st = raw.prepare(sql); const run = (...a) => { timeline.push(`db:run:${sql}`); const r = st.run(...a); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }; return { bind: (...a) => ({ first: async () => { timeline.push(`db:first:${sql}`); return st.get(...a) ?? null; }, all: async () => { timeline.push(`db:all:${sql}`); return { results: st.all(...a) }; }, run: async () => run(...a) }), first: async () => { timeline.push(`db:first:${sql}`); return st.get() ?? null; }, all: async () => { timeline.push(`db:all:${sql}`); return { results: st.all() }; }, run: async () => run() }; } };
const sent = []; let mid = 100; const memberStatus = { v: "member" }; let notModified = false; let staleAck = false;
globalThis.fetch = async (u, o) => {
  const m = String(u).split("/").pop(); const b = o && o.body ? JSON.parse(o.body) : {};
  timeline.push(`tg:${m}`);
  sent.push({ m, ...b });
  if (m === "answerCallbackQuery" && staleAck) return new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: query is too old and response timeout expired or query ID is invalid" }), { status: 400, headers: { "content-type": "application/json" } });
  if (m === "createChatInviteLink") return Response.json({ ok: true, result: { invite_link: "https://t.me/+JOIN1" } });
  if (m === "editMessageText" && notModified) return new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: message is not modified: specified new message content and reply markup are exactly the same as a current content and reply markup of the message" }), { status: 400, headers: { "content-type": "application/json" } });
  if (m === "getChatMember") return Response.json({ ok: true, result: { status: memberStatus.v, is_member: memberStatus.v === "restricted" } });
  return Response.json({ ok: true, result: { message_id: ++mid } });
};
const env = { TELEGRAM_BOT_TOKEN: "1:T", OWNER_ID: "5", JOZVE_CHANNEL: "-1004434418889", JOZVE_PUBLIC_USERNAME: "iautcloud", DB: db };
const secret = await webhookSecret(env);
const hook = (u) => worker.fetch(new Request("https://x/tg-webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(u) }), env);
raw.exec("INSERT INTO settings (key,value) VALUES ('group_id','-100555')");
raw.exec("INSERT INTO admins (user_id,is_owner) VALUES (7,0)"); raw.exec("INSERT INTO admin_roles (user_id,role) VALUES (7,'full')");
raw.exec("INSERT INTO jozve_files (course,professor,title,file_name,file_size,channel_msg_id,created_utc) VALUES ('ریاضی ۱','استاد احمدی','فصل اول','a.pdf',1,10,1)");
raw.exec("INSERT INTO jozve_files (course,professor,title,file_name,file_size,channel_msg_id,created_utc) VALUES ('ریاضی ۱','استاد احمدی','فصل دوم','b.pdf',1,11,2)");
raw.exec("INSERT INTO exam_files (course,professor,title,file_name,file_size,channel_msg_id,created_utc) VALUES ('فیزیک','استاد رضایی','1404','e.pdf',1,20,1)");
let fails = 0; const ok = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
const dm = (uid, text) => hook({ message: { message_id: 1, chat: { id: uid, type: "private" }, from: { id: uid }, text } });
let clk = 0; const baseNow = Date.now; Date.now = () => baseNow() + clk;
const callbackUpdate = (updateId, uid, data, msgId, chatId = uid) => ({ ...(updateId === null ? {} : { update_id: updateId }), callback_query: { id: updateId === null ? "q" + Math.random() : "q" + updateId, from: { id: uid }, data, message: { message_id: msgId, chat: { id: chatId, type: "private" } } } });
const cb = (uid, data, msgId, chatId = uid) => (clk += 1500, hook(callbackUpdate(null, uid, data, msgId, chatId)));
const calls = (m) => sent.filter(x => x.m === m);
const FORBIDDEN = ["copyMessage", "sendDocument", "forwardMessage", "sendMediaGroup", "sendPhoto", "sendVideo"];
const noForbidden = () => !sent.some(x => FORBIDDEN.includes(x.m));


const { indexFile } = await import(WORKER + "src/group_files.js");
const G = "-1001234567890";
await indexFile(env, { source: "group", chat_id: G, message_id: 501, file_name: "جزوه سیستم عامل.pdf", caption: "", file_key: "k1", date_utc: 1 });
await indexFile(env, { source: "group", chat_id: G, message_id: 502, file_name: "نمونه سوال سیستم عامل.pdf", caption: "", file_key: "k2", date_utc: 2 });
await indexFile(env, { source: "group", chat_id: G, message_id: 503, file_name: "جزوه ریاضی ۲.pdf", caption: "", file_key: "k3", date_utc: 3 });
const urls = (x) => (x?.reply_markup?.inline_keyboard || []).flat().map((b) => b.url).filter(Boolean);
const found = () => calls("sendMessage").find((x) => /پیدا شد/.test(x.text || ""));

sent.length = 0; clk += 2000; await dm(77, "جزوه سیستم عامل");
let f = found();
ok("member types «جزوه سیستم عامل» in DM → link buttons from the group index", f && urls(f).includes("https://t.me/c/1234567890/501"));
ok("search reply sends no file (links only)", noForbidden());

sent.length = 0; clk += 2000; await dm(77, "سیستم عامل");
ok("no «جزوه» word or «کسی داره؟» needed in DM", !!found());

sent.length = 0; clk += 2000; await dm(77, "نمونه سوال سیستم عامل");
f = found();
ok("exam request lists the exam file", f && urls(f).includes("https://t.me/c/1234567890/502"));

sent.length = 0; clk += 2000; await dm(77, "جزوه شیمی آلی");
ok("miss → «پیدا نشد» with the menu", calls("sendMessage").some((x) => /پیدا نشد/.test(x.text) && x.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === "d:n") && !found());

sent.length = 0; clk += 2000; await dm(77, "سلام");
ok("small talk → plain menu prompt, not «پیدا نشد»", calls("sendMessage").some((x) => /انتخاب کن/.test(x.text) && !/پیدا نشد/.test(x.text)));

memberStatus.v = "left"; sent.length = 0; clk += 2000; await dm(78, "جزوه سیستم عامل");
ok("non-member gets the gate, no links", !found() && calls("sendMessage").some((x) => /عضو گروه/.test(x.text)));
memberStatus.v = "member";

// ادمین بدون جریان فعال: همون جستجو
sent.length = 0; clk += 2000; await dm(7, "جزوه ریاضی ۲");
f = found();
ok("admin plain text in DM searches too", f && urls(f).includes("https://t.me/c/1234567890/503"));

// سهمیه: رگبار پیام بی‌صدا رد می‌شه
sent.length = 0;
for (let i = 0; i < 12; i++) await dm(79, "جزوه سیستم عامل");
ok("burst of typed searches is rate-limited", calls("sendMessage").filter((x) => /پیدا شد/.test(x.text || "")).length <= 6);

sent.length = 0; clk += 2000; await dm(77, "/help");
ok("/help mentions typed search", calls("sendMessage").some((x) => /تایپی/.test(x.text || "")));

console.log(fails ? `FAILED ${fails}` : "ALL PASSED"); process.exit(fails ? 1 : 0);
