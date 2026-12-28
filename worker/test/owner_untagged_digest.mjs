// خلاصه‌ی هفتگی مالک: فایل‌های تازه‌ی بی‌اسم درس، فقط پیوی مالک، جمعه ۱۲:۰۰ تهران
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath } from "node:url";
const G = await import("../src/group_files.js");
const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(fileURLToPath(new URL("../schema.sql", import.meta.url)), "utf8"));
const stmt = (sql, a = []) => ({ first: async () => raw.prepare(sql).get(...a) ?? null, all: async () => ({ results: raw.prepare(sql).all(...a) }), run: async () => { raw.prepare(sql).run(...a); return { meta: {} }; } });
const env = { OWNER_ID: "5", TELEGRAM_BOT_TOKEN: "1:T", DB: { prepare: (sql) => ({ ...stmt(sql), bind: (...a) => stmt(sql, a) }) } };
const sent = [];
globalThis.fetch = async (u, o) => { sent.push({ m: String(u).split("/").pop(), ...JSON.parse(o.body) }); return Response.json({ ok: true, result: { message_id: 1 } }); };
const FRI = Date.UTC(2027, 0, 1, 8, 30) / 1000; // جمعه ۱ ژانویه ۲۰۲۷، ۰۸:۳۰ UTC
assert.equal(new Date(FRI * 1000).getUTCDay(), 5);
let id = 0;
const add = (name, caption = "", course = "", date = FRI - 3600, extraTok = null) => {
  id++;
  raw.prepare("INSERT INTO group_files (id,source,chat_id,message_id,file_name,caption,file_key,date_utc,course,professor) VALUES (?,?,?,?,?,?,?,?,?,'')").run(id, "group", "-1001949007506", 1000 + id, name, caption, "k" + id, date, course);
  for (const t of [...G.fileTokens({ file_name: name, caption, course, professor: "" }), ...(extraTok || [])]) raw.prepare("INSERT OR IGNORE INTO group_file_tokens (token,file_id) VALUES (?,?)").run(t, id);
};
add("1_25966675096.pdf");                 // 1 بی‌نام: میاد
add("جزوه ریاضی ۱.pdf");                  // 2 درس داره: نمیاد
add("scan.pdf", "", "جزوه فیزیک ۲");      // 3 تگ خورده: نمیاد
add("derivate.pdf", "", "", FRI - 3600, ["ریاضی", "1"]); // 4 از آلبوم درس گرفته: نمیاد
add("", "اینم");                          // 5 عکس بی‌درس: میاد
add("old.pdf", "", "", FRI - 30 * 86400); // 6 قدیمی، اولین بار: نمیاد
// خارج از زمان: هیچی
assert.deepEqual(await G.sendUntaggedDigest(env, FRI + 60), { skipped: true });
assert.deepEqual(await G.sendUntaggedDigest(env, FRI - 86400), { skipped: true });
const r = await G.sendUntaggedDigest(env, FRI);
assert.equal(r.sent, 2);
assert.equal(sent.length, 1);
assert.equal(String(sent[0].chat_id), "5");
assert.ok(sent[0].text.includes("1_25966675096.pdf") && sent[0].text.includes("https://t.me/c/1949007506/1001"));
assert.ok(sent[0].text.includes("https://t.me/c/1949007506/1005"));
assert.ok(!sent[0].text.includes("1002") && !sent[0].text.includes("1003") && !sent[0].text.includes("1004") && !sent[0].text.includes("old.pdf"));
// همون جمعه دوباره: نه؛ هفته‌ی بعد فقط فایل‌های جدید
assert.deepEqual(await G.sendUntaggedDigest(env, FRI), { skipped: true });
add("IMG_2.pdf", "", "", FRI + 86400);
sent.length = 0;
assert.equal((await G.sendUntaggedDigest(env, FRI + 7 * 86400)).sent, 1);
assert.ok(sent[0].text.includes("IMG_2.pdf") && !sent[0].text.includes("1_25966675096"));
// هفته‌ی بی‌فایل: پیامی نمی‌ره
sent.length = 0;
assert.equal((await G.sendUntaggedDigest(env, FRI + 14 * 86400)).sent, 0);
assert.equal(sent.length, 0);
console.log("PASS owner_untagged_digest");

// ---- درس‌های بی‌فایل: فقط کلید درس و شمارش، توی همون خلاصه، بعدش پاک
{
  const k = G.missCourseKey;
  assert.equal(k("کسی جزوه ریاضی ۱ استاد سلیمی داره؟", "jozve"), "ریاضی 1");
  assert.equal(k("نمونه سوال گسسته جلوداری کسی داره؟", "exam"), "گسسته · نمونه سوال");
  assert.equal(k("کسی گزارش کار فیزیک ۲ داره؟", "jozve"), "فیزیک 2 · آز");
  assert.equal(k("امتحانات مجازی میشه یا نه؟", "exam"), "");
  assert.equal(k("سلام خوبین", "jozve"), "");
  await G.recordMiss(env, "کسی جزوه ریاضی ۱ استاد سلیمی داره؟");
  await G.recordMiss(env, "جزوه ریاضی 1 کسی داره؟");
  await G.recordMiss(env, "نمونه سوال گسسته کسی داره", "exam");
  await G.recordMiss(env, "سلام خوبین");
  const rows = raw.prepare("SELECT * FROM group_miss ORDER BY n DESC").all();
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].course_key, rows[0].n], ["ریاضی 1", 2]);
  assert.ok(!JSON.stringify(rows).includes("سلیمی"), "اسم استاد و متن پیام ذخیره نمی‌شه");
  sent.length = 0;
  const r = await G.sendUntaggedDigest(env, FRI + 21 * 86400);
  assert.equal(r.sent, 0); assert.equal(r.misses, 2);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes("• ریاضی 1 — 2 بار") && sent[0].text.includes("گسسته · نمونه سوال"));
  assert.ok(!sent[0].text.includes("اسم درس ندارن"));
  assert.equal(raw.prepare("SELECT COUNT(*) n FROM group_miss").get().n, 0);
  console.log("PASS owner_missed_courses");
}
