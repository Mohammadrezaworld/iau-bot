// ورود یک‌باره‌ی جزوه‌های فعلی گروه از خروجی JSON تلگرام دسکتاپ (بدون فایل‌ها) به ایندکس جستجو.
//
// ۱. Telegram Desktop → گروه → ⋮ → Export chat history → Format: JSON، همه‌ی تیک‌های رسانه برداشته شوند
// ۲. node worker/scripts/import_group_export.mjs result.json --review review.csv > group_import.sql
//    group_import.sql: همه‌ی فایل‌ها (فقط INSERT OR IGNORE؛ اجرای دوباره بی‌اثره)
//    review.csv: فایل‌هایی که اسمشون عدد یا نامفهومه (--review-all: همه‌ی بی‌کپشن‌ها هم)، با پیشنهاد از
//    پیام‌های اطراف (پیامی که فایل جوابش بوده، جواب‌ها، متن همان فرستنده تا ۵ دقیقه)؛ ستون‌های «درس» و «استاد» رو پر کن.
//    فایل بی‌ربط (جزوه نیست): توی ستون «درس» فقط - بنویس تا از ایندکس حذف بشه. ردیف خالی دست نمی‌خوره.
// ۳. node worker/scripts/import_group_export.mjs result.json --labels review.csv [--drop-unlabeled] > group_import.sql
//    (کپشن نوشته‌شده توی ستون «کپشن» جای کپشن اصلی رو می‌گیره)
//    همون SQL به‌اضافه‌ی درس و استاد (UPDATE) و حذف ردیف‌های «-».
// ۴. بعد از بررسی و تأیید: cd worker && npx wrangler d1 execute iaut-db --remote --file=../group_import.sql
//    (شناسه‌ی گروه فرق داره؟ --chat-id -100xxxxxxxxxx)
import { readFileSync, writeFileSync } from "node:fs";
import { groupDocOf, fileTokens, weakFileName, isBulletin, nameKey } from "../src/group_files.js";

const args = process.argv.slice(2);
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const file = args.find((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
if (!file) {
  console.error("استفاده: node worker/scripts/import_group_export.mjs result.json [--review review.csv] [--labels review.csv] [--chat-id -100…]");
  process.exit(2);
}

const data = JSON.parse(readFileSync(file, "utf8"));
const chatId = opt("--chat-id") || (String(data.id || "").startsWith("-") ? String(data.id) : `-100${data.id}`);
if (!/^-100\d{1,20}$/.test(chatId)) {
  console.error(`شناسه‌ی گروه نامعتبره: ${chatId} (با --chat-id بده)`);
  process.exit(2);
}
const link = (id) => `https://t.me/c/${chatId.slice(4)}/${id}`;

// CSV ساده با پشتیبانی از "…" (خروجی اکسل و Google Sheets)
function parseCsv(text) {
  const rows = []; let row = []; let cell = ""; let q = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
const HEAD = ["message_id", "لینک", "تاریخ", "نام فایل", "کپشن", "دلیل", "پیشنهاد از پیام‌های اطراف", "درس", "استاد"];
const REVIEW_ALL = args.includes("--review-all"); // بی‌کپشن‌های با اسم واضح هم توی فهرست بیان

// برچسب‌های دستی: message_id → { course, professor, caption, skip }
// ستون «کپشن» اگه با کپشن خروجی فرق کنه جایگزینش می‌شه (متن جستجو و اسم دکمه).
// --drop-unlabeled: ردیفی که نه درس/استاد داره نه کپشن تازه (خالی یا همون اسم فایل) حذف می‌شه.
const DROP_UNLABELED = args.includes("--drop-unlabeled");
const labels = new Map();
if (opt("--labels")) {
  const rows = parseCsv(readFileSync(opt("--labels"), "utf8"));
  const h = rows.shift() || [];
  const iId = h.indexOf("message_id"), iC = h.indexOf("درس"), iP = h.indexOf("استاد");
  const iCap = h.indexOf("کپشن"), iName = h.indexOf("نام فایل");
  if (iId < 0 || iC < 0 || iP < 0) { console.error("ستون‌های message_id، درس و استاد پیدا نشد"); process.exit(2); }
  for (const r of rows) {
    const id = Number(r[iId]);
    const course = String(r[iC] || "").trim(), professor = String(r[iP] || "").trim();
    const cap = iCap >= 0 ? String(r[iCap] || "").trim() : "";
    const newCaption = cap && cap !== String(r[iName] || "").trim() ? cap : "";
    if (!Number.isSafeInteger(id)) continue;
    if (course === "-") { labels.set(id, { skip: true }); continue; }
    if (!course && !professor && !newCaption) { if (DROP_UNLABELED) labels.set(id, { skip: true }); continue; }
    labels.set(id, { course, professor, caption: newCaption });
  }
}

// متن پیام در خروجی تلگرام یا رشته است یا آرایه‌ای از تکه‌ها
const textOf = (t) => (Array.isArray(t) ? t.map((p) => (typeof p === "string" ? p : p.text || "")).join("") : String(t || ""));
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const where = (id) => `chat_id = ${q(chatId)} AND message_id = ${Number(id)}`;

// پیام‌های متنی اطراف یک فایل، برای پیشنهاد درس/استاد: پیامی که فایل جوابش بوده، جواب‌هایی که به فایل داده شده،
// و متن همان فرستنده تا ۵ دقیقه قبل یا بعد
const msgs = (data.messages || []).filter((m) => m.type === "message");
const byId = new Map(msgs.map((m, i) => [m.id, i]));
const repliesTo = new Map();
for (const m of msgs) if (m.reply_to_message_id) {
  if (!repliesTo.has(m.reply_to_message_id)) repliesTo.set(m.reply_to_message_id, []);
  repliesTo.get(m.reply_to_message_id).push(m);
}
const plain = (m) => (m && !m.file_name && !m.media_type && !m.photo ? textOf(m.text).trim() : "");
function contextOf(m) {
  const parts = [];
  const add = (t) => { t = t.replace(/\s+/g, " ").trim(); if (t && t.length <= 200 && !parts.includes(t)) parts.push(t); };
  if (m.reply_to_message_id && byId.has(m.reply_to_message_id)) add(plain(msgs[byId.get(m.reply_to_message_id)]));
  for (const r of repliesTo.get(m.id) || []) add(plain(r));
  const i = byId.get(m.id);
  const t0 = Number(m.date_unixtime) || 0;
  for (const j of [i - 1, i + 1, i - 2, i + 2, i - 3, i + 3]) {
    const o = msgs[j];
    if (!o || o.from_id !== m.from_id || Math.abs((Number(o.date_unixtime) || 0) - t0) > 300) continue;
    add(plain(o));
  }
  return parts.slice(0, 3).join(" / ");
}

const out = ["-- ورود جزوه‌های گروه از خروجی تلگرام دسکتاپ", `-- گروه: ${chatId}`];
const review = [HEAD.map(csvCell).join(",")];
let n = 0, weak = 0, labeled = 0, skipped = 0;
for (const m of data.messages || []) {
  if (m.type !== "message" || (!m.file_name && !m.mime_type)) continue;
  if (m.media_type && m.media_type !== "document") continue; // ویدیو، صدا، استیکر و… نه
  const doc = groupDocOf({ document: { file_name: m.file_name || "", mime_type: m.mime_type || "" } });
  if (!doc) continue;
  const id = Number(m.id);
  const exportCaption = textOf(m.text).trim().slice(0, 1000);
  const date = Number(m.date_unixtime) || Math.floor(Date.parse(m.date) / 1000) || 0;
  const lab = labels.get(id);
  // «-» توی فهرست، یا بولتن (برنامه/شماره کلاس، بولتن معارف) که کپشن دستی نگرفته
  if ((lab && lab.skip) || (!(lab && lab.caption) && isBulletin(doc.file_name, exportCaption))) {
    out.push(`DELETE FROM group_file_tokens WHERE file_id IN (SELECT id FROM group_files WHERE ${where(id)});`);
    out.push(`DELETE FROM group_files WHERE ${where(id)};`);
    skipped += 1;
    continue;
  }
  const course = lab ? lab.course : "", professor = lab ? lab.professor : "";
  const caption = (lab && lab.caption) || exportCaption;
  out.push(
    `INSERT OR IGNORE INTO group_files (source, chat_id, message_id, file_name, caption, file_key, date_utc, course, professor) VALUES ('group', ${q(chatId)}, ${id}, ${q(doc.file_name)}, ${q(caption)}, '', ${date}, ${q(course)}, ${q(professor)});`
  );
  if (lab) {
    out.push(`UPDATE group_files SET course = ${q(course)}, professor = ${q(professor)}, caption = ${q(caption)} WHERE ${where(id)};`);
    out.push(`DELETE FROM group_file_tokens WHERE file_id IN (SELECT id FROM group_files WHERE ${where(id)});`);
    labeled += 1;
  }
  for (const t of fileTokens({ file_name: doc.file_name, caption, course, professor })) {
    out.push(`INSERT OR IGNORE INTO group_file_tokens (token, file_id) SELECT ${q(t)}, id FROM group_files WHERE ${where(id)};`);
  }
  // حجم و اسم برای تشخیص فایل تکراری در /tag (اکسپورت شناسه‌ی یکتای فایل نداره)
  if (Number(m.file_size) > 0) {
    out.push(`INSERT OR IGNORE INTO group_file_meta (file_id, file_size, name_key) SELECT id, ${Number(m.file_size)}, ${q(nameKey(doc.file_name))} FROM group_files WHERE ${where(id)};`);
  }
  n += 1;
  // فهرست بررسی دستی: اسم عددی/نامفهوم یا بدون کپشن
  const reasons = [];
  // پیش‌فرض: فقط اسم عددی/نامفهوم که کپشن معنی‌دار هم نداره (بی‌کپشن با اسم واضح با همون اسم پیدا می‌شه)؛ --review-all همه‌ی بی‌کپشن‌ها
  const weakName = weakFileName(doc.file_name);
  const weakCaption = !caption || caption === doc.file_name || weakFileName(caption);
  if (weakName) reasons.push("اسم نامفهوم");
  if (!caption) reasons.push("بدون کپشن");
  if (!lab && ((weakName && weakCaption) || (REVIEW_ALL && !caption))) {
    weak += 1;
    review.push([id, link(id), m.date || "", doc.file_name, caption, reasons.join(" و "), contextOf(m), course, professor].map(csvCell).join(","));
  }
}
process.stdout.write(out.join("\n") + "\n");
if (opt("--review")) writeFileSync(opt("--review"), "\uFEFF" + review.join("\n") + "\n");
console.error(`${n} فایل آماده‌ی ورود، ${weak} مورد برای بررسی دستی، ${labeled} برچسب درس/استاد، ${skipped} حذف.`);
