// مدیریت محتوای کانال در پیوی (فقط مالک): دکمه‌ی منو، سکوت برای غیرمالک، فهرست صفحه‌ای، ویرایش + کپشن کانال،
// حذف با تأیید + پاک‌کردن پست کانال، افزودن (کپی به کانال + ثبت با مسیر پست کانال)، و /cancel
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath as __ftp } from "node:url";
const WORKER = __ftp(new URL("..", import.meta.url));
const worker = (await import(WORKER + "src/index.js")).default;
const { webhookSecret } = await import(WORKER + "src/telegram.js");
const { ADMIN_MENU } = await import(WORKER + "src/admin_menu.js");
const { buildCaption } = await import(WORKER + "src/content_admin.js");
const { parseCaption } = await import(WORKER + "src/jozve.js");
const { indexChannelFile, indexFile, dmSearchRows, tokensOf } = await import(WORKER + "src/group_files.js");
const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(WORKER + "schema.sql", "utf8"));
const db = {
  prepare(sql) {
    const st = raw.prepare(sql);
    const run = (...a) => { const r = st.run(...a); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; };
    return {
      bind: (...a) => ({ first: async () => st.get(...a) ?? null, all: async () => ({ results: st.all(...a) }), run: async () => run(...a) }),
      first: async () => st.get() ?? null, all: async () => ({ results: st.all() }), run: async () => run(),
    };
  },
  batch: async (stmts) => { const out = []; for (const s of stmts) out.push(await s.run()); return out; },
};
const sent = []; let mid = 900; const fail = { caption: false };
globalThis.fetch = async (u, o) => {
  const m = String(u).split("/").pop(); const b = o && o.body ? JSON.parse(o.body) : {};
  sent.push({ m, ...b });
  if (m === "editMessageCaption" && fail.caption) return new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: message can't be edited" }), { status: 400, headers: { "content-type": "application/json" } });
  if (m === "getChatMember") return Response.json({ ok: true, result: { status: "member" } });
  return Response.json({ ok: true, result: { message_id: ++mid } });
};
const CH = "-1004434418889";
const OWNER = 5, ADMIN = 7, CONTENT = 8;
const env = { TELEGRAM_BOT_TOKEN: "1:T", OWNER_ID: String(OWNER), JOZVE_CHANNEL: CH, JOZVE_PUBLIC_USERNAME: "iautcloud", DB: db };
const secret = await webhookSecret(env);
const hook = (u) => worker.fetch(new Request("https://x/tg-webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(u) }), env);
raw.exec("INSERT INTO settings (key,value) VALUES ('group_id','-100555')");
raw.exec(`INSERT INTO admins (user_id,is_owner) VALUES (${ADMIN},0),(${CONTENT},0)`);
raw.exec(`INSERT INTO admin_roles (user_id,role) VALUES (${ADMIN},'full'),(${CONTENT},'content')`);
// ۲۰ جزوه برای صفحه‌بندی (۸ تایی)، و یک کتاب
for (let i = 1; i <= 20; i++) {
  raw.prepare("INSERT INTO jozve_files (course,professor,title,file_name,file_size,channel_msg_id,created_utc) VALUES (?,?,?,?,?,?,?)")
    .run(`درس ${i}`, "استاد احمدی", i === 20 ? "فصل اول" : "", `f${i}.pdf`, 1, 100 + i, i);
}
raw.exec("INSERT INTO book_files (course,professor,title,file_name,file_size,channel_msg_id,created_utc) VALUES ('جبر خطی','استرنگ','','b.pdf',1,300,1)");
raw.exec("INSERT INTO course_categories (course,category) VALUES ('درس 20','دروس پایه')");

// ایندکس جستجو: دو پست کانال (درس 20 → پیام 120، درس 5 → پیام 105) + فایل‌های گروه با همون شماره‌ی پیام در گروه
for (const n of [20, 5]) {
  const r = raw.prepare("SELECT course, professor, title, file_name, channel_msg_id, created_utc FROM jozve_files WHERE course = ?").get(`درس ${n}`);
  await indexChannelFile(env, r, "جزوه");
  await indexFile(env, { source: "group", chat_id: "-100555", message_id: 100 + n, file_name: `group${n}.pdf`, caption: `جزوه درس ${n} استاد احمدی گروه`, file_key: `gk${n}`, date_utc: 1 });
}
raw.exec("INSERT INTO group_file_backup (file_id, orig_chat, orig_msg_id, backup_chat, backup_msg_id, checked_utc) SELECT id, chat_id, message_id, '-100777', 55, 1 FROM group_files WHERE source = 'channel' AND message_id = 105");
const chIdx = (m) => raw.prepare("SELECT id, caption, course, professor FROM group_files WHERE source = 'channel' AND chat_id = ? AND message_id = ?").get(CH, m);
const grpSnap = () => JSON.stringify(raw.prepare("SELECT f.*, (SELECT group_concat(token, ',') FROM (SELECT token FROM group_file_tokens t WHERE t.file_id = f.id ORDER BY token)) toks FROM group_files f WHERE source = 'group' ORDER BY id").all());
const grpBefore = grpSnap();
const urls = async (q) => ((await dmSearchRows(env, q)) || []).flat().map((b) => b.url);
const tokOf = (id) => raw.prepare("SELECT token FROM group_file_tokens WHERE file_id = ?").all(id).map((r) => r.token);
const canon = (w) => tokensOf(w)[0];

let fails = 0; const ok = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
let uid = 7000;
const dm = (from, text, extra = {}) => hook({ update_id: ++uid, message: { message_id: uid, date: 1, chat: { id: from, type: "private" }, from: { id: from }, ...(text !== null ? { text } : {}), ...extra } });
const cb = (from, data, msgId = 1) => hook({ update_id: ++uid, callback_query: { id: "q" + uid, from: { id: from }, data, message: { message_id: msgId, chat: { id: from, type: "private" } } } });
const calls = (m) => sent.filter((x) => x.m === m);
const visible = () => sent.filter((x) => ["sendMessage", "editMessageText", "editMessageCaption", "deleteMessage", "copyMessage"].includes(x.m) || (x.m === "answerCallbackQuery" && x.text));
const lastView = () => [...sent].reverse().find((x) => (x.m === "sendMessage" || x.m === "editMessageText") && x.reply_markup);
const btns = (v) => (v ? v.reply_markup.inline_keyboard.flat() : []);
const btn = (v, text) => btns(v).find((b) => b.text === text);
const manageIdx = ADMIN_MENU.findIndex((x) => x.cmd === "/manage");

// ۱. دکمه‌ی منو: ته لیست، فقط مالک
ok("«مدیریت محتوا» appended at the end of ADMIN_MENU as owner-only", manageIdx === ADMIN_MENU.length - 1 && ADMIN_MENU[manageIdx].owner === true && ADMIN_MENU[manageIdx].label === "مدیریت محتوا");
sent.length = 0; await dm(OWNER, "/menu");
ok("owner admin menu shows «مدیریت محتوا»", btns(lastView()).some((b) => b.text === "مدیریت محتوا" && b.callback_data === `am:${manageIdx}`));
sent.length = 0; await dm(ADMIN, "/menu");
ok("non-owner admin menu hides «مدیریت محتوا»", lastView() && !btns(lastView()).some((b) => b.text === "مدیریت محتوا"));

// ۲. غیرمالک: /manage، دکمه‌ی منو و همه‌ی cm:* بی‌صدا
for (const who of [ADMIN, CONTENT, 99]) {
  sent.length = 0;
  await dm(who, "/manage");
  await cb(who, `am:${manageIdx}`);
  for (const d of ["cm:k", "cm:lb:n:9007199254740991", "cm:v:n:1", "cm:e:n:1:c", "cm:d:n:1", "cm:y:n:1", "cm:a:n", "cm:ok"]) await cb(who, d);
  ok(`non-owner ${who}: no reply at all to /manage and cm:* callbacks`, visible().length === 0);
}
ok("non-owner cm:y did not delete anything", raw.prepare("SELECT COUNT(*) n FROM jozve_files").get().n === 20);
ok("non-owner cm:e did not open a session", !raw.prepare("SELECT 1 FROM admin_sessions").get());

// ۳. مالک: /manage و دکمه‌ی منو → انتخاب نوع
sent.length = 0; await dm(OWNER, "/manage");
const kinds = lastView();
ok("/manage shows the 5 kinds", ["جزوه", "نمونه‌سوال", "کتاب", "دوره", "چنل مفید"].every((t) => btn(kinds, t)));
sent.length = 0; await cb(OWNER, `am:${manageIdx}`);
ok("menu button opens the same kinds view", btn(lastView(), "کتاب"));

// ۴. فهرست صفحه‌ای
sent.length = 0; await cb(OWNER, btn(kinds, "جزوه").callback_data);
let page = lastView();
const itemBtns = (v) => btns(v).filter((b) => b.callback_data.startsWith("cm:v:"));
ok("page 1: 8 newest items", itemBtns(page).length === 8 && itemBtns(page)[0].text.startsWith("درس 20") && itemBtns(page)[7].text.startsWith("درس 13"));
ok("page 1: «بعدی» but no «قبلی»", btn(page, "بعدی »") && !btn(page, "« قبلی"));
ok("page 1: «➕ افزودن» and «بازگشت»", btn(page, "➕ افزودن") && btn(page, "بازگشت"));
ok("all callback_data ≤ 64 bytes", btns(page).every((b) => new TextEncoder().encode(b.callback_data).length <= 64));
sent.length = 0; await cb(OWNER, btn(page, "بعدی »").callback_data);
const page2 = lastView();
ok("page 2: items 12..5 with both nav buttons", itemBtns(page2).length === 8 && itemBtns(page2)[0].text.startsWith("درس 12") && btn(page2, "« قبلی") && btn(page2, "بعدی »"));
sent.length = 0; await cb(OWNER, btn(page2, "بعدی »").callback_data);
const page3 = lastView();
ok("page 3: last 4 items, no «بعدی»", itemBtns(page3).length === 4 && !btn(page3, "بعدی »") && btn(page3, "« قبلی"));
sent.length = 0; await cb(OWNER, btn(page3, "« قبلی").callback_data);
ok("«قبلی» goes back to page 2", itemBtns(lastView()).map((b) => b.text).join() === itemBtns(page2).map((b) => b.text).join());
ok("navigation edits the panel (no new messages)", calls("sendMessage").length === 0 && calls("editMessageText").length === 1);

// ۵. نمای مورد
const id20 = raw.prepare("SELECT id FROM jozve_files WHERE course = 'درس 20'").get().id;
sent.length = 0; await cb(OWNER, `cm:v:n:${id20}`);
const view = lastView();
ok("item view lists fields and the channel post link", /درس: درس 20/.test(view.text) && /استاد: استاد احمدی/.test(view.text) && /عنوان: فصل اول/.test(view.text) && /دسته: دروس پایه/.test(view.text) && /t\.me\/iautcloud\/120/.test(view.text));
ok("item view has ✏️ for course, professor, title, category + 🗑 حذف + بازگشت", ["✏️ درس", "✏️ استاد", "✏️ عنوان", "✏️ دسته", "🗑 حذف", "بازگشت"].every((t) => btn(view, t)));
ok("only important buttons are styled (none in item view)", btns(view).every((b) => !b.style));

// ۶. ویرایش: مقدار تازه → DB + editMessageCaption با فرمت کانال
sent.length = 0; await cb(OWNER, btn(view, "✏️ استاد").callback_data);
ok("edit asks for the new value", /مقدار تازه/.test(lastView().text));
sent.length = 0; await dm(OWNER, "استاد کریمی");
ok("edit updates the DB row", raw.prepare("SELECT professor FROM jozve_files WHERE id = ?").get(id20).professor === "استاد کریمی");
const cap = calls("editMessageCaption")[0];
ok("edit calls editMessageCaption on the channel post in the existing format", cap && String(cap.chat_id) === CH && cap.message_id === 120 && cap.caption === "درس 20 | استاد کریمی | فصل اول");
const ix20 = chIdx(120);
ok("edit: group index caption updated in the indexer's format", ix20 && ix20.caption === "جزوه درس 20 استاد کریمی فصل اول" && ix20.course === "" && ix20.professor === "");
ok("edit: removed word dropped from tokens, new word added", !tokOf(ix20.id).includes(canon("احمدی")) && tokOf(ix20.id).includes(canon("کریمی")) && tokOf(ix20.id).includes(canon("f20")));
ok("edit: DM search for the new word finds the channel post", (await urls("کریمی")).includes("https://t.me/iautcloud/120"));
const oldHits = await urls("احمدی");
ok("edit: DM search for the removed word no longer finds it (other posts still do)", !oldHits.includes("https://t.me/iautcloud/120") && !(await urls("f20 احمدی")).includes("https://t.me/iautcloud/120") && oldHits.includes("https://t.me/iautcloud/105") && oldHits.includes("https://t.me/c/555/120"));
ok("edit shows the updated item", /استاد: استاد کریمی/.test(lastView().text) && /ویرایش شد/.test(lastView().text));
ok("edit session cleared", !raw.prepare("SELECT 1 FROM admin_sessions").get());
// نام درس: دسته‌ی قبلی همراهش می‌ره
sent.length = 0; await cb(OWNER, `cm:e:n:${id20}:c`); await dm(OWNER, "ریاضی ۱");
ok("course rename re-indexes: «ریاضی» finds the post", (await urls("جزوه ریاضی")).includes("https://t.me/iautcloud/120") && chIdx(120).caption === "جزوه ریاضی ۱ استاد کریمی فصل اول");
ok("course rename keeps its category", raw.prepare("SELECT category FROM course_categories WHERE course = 'ریاضی ۱'").get()?.category === "دروس پایه" && calls("editMessageCaption")[0]?.caption === "ریاضی ۱ | استاد کریمی | فصل اول");
// مقدار نامعتبر: پیام خطا، DB دست‌نخورده، جلسه می‌مونه
sent.length = 0; await cb(OWNER, `cm:e:n:${id20}:p`); await dm(OWNER, "الف | ب");
ok("invalid value rejected; DB unchanged; session kept", /مجاز نیست/.test(calls("sendMessage").at(-1).text) && raw.prepare("SELECT professor FROM jozve_files WHERE id = ?").get(id20).professor === "استاد کریمی" && raw.prepare("SELECT flow FROM admin_sessions WHERE user_id = 5").get()?.flow === "cm_edit");
// ۷. /cancel: ویرایش لغو می‌شه و متن بعدی چیزی رو عوض نمی‌کنه
sent.length = 0; await dm(OWNER, "/cancel");
ok("/cancel clears the edit session and says «لغو شد.»", !raw.prepare("SELECT 1 FROM admin_sessions").get() && calls("sendMessage").some((x) => x.text === "لغو شد."));
sent.length = 0; await dm(OWNER, "استاد دیگر");
ok("after /cancel, text does not edit the item", raw.prepare("SELECT professor FROM jozve_files WHERE id = ?").get(id20).professor === "استاد کریمی" && calls("editMessageCaption").length === 0);
// شکست کپشن کانال: DB به‌روز می‌شه و کوتاه گفته می‌شه
fail.caption = true; sent.length = 0;
await cb(OWNER, `cm:e:n:${id20}:t`); await dm(OWNER, "فصل دوم");
fail.caption = false;
ok("caption edit failure: DB still updated and owner told briefly", raw.prepare("SELECT title FROM jozve_files WHERE id = ?").get(id20).title === "فصل دوم" && /کپشن پست کانال عوض نشد/.test(lastView().text));
ok("caption edit failure: group index still follows the DB", chIdx(120).caption === "جزوه ریاضی ۱ استاد کریمی فصل دوم" && tokOf(chIdx(120).id).includes(canon("دوم")) && !tokOf(chIdx(120).id).includes(canon("اول")));
// دسته: course_categories عوض می‌شه، کپشن نه
sent.length = 0; await cb(OWNER, `cm:e:n:${id20}:g`); await dm(OWNER, "دروس عمومی");
ok("category edit updates course_categories without touching the caption", raw.prepare("SELECT category FROM course_categories WHERE course = 'ریاضی ۱'").get().category === "دروس عمومی" && calls("editMessageCaption").length === 0);
// کتاب: فرمت «کتاب | نام | نویسنده»، بدون عنوان و دسته
const bookId = raw.prepare("SELECT id FROM book_files").get().id;
sent.length = 0; await cb(OWNER, `cm:v:b:${bookId}`);
ok("book view: name/author edits only (no title, no category)", btn(lastView(), "✏️ نام کتاب") && btn(lastView(), "✏️ نویسنده") && !btn(lastView(), "✏️ دسته") && !btn(lastView(), "✏️ عنوان"));
sent.length = 0; await cb(OWNER, `cm:e:b:${bookId}:p`); await dm(OWNER, "گیلبرت استرنگ");
ok("book edit caption uses «کتاب | نام کتاب | نویسنده»", calls("editMessageCaption")[0]?.caption === "کتاب | جبر خطی | گیلبرت استرنگ");

// ۸. حذف: اول تأیید، بعد ردیف و پست کانال
const id5 = raw.prepare("SELECT id FROM jozve_files WHERE course = 'درس 5'").get().id;
sent.length = 0; await cb(OWNER, `cm:d:n:${id5}`);
const conf = lastView();
ok("delete asks for confirmation with «بله، حذف» (danger) and «انصراف»", btn(conf, "بله، حذف")?.style === "danger" && btn(conf, "انصراف") && !btn(conf, "انصراف").style);
ok("nothing deleted before confirm", !!raw.prepare("SELECT 1 FROM jozve_files WHERE id = ?").get(id5) && calls("deleteMessage").length === 0);
sent.length = 0; await cb(OWNER, btn(conf, "انصراف").callback_data);
ok("«انصراف» returns to the item, nothing deleted", /درس: درس 5/.test(lastView().text) && !!raw.prepare("SELECT 1 FROM jozve_files WHERE id = ?").get(id5));
sent.length = 0; await cb(OWNER, `cm:y:n:${id5}`);
ok("confirm deletes the DB row", !raw.prepare("SELECT 1 FROM jozve_files WHERE id = ?").get(id5));
ok("confirm deletes the channel post", calls("deleteMessage").some((x) => String(x.chat_id) === CH && x.message_id === 105));
ok("delete: channel post's group_files row is gone", !chIdx(105));
ok("delete: no orphan tokens left", raw.prepare("SELECT COUNT(*) n FROM group_file_tokens WHERE file_id NOT IN (SELECT id FROM group_files)").get().n === 0);
ok("delete: its backup row is dropped", raw.prepare("SELECT COUNT(*) n FROM group_file_backup").get().n === 0);
ok("delete: DM search no longer returns the dead link", !(await urls("احمدی")).includes("https://t.me/iautcloud/105"));
ok("group-sourced rows and tokens untouched by DM edit/delete", grpSnap() === grpBefore && (await urls("احمدی گروه")).includes("https://t.me/c/555/105"));
ok("delete is audited", !!raw.prepare("SELECT 1 FROM audit_log WHERE action = 'content_remove'").get());

// ۹. افزودن: فایل → فیلدها → خلاصه → ثبت → copyMessage به کانال + ثبت در جدول + ایندکس جستجو
sent.length = 0; await cb(OWNER, "cm:a:b");
ok("add asks for the file", /فایل رو همین‌جا بفرست/.test(lastView().text));
sent.length = 0; await dm(OWNER, "سلام");
ok("text instead of file: asks for the file again", /اول فایل رو بفرست/.test(calls("sendMessage").at(-1).text));
const fileMsgId = uid + 1;
sent.length = 0; await dm(OWNER, null, { document: { file_id: "F1", file_name: "linear.pdf", file_size: 5000 } });
ok("document accepted (not routed to metro upload); asks for book name", /نام کتاب/.test(lastView().text) && !calls("sendMessage").some((x) => /مترو|xlsx/.test(x.text || "")));
sent.length = 0; await dm(OWNER, "x");
ok("too-short name rejected", /حداقل ۲ حرف/.test(calls("sendMessage").at(-1).text));
await dm(OWNER, "آمار مهندسی");
sent.length = 0; await dm(OWNER, "مونتگومری");
const summ = lastView();
ok("summary shows the caption in the book format, «ثبت» styled success", /کتاب \| آمار مهندسی \| مونتگومری/.test(summ.text) && btn(summ, "ثبت")?.style === "success" && !btn(summ, "انصراف").style);
sent.length = 0; await cb(OWNER, "cm:ok");
const cp = calls("copyMessage");
ok("add copies the owner's DM message to the channel with the built caption", cp.length === 1 && String(cp[0].chat_id) === CH && cp[0].from_chat_id === OWNER && cp[0].message_id === fileMsgId && cp[0].caption === "کتاب | آمار مهندسی | مونتگومری");
const newMsg = raw.prepare("SELECT channel_msg_id, file_name, file_size FROM book_files WHERE course = 'آمار مهندسی'").get();
ok("add indexes the row via the channel-post path", newMsg && newMsg.file_name === "linear.pdf" && newMsg.file_size === 5000);
ok("channel_msg_id = copied message id", newMsg && calls("copyMessage").length === 1 && sent.some((x) => x.m === "sendMessage" && String(x.chat_id) === CH && /ثبت شد \(کتاب\)/.test(x.text)));
ok("add also feeds the group search index (as a channel post)", !!raw.prepare("SELECT 1 FROM group_files WHERE source = 'channel' AND chat_id = ? AND message_id = ?").get(CH, newMsg.channel_msg_id));
ok("add: the new post is findable by DM search", (await urls("کتاب مونتگومری")).includes(`https://t.me/iautcloud/${newMsg.channel_msg_id}`));
ok("files only go to the channel (no copy/send of the file elsewhere)", calls("copyMessage").every((x) => String(x.chat_id) === CH) && !sent.some((x) => ["sendDocument", "sendPhoto", "forwardMessage"].includes(x.m)));
ok("owner sees the new item", /منتشر و ثبت شد/.test(lastView().text) && /آمار مهندسی/.test(lastView().text));
ok("add session cleared", !raw.prepare("SELECT 1 FROM admin_sessions").get());
sent.length = 0; await cb(OWNER, "cm:ok");
ok("stale «ثبت» does not post again", calls("copyMessage").length === 0);
// جزوه با عکس و بدون عنوان (دکمه‌ی «بدون عنوان»)
sent.length = 0; await cb(OWNER, "cm:a:n");
await dm(OWNER, null, { photo: [{ file_id: "p1", file_size: 10 }, { file_id: "p2", file_size: 900 }] });
await dm(OWNER, "فیزیک ۱"); await dm(OWNER, "استاد رضایی");
ok("note: optional title step offers «بدون عنوان»", btn(lastView(), "بدون عنوان"));
await cb(OWNER, "cm:s");
sent.length = 0; await cb(OWNER, "cm:ok");
ok("note photo: caption «درس | استاد» and row stored", calls("copyMessage")[0]?.caption === "فیزیک ۱ | استاد رضایی" && !!raw.prepare("SELECT 1 FROM jozve_files WHERE course = 'فیزیک ۱' AND file_size = 900").get());
// /cancel وسط افزودن: هیچ پستی نمی‌ره و فایل بعدی به مترو می‌ره (رفتار قبلی)
sent.length = 0; await cb(OWNER, "cm:a:u"); await dm(OWNER, null, { document: { file_id: "F2", file_name: "x.pdf", file_size: 1 } });
await dm(OWNER, "/cancel");
ok("/cancel during add clears the session, nothing posted", !raw.prepare("SELECT 1 FROM admin_sessions").get() && calls("copyMessage").length === 0);
// «انصراف» دکمه‌ای وسط افزودن
await cb(OWNER, "cm:a:h"); sent.length = 0; await cb(OWNER, "cm:c");
ok("«انصراف» button clears the add session", !raw.prepare("SELECT 1 FROM admin_sessions").get() && /لغو شد/.test(lastView().text));

// ۱۱. /jozve_remove: ردیف فهرست + ایندکس جستجو (پیام کانال می‌مونه)
const phys = raw.prepare("SELECT id, channel_msg_id FROM jozve_files WHERE course = 'فیزیک ۱'").get();
ok("/jozve_remove setup: the added note is indexed", !!chIdx(phys.channel_msg_id));
sent.length = 0; await cb(OWNER, `jrm:y:${phys.id}`);
ok("/jozve_remove deletes the row and its search index entry, keeps the channel post", !raw.prepare("SELECT 1 FROM jozve_files WHERE id = ?").get(phys.id) && !chIdx(phys.channel_msg_id) && raw.prepare("SELECT COUNT(*) n FROM group_file_tokens WHERE file_id NOT IN (SELECT id FROM group_files)").get().n === 0 && calls("deleteMessage").every((x) => x.message_id !== phys.channel_msg_id));
ok("group-sourced rows still untouched at the end", grpSnap() === grpBefore);

// ۱۰. کپشن ساخته‌شده همون فرمتیه که پارسر کانال می‌خونه
const roundTrip = [["note", { course: "ریاضی", professor: "احمدی", title: "فصل ۱" }], ["exam", { course: "ریاضی", professor: "احمدی", title: "۱۴۰۴" }], ["course", { course: "پایتون", professor: "رضایی" }], ["channel", { course: "ریاضیات", professor: "ترجمه" }]];
ok("buildCaption round-trips through parseCaption for every kind", roundTrip.every(([k, r]) => { const p = parseCaption(buildCaption(k, r)); return p.kind === k && p.course === r.course && p.professor === r.professor && (p.title || "") === (r.title || ""); }));

console.log(fails ? `FAILED ${fails}` : "ALL PASSED"); process.exit(fails ? 1 : 0);
