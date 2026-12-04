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

// 1. non-member
memberStatus.v = "left"; sent.length = 0;
await dm(77, "/jozve");
ok("non-member gets gate message with join button only", calls("sendMessage").some(x => /عضو گروه/.test(x.text) && x.reply_markup && x.reply_markup.inline_keyboard[0][0].url === "https://t.me/+JOIN1" && x.reply_markup.inline_keyboard.length === 1));
ok("non-member: no menu state", !raw.prepare("select 1 from settings where key='dm_menu:77'").get());

// 2. member opens menu
memberStatus.v = "member"; sent.length = 0;
await dm(77, "/jozve");
const menu = calls("sendMessage").at(-1);
ok("member gets main menu with 2 buttons", menu && menu.reply_markup.inline_keyboard[0].length === 2);
const menuId = mid;

// 3. second /jozve deletes previous menu
sent.length = 0; await dm(77, "/menu");
ok("second open deletes previous menu", calls("deleteMessage").some(x => x.message_id === menuId));
const menu2 = mid;

// 4. navigation via edit
sent.length = 0; await cb(77, "d:n", menu2);
ok("d:n edits menu to categories", calls("editMessageText").length === 1 && /دسته/.test(calls("editMessageText")[0].text));
const catBtn = calls("editMessageText")[0].reply_markup.inline_keyboard[0][0].callback_data;
sent.length = 0; await cb(77, catBtn, menu2);
const courseBtn = calls("editMessageText")[0].reply_markup.inline_keyboard[0][0];
ok("category shows course button", courseBtn && courseBtn.text === "ریاضی ۱");
sent.length = 0; await cb(77, courseBtn.callback_data, menu2);
const profBtn = calls("editMessageText")[0].reply_markup.inline_keyboard[0][0];
ok("course shows professor button", profBtn && profBtn.text === "استاد احمدی");
sent.length = 0; await cb(77, profBtn.callback_data, menu2);
const linkRows = calls("editMessageText")[0].reply_markup.inline_keyboard;
const urls = linkRows.flat().filter(b => b.url).map(b => b.url);
ok("files are URL buttons to channel posts", urls.includes("https://t.me/iautcloud/10") && urls.includes("https://t.me/iautcloud/11"));
ok("no file sent in DM", noForbidden());
// A stale answerCallbackQuery is a UI-only failure: acknowledge before slow work, finish once, and skip webhook redelivery.
{
  const updateId = 6100;
  clk += 5000;
  sent.length = 0; timeline.length = 0; staleAck = true;
  const first = await hook(callbackUpdate(updateId, 77, "d:n", menu2));
  staleAck = false;
  const ackIndex = sent.findIndex(x => x.m === "answerCallbackQuery");
  const memberIndex = sent.findIndex(x => x.m === "getChatMember");
  const editIndex = sent.findIndex(x => x.m === "editMessageText");
  const ackTimeline = timeline.indexOf("tg:answerCallbackQuery");
  const firstD1 = timeline.findIndex(x => x.startsWith("db:"));
  const row = raw.prepare("SELECT state, attempts FROM update_queue WHERE update_id = ?").get(updateId);
  ok("DM callback ACK precedes the first D1 operation", ackTimeline >= 0 && firstD1 > ackTimeline);
  ok("DM callback is acknowledged before membership lookup and menu edit", ackIndex >= 0 && ackIndex < memberIndex && ackIndex < editIndex);
  ok("expired callback acknowledgement does not fail the menu action", first.status === 200 && row.state === "done" && row.attempts === 1 && calls("editMessageText").length === 1);
  sent.length = 0;
  const duplicate = await hook(callbackUpdate(updateId, 77, "d:n", menu2));
  const doneRow = raw.prepare("SELECT state, attempts FROM update_queue WHERE update_id = ?").get(updateId);
  ok("duplicate delivery after stale acknowledgement does not repeat the action", duplicate.status === 200 && doneRow.state === "done" && doneRow.attempts === 1 && calls("editMessageText").length === 0);
}
const longest = Math.max(...raw.prepare("select course, professor from jozve_files").all().flatMap(r => [r.course.length]));
const allCb = [catBtn, courseBtn.callback_data, profBtn.callback_data, "d:fn" + "ا".repeat(14) + "|" + "ب".repeat(14), "d:fn" + "ا".repeat(14) + "|" + "ب".repeat(14).slice(0,14)];
ok("callback_data within 64 bytes", allCb.every(c => new TextEncoder().encode(c).length <= 64));

// 5. exam branch
sent.length = 0; await cb(77, "d:e", menu2);
ok("exam categories exist", /نمونه‌سوال/.test(calls("editMessageText")[0].text));

// 5b. welcome host keeps its text on first navigation
sent.length = 0; await dm(77, "/start");
const hostId = mid;
sent.length = 0; await cb(77, "d:n", hostId);
ok("welcome untouched: not edited, keyboard kept", !calls("editMessageText").length && !calls("editMessageReplyMarkup").length && !calls("deleteMessage").length);
ok("categories sent as a panel under the welcome", calls("sendMessage").length === 1 && /دسته|جزوه/.test(calls("sendMessage")[0].text) && calls("sendMessage")[0].reply_markup);
const viewId = JSON.parse(raw.prepare("select value from settings where key='dm_menu:77'").get().value).msg;
sent.length = 0; await cb(77, "d:e", viewId);
ok("navigation inside the panel edits the panel", calls("editMessageText").length === 1 && calls("editMessageText")[0].message_id === viewId);
sent.length = 0; await cb(77, "d:sc", hostId);
ok("another welcome button edits the same panel (no new message, welcome kept)", calls("editMessageText").length === 1 && calls("editMessageText")[0].message_id === viewId && calls("sendMessage").length === 0 && !calls("deleteMessage").length);
sent.length = 0; await cb(77, "d:x", viewId);
ok("closing the panel keeps the welcome and its buttons", calls("deleteMessage").some(x => x.message_id === viewId) && !calls("deleteMessage").some(x => x.message_id === hostId));
sent.length = 0; await cb(77, "d:n", hostId);
ok("after closing, a welcome button opens a fresh panel", calls("sendMessage").length === 1 && !calls("deleteMessage").length);
const viewId2 = JSON.parse(raw.prepare("select value from settings where key='dm_menu:77'").get().value).msg;
sent.length = 0; await cb(77, "d:x", hostId);
ok("بستن on the welcome itself closes both", calls("deleteMessage").some(x => x.message_id === viewId2) && calls("deleteMessage").some(x => x.message_id === hostId));
sent.length = 0; await dm(77, "/links"); await dm(77, "/links");
ok("typed /links in DM answers fresh each time (no «جواب بالاست»)", calls("sendMessage").length === 2 && !calls("sendMessage").some(x => /بالاست/.test(x.text)));

// 5c. burst limiter: 3 quick clicks pass, 4th gets soft toast, after a second it passes again
{
  await dm(77, "/menu");
  const h = JSON.parse(raw.prepare("select value from settings where key='dm_menu:77'").get().value).msg;
  sent.length = 0;
  const hk = (data) => hook({ callback_query: { id: "b" + Math.random(), from: { id: 77 }, data, message: { message_id: h, chat: { id: 77, type: "private" } } } });
  clk += 5000; // سهمیه‌ی کامل
  for (let i = 0; i < 6; i++) await hk("d:n");
  const before = calls("answerCallbackQuery").filter(x => !x.show_alert && x.text).length;
  await hk("d:n");
  const soft = calls("sendMessage").filter(x => x.text === "لطفاً کمی صبر کن.").length;
  ok("7th rapid click gets visible rate-limit feedback after early ACK (burst 6)", soft === 1 && before === 0 && calls("answerCallbackQuery").length === 7);
  clk += 2000;
  sent.length = 0; await hk("d:e");
  ok("after a pause clicks work again", calls("editMessageText").length === 1);
}

// 6. non-owner clicks
sent.length = 0; await cb(88, "d:n", menu2, 77);
ok("non-owner gets visible feedback after early ACK", calls("sendMessage").some(x => x.text === "این منو مال تو نیست!") && calls("answerCallbackQuery").length === 1);

// 6b. d:* callback outside a private chat is acknowledged but never dispatched to the DM menu.
sent.length = 0;
await hook({ update_id: 6200, callback_query: { id: "q6200", from: { id: 77 }, data: "d:n", message: { message_id: 999, chat: { id: -100999, type: "supergroup" } } } });
ok("d:* callback outside private is acknowledged without DM work", calls("answerCallbackQuery").length === 1 && calls("getChatMember").length === 0 && calls("editMessageText").length === 0);

// 7. stale menu
sent.length = 0; await cb(77, "d:n", 999);
ok("stale menu is refreshed in place into the main menu (no «منقضی» text)", calls("editMessageText").some(x => x.message_id === 999 && x.reply_markup.inline_keyboard[0][0].callback_data === "d:n") && !calls("sendMessage").some(x => /منقضی/.test(x.text)) && calls("answerCallbackQuery").length === 1);

// 8. close
const curMenu = JSON.parse(raw.prepare("select value from settings where key='dm_menu:77'").get().value).msg;
sent.length = 0; await cb(77, "d:x", curMenu);
ok("close deletes menu and clears state", calls("deleteMessage").some(x => x.message_id === curMenu) && !raw.prepare("select 1 from settings where key='dm_menu:77'").get());

// 9. regular non-command message: silent
sent.length = 0; await dm(77, "/call");
ok("member: /call answered in DM", sent.some(x => x.m === "sendMessage" || x.m === "sendHtml") && sent.length > 0);
memberStatus.v = "left"; sent.length = 0; await dm(77, "/call");
ok("non-member: /call gets gate message with join button", calls("sendMessage").length === 1 && /عضو گروه/.test(calls("sendMessage")[0].text) && calls("sendMessage")[0].reply_markup.inline_keyboard[0][0].url === "https://t.me/+JOIN1");
const inv = sent.filter(x => x.m === "createChatInviteLink");
sent.length = 0; memberStatus.v = "left"; await dm(77, "/call");
ok("invite link cached (created once)", inv.length <= 1 && sent.filter(x => x.m === "createChatInviteLink").length === 0);
memberStatus.v = "member";
sent.length = 0; await dm(77, "/updates");
ok("/updates silent in DM", sent.filter(x => x.m === "sendMessage" || x.m === "sendHtml").length === 0);
memberStatus.v = "member"; sent.length = 0; await dm(77, "/unknownthing");
ok("unknown command in DM stays silent", sent.length === 0);
sent.length = 0; await dm(77, "سلام جزوه ریاضی دارید؟");
// جستجوی تایپی: چیزی توی ایندکس گروه نیست → «پیدا نشد» با منو (نه سکوت)
ok("plain text in DM reopens the menu instead of silence", calls("sendMessage").some(x => /پیدا نشد|انتخاب کن/.test(x.text) && x.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === "d:n"));
sent.length = 0; await dm(77, "/help");
ok("/help in DM: short guide with the menu", calls("sendMessage").some(x => /راهنما/.test(x.text) && x.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === "d:n"));
sent.length = 0; await dm(77, "/start");
ok("member /start: short welcome (≤ 3 lines), no command list", calls("sendMessage").some(x => /خوش اومدی/.test(x.text) && x.text.split("\n").length <= 3 && !/\/call/.test(x.text)));
{
  const kb = calls("sendMessage")[0].reply_markup.inline_keyboard.flat();
  const datas = kb.map(b => b.callback_data);
  ok("main menu has service buttons (calendar, metro, numbers, links, events)", ["d:t", "d:sm", "d:sc", "d:sk", "d:sv"].every(d => datas.includes(d)));
  ok("menu buttons are neutral (no colour), incl. بستن", kb.every(b => !b.style));
}
ok("member /start: one message with welcome and menu buttons", calls("sendMessage").length === 1 && calls("sendMessage")[0].reply_markup.inline_keyboard[0].length === 2);
sent.length = 0; await dm(77, "/menu");
ok("/menu opens menu", calls("sendMessage").length === 1 && calls("sendMessage")[0].reply_markup.inline_keyboard[0].length === 2);
ok("welcome has no /updates", calls("sendMessage").every(x => !/updates/.test(x.text || "")));

memberStatus.v = "left"; sent.length = 0; await dm(88, "/start");
ok("non-member /start: welcome + gate, no menu", calls("sendMessage").length === 1 && /خوش اومدی/.test(calls("sendMessage")[0].text) && /عضو گروه/.test(calls("sendMessage")[0].text) && calls("sendMessage")[0].reply_markup.inline_keyboard[0][0].url === "https://t.me/+JOIN1");
memberStatus.v = "member";

// 10. membership revoked in middle of menu
sent.length = 0; await dm(77, "/jozve"); const m3 = mid;
memberStatus.v = "left"; sent.length = 0; await cb(77, "d:n", m3);
ok("left group: click gets the join gate and menu is removed", calls("sendMessage").some(x => /عضو گروه/.test(x.text) && x.reply_markup?.inline_keyboard?.[0]?.[0]?.url === "https://t.me/+JOIN1") && calls("deleteMessage").some(x => x.message_id === m3));
memberStatus.v = "member";

// 11. max life
sent.length = 0; await dm(77, "/jozve"); const m4 = mid;
const realNow = Date.now; Date.now = () => realNow() + 300000;
sent.length = 0; await cb(77, "d:n", m4);
ok("menu still works after 5 minutes (30-min idle timeout)", calls("editMessageText").some(x => /دسته/.test(x.text)));
Date.now = () => realNow() + 300000 + 1801000;
sent.length = 0; await cb(77, "d:n", m4);
ok("after 30 idle minutes a tap refreshes the menu in place", calls("editMessageText").some(x => x.message_id === m4 && x.reply_markup.inline_keyboard[0][0].callback_data === "d:n") && !calls("sendMessage").some(x => /منقضی/.test(x.text)));
Date.now = realNow;

// 11b. the /start welcome is never auto-deleted; only its result panel expires
{
  clk += 2200000; sent.length = 0; await dm(77, "/start"); const h = mid; // بعد از جابه‌جایی ساعت در بخش ۱۱
  const sched = (id) => raw.prepare("select count(*) n from metro_messages where chat_id=77 and message_id=?").get(id).n;
  ok("welcome is not scheduled for deletion", sched(h) === 0);
  sent.length = 0; await cb(77, "d:n", h);
  const p = JSON.parse(raw.prepare("select value from settings where key='dm_menu:77'").get().value).msg;
  ok("result panel is scheduled for deletion, welcome still not", sched(p) === 1 && sched(h) === 0);
  const rn = Date.now; const base = rn(); Date.now = () => base + 3 * 3600 * 1000;
  sent.length = 0; await cb(77, "d:e", h);
  ok("hours later the welcome still works: panel updated, welcome untouched", (calls("editMessageText").some(x => x.message_id === p) || calls("sendMessage").length === 1) && !calls("editMessageText").some(x => x.message_id === h) && !calls("deleteMessage").some(x => x.message_id === h));
  ok("still not scheduled after the click", sched(h) === 0);
  Date.now = () => base + 6 * 3600 * 1000;
  sent.length = 0; await cb(77, "d:n", p);
  ok("tapping an expired panel removes it and keeps the welcome", calls("deleteMessage").some(x => x.message_id === p) && !calls("deleteMessage").some(x => x.message_id === h) && !calls("editMessageText").some(x => x.message_id === h));
  Date.now = rn;
}

// 12. admin not affected by DM menu
sent.length = 0; await dm(7, "/jozve");
ok("admin /jozve opens DM menu too", sent.some(x => x.m === "sendMessage" && x.reply_markup && x.reply_markup.inline_keyboard?.[0]?.[0]?.callback_data === "d:n"));
sent.length = 0; await dm(7, "/menu");
ok("admin /menu opens admin button menu (am:)", sent.some(x => x.m === "sendMessage" && x.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === "am:0" && x.reply_markup?.inline_keyboard?.[0]?.[1]?.callback_data === "am:1"));
ok("admin (non-owner) menu hides scrape settings button", sent.some(x => x.m === "sendMessage") && !sent.some(x => x.m === "sendMessage" && x.reply_markup?.inline_keyboard?.flat().some(b => b.callback_data === "am:2")));
sent.length = 0; await dm(5, "/menu");
ok("owner /menu opens admin button menu incl. owner buttons", sent.some(x => x.m === "sendMessage" && x.reply_markup?.inline_keyboard?.flat().some(b => b.callback_data === "am:5")));
ok("owner menu has scrape settings button (am:2)", sent.some(x => x.m === "sendMessage" && x.reply_markup?.inline_keyboard?.flat().some(b => b.callback_data === "am:2" && b.text === "تنظیمات ارسال")));
sent.length = 0; await cb(5, "am:0", 900);
ok("owner button am:0 runs /status from the admin menu",sent.some(x => x.m === "sendMessage" && String(x.text).includes("وضعیت ربات")));
sent.length = 0; await cb(7, "am:1", 901);
ok("status button shows refresh button (st:r)", sent.some(x => x.m === "sendMessage" && x.reply_markup?.inline_keyboard?.[0]?.[0]?.callback_data === "st:r"));
sent.length = 0; await cb(7, "st:r", mid);
ok("refresh edits status message in place", calls("editMessageText").length === 1 && /ارسال به گروه/.test(calls("editMessageText")[0].text) && calls("editMessageText")[0].reply_markup.inline_keyboard[0][0].callback_data === "st:r");
notModified = true; sent.length = 0; await cb(7, "st:r", mid);
ok("refresh with unchanged status: no error, callback answered", calls("answerCallbackQuery").length === 1);
notModified = false;
sent.length = 0; await dm(5, "/scrape_settings");
ok("scrape settings panel has refresh button (ss:r)", sent.some(x => x.m === "sendMessage" && x.reply_markup?.inline_keyboard?.flat().some(b => b.callback_data === "ss:r")));
sent.length = 0; await cb(5, "ss:r", 903);
ok("scrape settings refresh edits panel in place", calls("editMessageText").length === 1 && /تنظیمات ارسال/.test(calls("editMessageText")[0].text) && calls("editMessageText")[0].reply_markup.inline_keyboard.flat().some(b => b.callback_data === "ss:r"));
notModified = true; sent.length = 0; await cb(5, "ss:r", 903);
ok("scrape settings refresh with unchanged panel: no error", calls("answerCallbackQuery").length === 1);
notModified = false;
sent.length = 0; await dm(5, "/call");
ok("owner /call still answered", sent.length > 0);
sent.length = 0; await dm(5, "/metro");
ok("owner /metro responds", sent.some(x => x.m === "sendMessage"));

// دکمه‌های خدمات در منوی پیوی
memberStatus.v = "member"; clk += 300000;
sent.length = 0; await dm(78, "/menu"); const m5 = mid;
sent.length = 0; await cb(78, "d:t", m5);
ok("d:t opens calendar submenu with week/next/term/left", calls("editMessageText").length === 1 && ["d:sw", "d:sn", "d:st", "d:sl"].every(d => calls("editMessageText")[0].reply_markup.inline_keyboard.flat().some(b => b.callback_data === d)));
sent.length = 0; await cb(78, "d:sc", m5);
ok("d:sc shows numbers in the menu itself with a back button", calls("editMessageText").some(x => x.message_id === m5 && x.reply_markup.inline_keyboard.flat().some(b => b.callback_data === "d:m")) && calls("sendMessage").length === 0);
sent.length = 0; await cb(78, "d:sc", m5);
ok("tapping numbers again still answers (no «جواب بالاست»)", calls("editMessageText").length === 1 && !sent.some(x => /بالاست/.test(x.text || "")));
sent.length = 0; await cb(78, "d:sw", m5);
ok("d:sw shows this week in the menu, back goes to calendar", calls("editMessageText").some(x => x.reply_markup.inline_keyboard.flat().some(b => b.callback_data === "d:t")));
sent.length = 0; await cb(78, "d:sw", m5);
ok("week again still answers", calls("editMessageText").length === 1);
sent.length = 0; await cb(78, "d:sm", m5);
ok("d:sm opens metro", calls("sendMessage").length >= 1);
sent.length = 0; await cb(78, "d:sm", m5); await cb(78, "d:sm", m5); await cb(78, "d:sm", m5);
ok("metro 4th open in 10 min tells the user why (not silent)", calls("sendMessage").some(x => /چند دقیقه دیگه/.test(x.text)));
memberStatus.v = "left"; sent.length = 0; await dm(79, "/start");
{
  const g = calls("sendMessage")[0];
  ok("non-member /start: short gate, join button is the only coloured one", g && g.text.split("\n").length <= 2 && g.reply_markup.inline_keyboard[0][0].style === "primary");
}
memberStatus.v = "member";

ok("never sent files in DM", noForbidden());
console.log(fails ? `FAILED ${fails}` : "ALL PASSED"); process.exit(fails ? 1 : 0);
