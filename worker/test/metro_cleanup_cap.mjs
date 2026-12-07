// کران دقیقه‌ای: پاک‌سازی پیام‌های موقت سقف داره (پلن رایگان: ۵۰ درخواست بیرونی و ۵۰ کوئری D1 در هر اجرا، مشترک با بقیه‌ی کارها)
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "fs";
import { fileURLToPath as __ftp } from "node:url";
const WORKER = __ftp(new URL("..", import.meta.url));
const { cleanupMetroMessages, METRO_CLEANUP_MAX } = await import(WORKER + "src/metro.js");
const raw = new DatabaseSync(":memory:");
raw.exec(readFileSync(WORKER + "schema.sql", "utf8"));
let queries = 0;
const db = { prepare(sql) { const st = raw.prepare(sql); const q = (a) => ({ first: async () => { queries++; return st.get(...a) ?? null; }, all: async () => { queries++; return { results: st.all(...a) }; }, run: async () => { queries++; const r = st.run(...a); return { meta: { changes: Number(r.changes) } }; } }); return { bind: (...a) => q(a), ...q([]) }; } };
let fetches = 0; const deleted = [];
globalThis.fetch = async (u, o) => { fetches++; const b = JSON.parse(o.body); deleted.push(b.message_id); return b.message_id === 3 ? Response.json({ ok: false, error_code: 400, description: "Bad Request: message to delete not found" }, { status: 400 }) : Response.json({ ok: true, result: true }); };
const env = { TELEGRAM_BOT_TOKEN: "1:T", DB: db };
let fails = 0; const ok = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
const now = Math.floor(Date.now() / 1000);
const ins = raw.prepare("INSERT INTO metro_messages (chat_id, message_id, delete_at_utc) VALUES (?, ?, ?)");
for (let i = 1; i <= 40; i++) ins.run(-100555, i, now - 1000 + i);
ins.run(-100555, 999, now + 600); // هنوز وقتش نشده
const n = await cleanupMetroMessages(env);
ok("cap is 15", METRO_CLEANUP_MAX === 15 && n === 15);
ok("one run: 15 Telegram calls and 2 D1 queries", fetches === 15 && queries === 2);
ok("oldest first", deleted[0] === 1 && deleted[14] === 15);
ok("rows removed even when Telegram says not found", raw.prepare("SELECT COUNT(*) c FROM metro_messages WHERE message_id <= 15").get().c === 0);
ok("rest left for the next minute", raw.prepare("SELECT COUNT(*) c FROM metro_messages").get().c === 26);
await cleanupMetroMessages(env); await cleanupMetroMessages(env);
ok("backlog drains over next runs; future row kept", raw.prepare("SELECT message_id m FROM metro_messages").all().map((r) => r.m).join() === "999");
fetches = 0; queries = 0;
ok("nothing due: 1 query, no Telegram call", (await cleanupMetroMessages(env)) === 0 && fetches === 0 && queries === 1);
if (fails) { console.log("FAILED", fails); process.exit(1); } else console.log("ALL PASSED");
