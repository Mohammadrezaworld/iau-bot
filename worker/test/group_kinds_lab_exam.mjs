// «گزارش کار» = فایل آز، «سوالات X» بی «نمونه» = نمونه سوال (اسکن خروجی گروه، ۱۹ آذر ۱۴۰۵)
import assert from "node:assert/strict";
import { parseJozveRequest, requestKind, dmSearchTerms } from "../src/group_files.js";
const p = (t) => parseJozveRequest(t);
assert.deepEqual(p("کسی گزارش کار آزمایشگاه فیزیک ۲ طالب زاده رو داره؟").slice(0, 3), ["ازمایشگاه", "فیزیک", "2"]);
assert.ok(p("دوستان كسي گزارش كار هاي از فيزيك ٢ رو داره؟").includes("ازمایشگاه"));
assert.ok(!dmSearchTerms("گزارش کار فیزیک 2").includes("گزارش"));
assert.ok(dmSearchTerms("گزارش کار فیزیک 2").includes("ازمایشگاه"));
assert.ok(p("سوالات سیستم دیجیتال شوکت مکرم رو کسی داره").includes("دیجیتال"));
assert.equal(requestKind("کسی سوالای ترم قبل ساختمان داده استاد جباری رو داره ؟"), "exam");
// گپ: «یه سوال داشتم»، «سوالاش»، «بعضی سوالات فرق دارن»
assert.equal(p("یه سوال داشتم کسی میدونه کلاس کجاست؟"), null);
assert.equal(p("با تقوی نظریه زبان برداشتم اونو تجربه داری سوالاش و..."), null);
assert.equal(p("تو زبان پیش بعضی سوالات فرق دارن.همه یکسان نیس ولی خیلی راحته"), null);
console.log("PASS group_kinds_lab_exam");

// جستجو: «گزارش کار» بی اسم درس، یا با درسی که آز نداره، آز فیزیک نمیاره
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath } from "node:url";
const G = await import("../src/group_files.js");
const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(fileURLToPath(new URL("../schema.sql", import.meta.url)), "utf8"));
const wrap = (sql) => { const make = (a) => ({ first: async () => raw.prepare(sql).get(...a) ?? null, all: async () => ({ results: raw.prepare(sql).all(...a) }), run: async () => ({ meta: {} }) }); return { ...make([]), bind: (...a) => make(a) }; };
const env = { DB: { prepare: wrap } };
const add = (id, name) => {
  raw.prepare("INSERT INTO group_files (id,source,chat_id,message_id,file_name,caption,file_key,date_utc) VALUES (?,?,?,?,?,?,?,1)").run(id, "group", "-100555", id, name, "", "k" + id);
  for (const t of G.fileTokens({ file_name: name, caption: "", course: "", professor: "" })) raw.prepare("INSERT OR IGNORE INTO group_file_tokens (token,file_id) VALUES (?,?)").run(t, id);
};
add(1, "گزارش کار آزمایشگاه فیزیک 2.docx");
add(2, "جزوه معماری کامپیوتر.pdf");
const ask = async (t) => { const terms = p(t); return terms && terms.length ? (await G.searchFiles(env, terms, G.requestKind(t))).map((r) => r.id) : []; };
assert.deepEqual(await ask("کسی گزارش کار آز فیزیک ۲ رو داره؟"), [1]);
assert.deepEqual(await ask("گزارش کارهاشو اگه دارین بفرستین"), []);
assert.deepEqual(await ask("کسی گزارش کار های ازمایشگاه معماری رو داره؟"), []);
console.log("PASS group_kinds_lab_exam search");
