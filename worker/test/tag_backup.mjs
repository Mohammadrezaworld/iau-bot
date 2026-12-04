// بکاپ /tag: کپی به کانال خصوصی، چک ۶ ساعته، انتقال به کانال عمومی فقط وقتی پست گروه پاک شده
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath as __ftp } from "node:url";
const WORKER = __ftp(new URL("..", import.meta.url));
const worker = (await import(WORKER + "src/index.js")).default;
const { webhookSecret } = await import(WORKER + "src/telegram.js");
const { checkTaggedBackups: ctb, fileLink, BACKUP_CHECK_EVERY, BACKUP_RUN_MINUTE } = await import(WORKER + "src/group_files.js");
const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(WORKER + "schema.sql", "utf8"));
const db = { async batch(stmts) { const out = []; for (const st of stmts) out.push(await st.run()); return out; }, prepare(sql) { const st = raw.prepare(sql); const run = (...a) => { const r = st.run(...a); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }; return { bind: (...a) => ({ first: async () => st.get(...a) ?? null, all: async () => ({ results: st.all(...a) }), run: async () => run(...a) }), first: async () => st.get() ?? null, all: async () => ({ results: st.all() }), run: async () => run() }; } };
const sent = []; let mid = 900; const deleted = new Set();
globalThis.fetch = async (u, o) => {
  const m = String(u).split("/").pop(); const b = o && o.body ? JSON.parse(o.body) : {};
  sent.push({ m, ...b });
  if (m === "copyMessage" && deleted.has(`${b.from_chat_id}:${b.message_id}`))
    return new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: message to copy not found" }), { status: 400, headers: { "content-type": "application/json" } });
  if (m === "copyMessages") { const res = b.message_ids.filter((id) => !deleted.has(`${b.from_chat_id}:${id}`)).map(() => ({ message_id: ++mid })); return Response.json({ ok: true, result: res }); }
  if (m === "getChatMember") return Response.json({ ok: true, result: { status: "member" } });
  return Response.json({ ok: true, result: { message_id: ++mid } });
};
const GROUP = { id: -100555, type: "supergroup" };
const env = { TELEGRAM_BOT_TOKEN: "1:T", OWNER_ID: "5", JOZVE_CHANNEL: "-1004434418889", JOZVE_PUBLIC_USERNAME: "iautcloud", BACKUP_CHANNEL: "6093339877", DB: db };
const secret = await webhookSecret(env);
const hook = (u) => worker.fetch(new Request("https://x/tg-webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(u) }), env);
raw.exec("INSERT INTO settings (key,value) VALUES ('group_id','-100555')");
const checkTaggedBackups = (e, now) => ctb(e, now, true);
let fails = 0; const ok = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
const doc = { message_id: 700, date: 1000, from: { id: 405 }, document: { file_name: "madar.pdf", mime_type: "application/pdf", file_unique_id: "u700" } };

let upd = 1;
await hook({ update_id: upd++, message: { message_id: 701, date: 1100, chat: GROUP, from: { id: 405 }, text: "/tag جزوه مدار الکتریکی استاد سرهنگ زاده", reply_to_message: doc } });
const bk = raw.prepare("SELECT * FROM group_file_backup").all();
ok("/tag copies the file to the private backup channel (-100 added)", bk.length === 1 && sent.some((x) => x.m === "copyMessage" && x.chat_id === "-1006093339877" && x.from_chat_id === "-100555" && x.message_id === 700));
ok("nothing is copied to the public channel at /tag time", !sent.some((x) => x.m === "copyMessage" && x.chat_id === "-1004434418889"));
const fid = bk[0].file_id;
ok("backup copy carries the /tag label as caption", sent.some((x) => x.m === "copyMessage" && x.chat_id === "-1006093339877" && x.caption === "📚 جزوه مدار الکتریکی استاد سرهنگ زاده"));

// re-/tag: no second backup
sent.length = 0;
await hook({ update_id: upd++, message: { message_id: 702, date: 1200, chat: GROUP, from: { id: 405 }, text: "/tag جزوه مدار الکتریکی استاد سرهنگ زاده", reply_to_message: doc } });
sent.length = 0;
await hook({ update_id: upd++, message: { message_id: 703, date: 1250, chat: GROUP, from: { id: 405 }, text: "/tag جزوه مدار استاد سرهنگ زاده", reply_to_message: doc } });
ok("re-/tag with a new label edits the backup caption", sent.some((x) => x.m === "editMessageCaption" && x.chat_id === "-1006093339877" && x.message_id === bk[0].backup_msg_id && x.caption === "📚 جزوه مدار استاد سرهنگ زاده") && !sent.some((x) => x.m === "copyMessage"));
await hook({ update_id: upd++, message: { message_id: 704, date: 1260, chat: GROUP, from: { id: 405 }, text: "/tag جزوه مدار الکتریکی استاد سرهنگ زاده", reply_to_message: doc } });
ok("re-/tag keeps the single backup", raw.prepare("SELECT COUNT(*) n FROM group_file_backup").get().n === 1 && !sent.some((x) => x.m === "copyMessage"));

// چک قبل از ۶ ساعت: کاری نمی‌کنه
sent.length = 0;
let r = await checkTaggedBackups(env, bk[0].checked_utc + 60);
ok("no probe before 6 hours", r.checked === 0 && !sent.some((x) => /^copyMessages?$/.test(x.m)));

// بعد از ۶ ساعت، پست هنوز هست: کپی آزمایشی و پاک‌کردنش، لینک همون گروه
sent.length = 0;
const t1 = bk[0].checked_utc + BACKUP_CHECK_EVERY + 5;
r = await checkTaggedBackups(env, t1);
const probe = sent.find((x) => x.m === "copyMessages");
ok("batch probe: one copyMessages silently to backup, then one deleteMessages", probe && probe.chat_id === "-1006093339877" && probe.disable_notification === true && sent.filter((x) => x.m === "copyMessages").length === 1 && sent.some((x) => x.m === "deleteMessages" && x.chat_id === "-1006093339877") && !sent.some((x) => x.m === "copyMessage"));
ok("file still links to the group post", fileLink(env, raw.prepare("SELECT * FROM group_files WHERE id = ?").get(fid)) === "https://t.me/c/555/700");

// پست گروه پاک شد: از بکاپ به iautcloud با کپشن تگ، لینک به کانال
deleted.add("-100555:700");
sent.length = 0;
r = await checkTaggedBackups(env, t1 + BACKUP_CHECK_EVERY + 5);
const mv = sent.find((x) => x.m === "copyMessage" && x.chat_id === "-1004434418889");
ok("deleted post: backup copied to the public channel with the tag caption", r.moved === 1 && mv && mv.from_chat_id === "-1006093339877" && /مدار الکتریکی/.test(mv.caption || ""));
const row = raw.prepare("SELECT * FROM group_files WHERE id = ?").get(fid);
ok("links now point to iautcloud", fileLink(env, row) === `https://t.me/iautcloud/${mv && mid}`);
sent.length = 0;
r = await checkTaggedBackups(env, t1 + 5 * BACKUP_CHECK_EVERY);
ok("moved file is not probed again", r.checked === 0 && sent.length === 0);

// ۵۰ فایل سالم: فقط ۲ درخواست تلگرام
for (let i = 0; i < 50; i++) raw.prepare("INSERT INTO group_file_backup (file_id, orig_chat, orig_msg_id, backup_chat, backup_msg_id, checked_utc) VALUES (?, '-100555', ?, '-1006093339877', ?, 0)").run(5000 + i, 3000 + i, 4000 + i);
sent.length = 0;
r = await checkTaggedBackups(env, t1 + 2 * BACKUP_CHECK_EVERY + 10);
ok("50 alive files checked with 2 Telegram calls", r.checked === 50 && sent.length === 2 && sent[0].message_ids.length === 50);
ok("message_ids are strictly increasing", sent[0].message_ids.every((v, i, a) => i === 0 || v > a[i - 1]));
// یکی از دسته پاک شد: فقط چندتا تکی، سقف ۴
deleted.add("-100555:3037");
sent.length = 0;
r = await checkTaggedBackups(env, t1 + 4 * BACKUP_CHECK_EVERY);
ok("one gone in batch: halving finds it, others marked checked, only it moved", r.moved === 1 && r.single === 1 && r.checked === 50 && sent.length <= 20 && raw.prepare("SELECT moved_msg_id FROM group_file_backup WHERE orig_msg_id = 3037").get().moved_msg_id > 0);
raw.exec("DELETE FROM group_file_backup WHERE file_id >= 5000");

// فایل تگ‌خورده‌ی قدیمی بی‌بکاپ: کران بکاپش می‌کنه
raw.exec("INSERT INTO group_files (source, chat_id, message_id, file_name, caption, date_utc, course) VALUES ('group','-100555',800,'x.pdf','تمرین مدار','1','تمرین مدار')");
sent.length = 0;
r = await checkTaggedBackups(env, t1 + 6 * BACKUP_CHECK_EVERY);
ok("cron backfill copy carries the label caption", sent.some((x) => x.m === "copyMessage" && x.message_id === 800 && x.caption === "📚 تمرین مدار"));
ok("old tagged file without backup gets one from the cron", r.backed === 1 && raw.prepare("SELECT COUNT(*) n FROM group_file_backup WHERE orig_msg_id = 800").get().n === 1);
// قدیمی که پستش قبلاً پاک شده: یه بار علامت می‌خوره و دیگه تکرار نمی‌شه
raw.exec("INSERT INTO group_files (source, chat_id, message_id, file_name, caption, date_utc, course) VALUES ('group','-100555',801,'y.pdf','z','1','z')");
deleted.add("-100555:801");
await checkTaggedBackups(env, t1 + 7 * BACKUP_CHECK_EVERY);
sent.length = 0;
r = await checkTaggedBackups(env, t1 + 8 * BACKUP_CHECK_EVERY);
ok("an old file already gone is not retried every minute", !sent.some((x) => x.m === "copyMessage" && x.message_id === 801));

// /untag پاک‌کردن بکاپ
const d2 = { message_id: 710, date: 1000, from: { id: 405 }, document: { file_name: "b.pdf", mime_type: "application/pdf", file_unique_id: "u710" } };
await hook({ update_id: upd++, message: { message_id: 711, date: 1100, chat: GROUP, from: { id: 405 }, text: "/tag جزوه ریاضی ۱", reply_to_message: d2 } });
const b2 = raw.prepare("SELECT * FROM group_file_backup WHERE orig_msg_id = 710").get();
sent.length = 0;
await hook({ update_id: upd++, message: { message_id: 712, date: 1200, chat: GROUP, from: { id: 405 }, text: "/untag", reply_to_message: d2 } });
ok("/untag deletes the backup copy", b2 && sent.some((x) => x.m === "deleteMessage" && x.chat_id === "-1006093339877" && x.message_id === b2.backup_msg_id) && !raw.prepare("SELECT * FROM group_file_backup WHERE orig_msg_id = 710").get());

// بدون BACKUP_CHANNEL: هیچ کاری
const env2 = { ...env, BACKUP_CHANNEL: "" };
ok("no backup channel set: cron skips", (await checkTaggedBackups(env2)).skipped === true);
// فقط دقیقه‌ی ۱۷ هر ساعت
const at = (m) => Date.UTC(2026, 11, 5, 3, m) / 1000;
ok("hourly gate: other minutes skip", (await ctb(env, at(BACKUP_RUN_MINUTE + 1))).skipped === true && !(await ctb(env, at(BACKUP_RUN_MINUTE))).skipped);

process.exit(fails ? 1 : 0);
