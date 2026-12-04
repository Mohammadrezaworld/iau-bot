// فایل‌های تگ‌خورده‌ی گروه (/tag) زیر همون درس در منوی پیوی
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


const { parseTagLabel } = await import(WORKER + "src/group_files.js");
let p = parseTagLabel("جزوه مدار الکتریکی استاد سرهنگ زاده");
ok("parse: kind/course/professor", p.kind === "note" && p.course === "مدار الکتریکی" && p.professor === "سرهنگ زاده");
p = parseTagLabel("نمونه‌سوال ریاضی ۱ دکتر احمدی");
ok("parse: exam with ZWNJ and دکتر", p.kind === "exam" && p.course === "ریاضی ۱" && p.professor === "احمدی");
p = parseTagLabel("ریاضی ۱");
ok("parse: bare course", p.kind === "note" && p.course === "ریاضی ۱" && p.professor === "");
p = parseTagLabel("کتاب فیزیک ۲");
ok("parse: book", p.kind === "book" && p.course === "فیزیک ۲");

const G = "-1001234567890";
const tag = (id, label, fname = "x.pdf") => raw.prepare("INSERT INTO group_files (source,chat_id,message_id,file_name,caption,file_key,date_utc,course,professor) VALUES ('group',?,?,?,?,?,1,?,'')").run(G, id, fname, label, "k" + id, label);
tag(601, "جزوه مدار الکتریکی استاد سرهنگ زاده");
tag(602, "تمرین مدار الکتریکی استاد مسعودی نیا");
tag(603, "جزوه مهندسی نرم افزار استاد ارغا");
tag(604, "نمونه سوال مدار الکتریکی استاد سرهنگ زاده");
tag(605, "جزوه ریاضی1 استاد احمدی"); // همون درس کانال «ریاضی ۱»
raw.prepare("INSERT INTO group_files (source,chat_id,message_id,file_name,caption,file_key,date_utc) VALUES ('group',?,606,'untagged.pdf','','k606',1)").run(G);

const kb = () => (calls("editMessageText").at(-1)?.reply_markup?.inline_keyboard || []).flat();
await dm(77, "/menu");
const menuMsg = calls("sendMessage").at(-1);
const mm = mid;
sent.length = 0; await cb(77, "d:n", mm);
ok("notes: categories include tagged courses' category", kb().some((b) => b.callback_data === "d:cnدروس اختصاصی"));
sent.length = 0; await cb(77, "d:cnدروس اختصاصی", mm);
const courses = kb().map((b) => b.text);
ok("tagged course appears under notes", courses.includes("مدار الکتریکی") && courses.includes("مهندسی نرم افزار"));
ok("long course name (over old 29-byte cap) still shown", courses.includes("مهندسی نرم افزار"));
ok("«ریاضی1» tag merges into channel course «ریاضی ۱» (no duplicate)", !courses.includes("ریاضی1") && courses.filter((c) => c === "ریاضی ۱").length === 1);
ok("untagged group file not in menu", !courses.includes("untagged.pdf"));
sent.length = 0; await cb(77, "d:onمدار الکتریکی", mm);
const profs = kb().map((b) => b.text);
ok("professors from tags", profs.includes("سرهنگ زاده") && profs.includes("مسعودی نیا"));
sent.length = 0; await cb(77, "d:fnمدار الکتریکی|سرهنگ زاده", mm);
let links = kb().map((b) => b.url).filter(Boolean);
ok("file view links to the group post (note only, not the exam)", links.includes("https://t.me/c/1234567890/601") && !links.includes("https://t.me/c/1234567890/604"));
ok("no file copied", noForbidden());
sent.length = 0; await cb(77, "d:onریاضی ۱", mm);
ok("merged course lists channel and tagged professors", kb().some((b) => b.text === "استاد احمدی") && kb().some((b) => b.text === "احمدی"));
sent.length = 0; await cb(77, "d:fnریاضی ۱|احمدی", mm);
links = kb().map((b) => b.url).filter(Boolean);
ok("tagged file under the channel course", links.includes("https://t.me/c/1234567890/605"));
sent.length = 0; await cb(77, "d:fnریاضی ۱|استاد احمدی", mm);
links = kb().map((b) => b.url).filter(Boolean);
ok("channel files still link to the channel", links.some((u) => u.startsWith("https://t.me/iautcloud/")));
sent.length = 0; await cb(77, "d:e", mm);
sent.length = 0; await cb(77, "d:ceدروس اختصاصی", mm);
ok("exam tag shows under exams", kb().some((b) => b.text === "مدار الکتریکی"));
sent.length = 0; await cb(77, "d:feمدار الکتریکی|سرهنگ زاده", mm);
links = kb().map((b) => b.url).filter(Boolean);
ok("exam file view has the exam post only", links.includes("https://t.me/c/1234567890/604") && !links.includes("https://t.me/c/1234567890/601"));

console.log(fails ? `FAILED ${fails}` : "ALL PASSED"); process.exit(fails ? 1 : 0);
