// ایندکس‌های کوئری‌های پرخواندن: هیچ‌کدام نباید اسکن کامل جدول شوند
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath as __ftp } from "node:url";
const WORKER = __ftp(new URL("..", import.meta.url));
const schema = readFileSync(WORKER + "schema.sql", "utf8");
const raw = new DatabaseSync(":memory:");
raw.exec(schema);
raw.exec(schema); // اعمال دوباره بدون خطا
let fails = 0; const ok = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
const plan = (sql, ...args) => raw.prepare("EXPLAIN QUERY PLAN " + sql).all(...args).map((r) => r.detail).join(" | ");
const del = plan("DELETE FROM update_queue WHERE state = 'done' AND at_utc < ?", 1);
ok("DELETE done-updates uses update_queue_state_at", del.includes("update_queue_state_at") && !del.includes("SCAN"));
const mx = plan("SELECT MAX(ran_at_utc) AS t FROM scrape_runs WHERE source = ? AND ok = 1", "bale");
ok("sourceStatus MAX uses scrape_runs_source_ok", mx.includes("scrape_runs_source_ok") && !mx.includes("SCAN"));
const ex = plan("SELECT id FROM scrape_batches WHERE state = 'pending' AND expires_utc < ?", 1);
ok("expireBatches uses scrape_batches_state_expires", ex.includes("scrape_batches_state_expires") && !ex.includes("SCAN"));
const cnt = plan("SELECT COUNT(*) AS n FROM scrape_runs WHERE source = ? AND channel = ?", "bale", "x");
ok("ingest first-run COUNT uses scrape_runs_source_channel", cnt.includes("scrape_runs_source_channel") && !cnt.includes("SCAN"));
// جزوه‌های گروه: هر پرسش و هر ثبت فایل
const gtag = plan("SELECT id, source, chat_id, message_id, file_name, caption, course FROM group_files WHERE course > '' ORDER BY course LIMIT ?", 500);
ok("tagged files for DM menu use group_files_course", gtag.includes("group_files_course") && !gtag.includes("SCAN"));
const tok = plan("SELECT DISTINCT file_id FROM group_file_tokens WHERE token >= ? AND token < ? LIMIT ?", "a", "a\uffff", 200);
ok("jozve search prefix uses group_file_tokens primary key", tok.includes("PRIMARY KEY") && !tok.includes("SCAN"));
const gid = plan("SELECT id FROM group_files WHERE chat_id = ? AND message_id = ?", "-1", 1);
ok("group file lookup uses its unique index", gid.includes("INDEX") && !gid.includes("SCAN"));
const mfg = plan("DELETE FROM metro_messages WHERE chat_id = ? AND message_id = ?", 1, 2);
ok("welcome unschedule uses metro_messages primary key", mfg.includes("INDEX") && !mfg.includes("SCAN"));
const mcl = plan("SELECT chat_id, message_id FROM metro_messages WHERE delete_at_utc <= ? ORDER BY delete_at_utc LIMIT ?", 1, 15);
ok("minute cleanup uses metro_messages_delete_at", mcl.includes("metro_messages_delete_at") && !mcl.includes("SCAN"));
const mdl = plan("DELETE FROM metro_messages WHERE (chat_id = ? AND message_id = ?) OR (chat_id = ? AND message_id = ?)", 1, 2, 3, 4);
ok("cleanup bulk delete uses metro_messages primary key", mdl.includes("INDEX") && !mdl.includes("SCAN"));
const gin = plan("SELECT id, source, chat_id, message_id, file_name, caption, file_key FROM group_files WHERE id IN (?,?,?)", 1, 2, 3);
ok("search results fetch uses group_files primary key", gin.includes("PRIMARY KEY") && !gin.includes("SCAN"));
const gkey = plan("SELECT id FROM group_files WHERE file_key = ? AND id < ? ORDER BY id DESC LIMIT 5", "k", 9);
ok("re-posted file lookup uses group_files_key", gkey.includes("group_files_key") && !gkey.includes("SCAN"));
const gcp = plan("SELECT token, ? FROM group_file_tokens WHERE file_id = ?", 1, 2);
ok("token copy uses group_file_tokens_file", gcp.includes("group_file_tokens_file") && !gcp.includes("SCAN"));
// فایل‌های بی‌نشون: هر پیام متنی گروه یه بار این جدول رو می‌خونه
const gp1 = plan("SELECT file_id, at_utc FROM group_pending WHERE chat_id = ? AND user_id = ? LIMIT 10", "-1", 5);
ok("pending lookup uses group_pending primary key", gp1.includes("PRIMARY KEY") && !gp1.includes("SCAN"));
const gp2 = plan("DELETE FROM group_pending WHERE chat_id = ? AND user_id = ? AND at_utc < ?", "-1", 5, 1);
ok("pending cleanup uses group_pending primary key", gp2.includes("PRIMARY KEY") && !gp2.includes("SCAN"));
const gp3 = plan("SELECT caption FROM group_files WHERE id = ?", 1);
ok("file caption read uses group_files primary key", gp3.includes("PRIMARY KEY") && !gp3.includes("SCAN") || gp3.includes("INTEGER PRIMARY KEY"));
const bmiss = plan("SELECT id, chat_id, message_id FROM group_files WHERE course > '' AND source = 'group' AND id NOT IN (SELECT file_id FROM group_file_backup) LIMIT 1");
ok("tagged-without-backup uses group_files_course", bmiss.includes("group_files_course") && !/SCAN group_files\b/.test(bmiss));
const bdue = plan("SELECT file_id, orig_chat, orig_msg_id, backup_chat, backup_msg_id FROM group_file_backup WHERE moved_msg_id = 0 AND checked_utc < ? ORDER BY checked_utc LIMIT ?", 1, 2);
const bin = plan("UPDATE group_file_backup SET checked_utc = ? WHERE file_id IN (?,?,?)", 1, 1, 2, 3);
ok("batch checked_utc update uses primary key", !bin.includes("SCAN"));
ok("backup probe due uses group_file_backup_due", bdue.includes("group_file_backup_due") && !bdue.includes("SCAN"));
// /tag دوباره و /untag: پاک‌کردن کلمه‌های یه فایل و خود فایل
const gdt = plan("DELETE FROM group_file_tokens WHERE file_id = ?", 1);
ok("retag/untag token delete uses group_file_tokens_file", gdt.includes("group_file_tokens_file") && !gdt.includes("SCAN"));
const gdf = plan("DELETE FROM group_files WHERE id = ?", 1);
ok("untag file delete uses group_files primary key", !gdf.includes("SCAN"));
// مدیریت محتوای مالک (content_admin.js): فهرست صفحه‌ای با کلید شناسه، نمای مورد، ویرایش، حذف، ردیف تازه
for (const t of ["jozve_files", "exam_files", "book_files", "course_files", "channel_files"]) {
  const q = {
    "page older": plan(`SELECT id, course, professor, title FROM ${t} WHERE id < ? ORDER BY id DESC LIMIT ?`, 10, 9),
    "page newer": plan(`SELECT id, course, professor, title FROM ${t} WHERE id > ? ORDER BY id LIMIT ?`, 10, 9),
    "has newer": plan(`SELECT id FROM ${t} WHERE id > ? ORDER BY id LIMIT 1`, 10),
    "has older": plan(`SELECT id FROM ${t} WHERE id < ? ORDER BY id DESC LIMIT 1`, 10),
    "item": plan(`SELECT id, course, professor, title, file_name, channel_msg_id FROM ${t} WHERE id = ?`, 1),
    "by channel msg": plan(`SELECT id, course, professor, title, file_name, channel_msg_id FROM ${t} WHERE channel_msg_id = ?`, 1),
    "update": plan(`UPDATE ${t} SET professor = ? WHERE id = ?`, "x", 1),
    "delete": plan(`DELETE FROM ${t} WHERE id = ?`, 1),
  };
  for (const [name, p] of Object.entries(q)) ok(`content manage ${t} ${name} uses an index (no SCAN)`, !p.includes("SCAN") && /SEARCH|PRIMARY KEY|INDEX/.test(p));
}
// هم‌سان‌سازی ایندکس جستجو با ویرایش/حذف از پیوی و /jozve_remove (group_files.js: channelIndexId، dropChannelIndex، syncChannelIndex)
const chix = plan("SELECT id FROM group_files WHERE chat_id = ? AND message_id = ? AND source = 'channel'", "-1", 1);
ok("channel index lookup uses group_files (chat_id, message_id) unique index", chix.includes("INDEX") && !chix.includes("SCAN"));
const chfn = plan("SELECT file_name FROM group_files WHERE id = ?", 1);
ok("channel index file_name read uses group_files primary key", !chfn.includes("SCAN") && /PRIMARY KEY/.test(chfn));
const chup = plan("UPDATE group_files SET caption = ? WHERE id = ?", "x", 1);
ok("channel index caption update uses group_files primary key", !chup.includes("SCAN") && /PRIMARY KEY/.test(chup));
const chtk = plan("DELETE FROM group_file_tokens WHERE file_id = ?", 1);
ok("channel index token delete uses group_file_tokens_file", chtk.includes("group_file_tokens_file") && !chtk.includes("SCAN"));
const chbk = plan("SELECT backup_chat, backup_msg_id FROM group_file_backup WHERE file_id = ?", 1);
ok("channel index backup lookup uses group_file_backup primary key", !chbk.includes("SCAN"));
const chbd = plan("DELETE FROM group_file_backup WHERE file_id = ?", 1);
ok("channel index backup delete uses group_file_backup primary key", !chbd.includes("SCAN"));
const jrmsel = plan("SELECT id, channel_msg_id FROM jozve_files WHERE id = ?", 1);
ok("/jozve_remove row read uses primary key", !jrmsel.includes("SCAN"));
const ccat = plan("SELECT category FROM course_categories WHERE course = ?", "x");
ok("content manage category lookup uses course_categories primary key", !ccat.includes("SCAN"));
// /tag تکراری: همون فایل با شناسه‌ی تلگرام یا اسم و حجم
const dk = plan("SELECT * FROM group_files WHERE file_key = ? AND id != ? AND course != '' ORDER BY id LIMIT 1", "k", 1);
ok("tag duplicate by file_key uses group_files_key", dk.includes("group_files_key") && !dk.includes("SCAN"));
const dm = plan(`SELECT g.* FROM group_file_meta m JOIN group_files g ON g.id = m.file_id
     WHERE m.name_key = ? AND m.file_size = ? AND m.file_id != ? AND g.course != '' ORDER BY g.id LIMIT 1`, "x", 5, 1);
ok("tag duplicate by name+size uses group_file_meta_name", dm.includes("group_file_meta_name") && !/SCAN (m|group_file_meta)\b/.test(dm) && !/SCAN g\b|SCAN group_files\b/.test(dm));
// لاگ تگ
for (const [n, q, a] of [
  ["tag log newest page", "SELECT * FROM group_tag_log WHERE id > ? ORDER BY id DESC LIMIT ?", [0, 9]],
  ["tag log older page", "SELECT * FROM group_tag_log WHERE id < ? ORDER BY id DESC LIMIT ?", [50, 9]],
  ["tag log prune", "DELETE FROM group_tag_log WHERE id <= ?", [5]],
  ["tag log row", "SELECT * FROM group_tag_log WHERE id = ?", [5]],
  ["tag still live check", "SELECT 1 FROM group_files WHERE id = ? AND course = ?", [1, "x"]],
  ["digest scan", "SELECT id, chat_id, message_id, file_name, caption, course, professor, date_utc FROM group_files WHERE id > ? ORDER BY id LIMIT ?", [1, 300]],
  ["digest tokens", "SELECT file_id, token FROM group_file_tokens WHERE file_id IN (?,?)", [1, 2]],
  ["miss upsert", "INSERT INTO group_miss (course_key, n, last_utc) VALUES (?, 1, ?) ON CONFLICT(course_key) DO UPDATE SET n = n + 1, last_utc = excluded.last_utc", ["x", 1]],
  ["album cleanup", "DELETE FROM group_album WHERE at_utc < ?", [5]],
  ["album siblings", "SELECT g.id, g.file_name, g.caption, g.course, g.professor FROM group_album a JOIN group_files g ON g.id = a.file_id WHERE a.chat_id = ? AND a.album_id = ? AND a.file_id != ? LIMIT 10", ["-1", "a", 1]],
]) { const pl = plan(q, ...a); ok(`${n} uses primary key`, !pl.includes("SCAN")); }
console.log(fails ? `FAILED ${fails}` : "ALL PASSED"); process.exit(fails ? 1 : 0);
