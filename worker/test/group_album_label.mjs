// آلبوم: فایل‌های بی‌اسم درس اسم درس فایل هم‌آلبومشون رو می‌گیرن (آلبوم ریاضی ۱، ۷ دی ۱۴۰۵)
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath } from "node:url";
const G = await import("../src/group_files.js");
const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(fileURLToPath(new URL("../schema.sql", import.meta.url)), "utf8"));
const stmt = (sql, a = []) => ({ first: async () => raw.prepare(sql).get(...a) ?? null, all: async () => ({ results: raw.prepare(sql).all(...a) }), run: async () => { const r = raw.prepare(sql).run(...a); return { meta: { changes: Number(r.changes) } }; } });
const env = { DB: { prepare: (sql) => ({ ...stmt(sql), bind: (...a) => stmt(sql, a) }), batch: async (ss) => { for (const s of ss) await s.run(); return []; } } };
const chat = { id: -100555, type: "supergroup" };
let mid = 0;
const send = (name, album, caption = "") => G.indexGroupMessage(env, { message_id: ++mid, date: 1000, chat, from: { id: 7 }, media_group_id: album, caption, document: { file_name: name, file_unique_id: "u" + mid, file_size: 100 + mid, mime_type: "application/pdf" } });
const tok = (name) => raw.prepare("SELECT t.token FROM group_file_tokens t JOIN group_files g ON g.id = t.file_id WHERE g.file_name = ?").all(name).map((r) => r.token);
// بی‌اسم درس اول، فایل با اسم درس بعد؛ و برعکس
await send("derivate.pdf", "A1");
await send("جزوه ریاضی ۱ .pdf", "A1");
await send("هوپیتال.pdf", "A1");
assert.ok(tok("derivate.pdf").includes("ریاضی") && tok("derivate.pdf").includes("1"), "قبلی از بعدی");
assert.ok(tok("هوپیتال.pdf").includes("ریاضی"), "بعدی از قبلی");
// فایلی که خودش درس داره دست نمی‌خوره؛ آلبوم دیگه هم اثری نداره
await send("جزوه فیزیک 2.pdf", "A1");
assert.ok(!tok("جزوه فیزیک 2.pdf").includes("ریاضی"));
await send("hyperbolic.pdf", "B2");
assert.ok(!tok("hyperbolic.pdf").includes("ریاضی"));
// بدون آلبوم مثل قبل
await send("exponantiol.pdf", undefined);
assert.ok(!tok("exponantiol.pdf").includes("ریاضی"));
// جستجو حالا فایل‌های آلبوم رو برای «جزوه ریاضی ۱» میاره
const ids = (await G.searchFiles(env, ["ریاضی", "1"])).map((r) => r.file_name);
assert.ok(ids.includes("derivate.pdf") && ids.includes("هوپیتال.pdf"), JSON.stringify(ids));
console.log("PASS group_album_label");
