// ورود یک‌باره‌ی جزوه‌های قدیمی گروه از خروجی JSON تلگرام دسکتاپ (بدون فایل‌ها) به ایندکس جستجو.
// خروجی: فایل SQL که فقط INSERT OR IGNORE داره (اجرای دوباره بی‌اثره و چیزی پاک نمی‌کنه).
//
// ۱. Telegram Desktop → گروه → ⋮ → Export chat history → فقط Format: JSON (همه‌ی تیک‌های رسانه برداشته شوند)
// ۲. node worker/scripts/import_group_export.mjs path/to/result.json > group_import.sql
//    (اگه شناسه‌ی گروه با -100 شروع نمی‌شه یا فرق داره: --chat-id -100xxxxxxxxxx)
// ۳. بعد از بررسی و تأیید: cd worker && npx wrangler d1 execute iaut-db --remote --file=../group_import.sql
import { readFileSync } from "node:fs";
import { groupDocOf, tokensOf } from "../src/group_files.js";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const chatArg = args.includes("--chat-id") ? args[args.indexOf("--chat-id") + 1] : null;
if (!file) {
  console.error("استفاده: node worker/scripts/import_group_export.mjs result.json [--chat-id -100…]");
  process.exit(2);
}

const data = JSON.parse(readFileSync(file, "utf8"));
const chatId = chatArg || (String(data.id || "").startsWith("-") ? String(data.id) : `-100${data.id}`);
if (!/^-100\d{1,20}$/.test(chatId)) {
  console.error(`شناسه‌ی گروه نامعتبره: ${chatId} (با --chat-id بده)`);
  process.exit(2);
}

// متن پیام در خروجی تلگرام یا رشته است یا آرایه‌ای از تکه‌ها
const textOf = (t) => (Array.isArray(t) ? t.map((p) => (typeof p === "string" ? p : p.text || "")).join("") : String(t || ""));
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

const out = ["-- ورود جزوه‌های قدیمی گروه از خروجی تلگرام دسکتاپ", `-- گروه: ${chatId}`];
let n = 0;
for (const m of data.messages || []) {
  if (m.type !== "message" || (!m.file_name && !m.mime_type)) continue;
  if (m.media_type && m.media_type !== "document") continue; // ویدیو، صدا، استیکر و… نه
  const doc = groupDocOf({ document: { file_name: m.file_name || "", mime_type: m.mime_type || "" } });
  if (!doc) continue;
  const caption = textOf(m.text).slice(0, 1000);
  const date = Number(m.date_unixtime) || Math.floor(Date.parse(m.date) / 1000) || 0;
  out.push(
    `INSERT OR IGNORE INTO group_files (source, chat_id, message_id, file_name, caption, file_key, date_utc) VALUES ('group', ${q(chatId)}, ${Number(m.id)}, ${q(doc.file_name)}, ${q(caption)}, '', ${date});`
  );
  const tokens = tokensOf(`${doc.file_name.replace(/\.[a-z0-9]{1,5}$/i, "")} ${caption}`);
  for (const t of tokens) {
    out.push(
      `INSERT OR IGNORE INTO group_file_tokens (token, file_id) SELECT ${q(t)}, id FROM group_files WHERE chat_id = ${q(chatId)} AND message_id = ${Number(m.id)};`
    );
  }
  n += 1;
}
process.stdout.write(out.join("\n") + "\n");
console.error(`${n} فایل آماده‌ی ورود شد.`);
