// دستورهای عمومی گروه: /week /next /term /left
// پاسخ‌ها کش می‌شن (روز + متن)؛ سؤال تکراری با ریپلای به پاسخ اصلی جواب داده می‌شه.
import { tg } from "./telegram.js";
import {
  tehranToday, weekIndex, parityOf, rangeText, endOfClasses, daysBetween, faDate, faNum, addDays, WEEKS, weekAheadNow, termProgress,
} from "./calendar.js";

const nowUtc = () => Math.floor(Date.now() / 1000);

// پرسش آزاد زوج/فرد: فقط اگه همه‌ی کلمه‌ها از مجموعه‌ی مجاز باشن و هر دو «زوج» و «فرد» باشن.
// مثال‌ها: «زوج یا فرد؟»، «این هفته فرد هست یا زوج؟»، «این هفته زوج هست یا فرد»
// شکل‌های محاوره‌ای («زوجه»، «فرده») به زوج و فرد برمی‌گردن. پرسش باید «؟» یا «یا» داشته باشه؛ جمله‌ی خبری («این هفته فرد هست») جواب نمی‌گیره.
// کلمه‌های حاشیه‌ای مثل «دوستان» و «بچه‌ها» مجازند؛ شکل‌های «زوجیم/فردیم» و «زوجه/فرده» به زوج و فرد برمی‌گردن
const PARITY_WORDS = new Set(["فردا", "این", "هفته", "زوج", "فرد", "زوجه", "فرده", "زوجیم", "فردیم", "یا", "هست", "دوستان", "بچه", "سلام", "عزیزان", "همگی", "خب", "راستی", "ببخشید"]);
// کلمه‌های حاشیه‌ای (سلام، دوستان…). در سؤالی که «هفته» ندارد حداکثر یکی مجاز است، تا «سلام دوستان زوج یا فرد؟» که شاید درباره‌ی هفته نیست جواب نگیرد.
const FILLER_WORDS = new Set(["دوستان", "بچه", "سلام", "عزیزان", "همگی", "خب", "راستی", "ببخشید"]);
const PARITY_FORM = { زوجه: "زوج", فرده: "فرد", زوجیم: "زوج", فردیم: "فرد" };
export function isParityQuestion(text) {
  // «بچه ها» و «بچه‌ها» یک کلمه‌ی حاشیه‌ای حساب می‌شن
  const raw = String(text || "").replace(/بچه[\s\u200c]+ها/g, "بچه");
  if (!/[؟?]/.test(raw) && !/(^|\s)یا(\s|$)/.test(raw.replace(/\u200c/g, " "))) return false;
  const words = raw.replace(/\u200c/g, " ").replace(/[؟?!.،,]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 9) return false;
  if (!words.every((w) => PARITY_WORDS.has(w))) return false;
  const norm = words.map((w) => PARITY_FORM[w] || w);
  const hasBoth = norm.includes("زوج") && norm.includes("فرد");
  // با «هفته»: هر دو کلمه، یا «این هفته» + یک کلمه. بدون «هفته»: فقط «زوج … فرد» با حداکثر یک کلمه‌ی حاشیه‌ای
  if (words.includes("هفته")) return hasBoth || norm.includes("زوج") || norm.includes("فرد");
  const fillers = words.filter((w) => FILLER_WORDS.has(w)).length;
  return hasBoth && fillers <= 1;
}

export async function getSetting(env, key, fallback = null) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  return row ? row.value : fallback;
}

// opts.ahead: جمعه‌عصر، /week هفته‌ی پیش رو رو می‌گه (درصد ترم از امروز حساب می‌شه)
export function buildAnswer(cmd, startIso, today, opts = {}) {
  const ahead = cmd === "/week" && !!opts.ahead;
  const idx = weekIndex(startIso, ahead ? addDays(today, 1) : today);
  const before = daysBetween(today, startIso) > 0;

  if (cmd === "/left") {
    const end = endOfClasses(startIso);
    if (before) return `ترم هنوز شروع نشده. شروع کلاس‌ها: ${faDate(startIso)}.`;
    const left = daysBetween(today, end);
    if (left < 0) return "کلاس‌های این ترم تمام شده.";
    return `تا پایان کلاس‌ها ${faNum(left)} روز مونده (تا ${faDate(end)}).`;
  }

  if (cmd === "/term") {
    const lines = [];
    for (let i = 1; i <= WEEKS; i++) {
      const mark = i === idx ? "  ◀ الان" : "";
      lines.push(`هفته ${faNum(i)} (${parityOf(i)}): ${rangeText(startIso, i)}${mark}`);
    }
    return ["فهرست هفته‌های ترم:", ...lines].join("\n");
  }

  if (cmd === "/next") {
    if (before) return `ترم هنوز شروع نشده. شروع کلاس‌ها: ${faDate(startIso)}.`;
    const nextIdx = idx === null ? null : idx + 1;
    if (nextIdx === null || nextIdx > WEEKS) return "هفته‌ی بعد کلاسی نیست.";
    return `هفته ${faNum(nextIdx)} — ${parityOf(nextIdx)}\n${rangeText(startIso, nextIdx)}`;
  }

  // /week
  if (ahead && daysBetween(addDays(today, 1), startIso) > 0) return `ترم هنوز شروع نشده. شروع کلاس‌ها: ${faDate(startIso)}.`;
  if (!ahead && before) return `ترم هنوز شروع نشده. شروع کلاس‌ها: ${faDate(startIso)}.`;
  if (idx === null) return "کلاس‌های این ترم تمام شده.";
  const head = ahead ? `هفته‌ی پیش رو: هفته ${faNum(idx)} — ${parityOf(idx)}` : `هفته ${faNum(idx)} — ${parityOf(idx)}`;
  const lines = [head, rangeText(startIso, idx)];
  if (!before) {
    const p = termProgress(startIso, today);
    const left = daysBetween(today, endOfClasses(startIso));
    const tail = left > 0 ? `${faNum(left)} روز تا آخر کلاس‌ها مونده` : "امروز آخرین روز کلاس‌هاست";
    lines.push(p.bar, `${faNum(p.pct)}٪ ترم گذشته، ${tail}`);
  }
  return lines.join("\n");
}

async function sendFresh(env, chatId, text, replyTo = null) {
  const extra = replyTo ? { reply_to_message_id: replyTo, allow_sending_without_reply: true } : {};
  const sent = await tg(env, "sendMessage", { chat_id: chatId, text, disable_web_page_preview: true, ...extra });
  return sent.message_id;
}

// کش پاسخ: کلید = نام دستور + روز + هش متن. اگه متن عوض شده باشه (مثلاً تغییر شروع ترم یا شماره‌ها)، جواب تازه می‌ره.
// اگه سؤال تکراری باشه، ربات زیر پاسخ قبلی ریپلای می‌زنه؛ اگه پیام قبلی پاک شده باشه، جواب تازه می‌ده.
// یادآوری «جواب بالاست» ۳ دقیقه می‌ماند تا کاربر جواب را بگیرد؛ هر جواب در این مدت فقط یک یادآوری متنی دارد (گروه شلوغ نشه)
const NOTE_TTL = 1200; // ۲۰ دقیقه: هر کس در این مدت بپرسه جواب را می‌بیند
async function claimNoteSlot(env, chatId, answerMsgId) {
  const key = `week_note:${chatId}:${answerMsgId}`;
  const now = nowUtc();
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  if (row && now - Number(row.value) < NOTE_TTL) return false;
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(key, String(now)).run();
  return true;
}

export async function sendCachedAnswer(env, chatId, baseKey, text, send, reactTo = null) {
  const key = `${baseKey}|${await shortHash(text)}`;
  const cached = await env.DB.prepare("SELECT message_id FROM week_cache WHERE key = ? AND chat_id = ?")
    .bind(key, chatId).first();

  if (cached) {
    try {
      // پرسش آزاد تکراری: واکنش 👀 روی خود پرسش، تا کاربر بفهمه دیده شده
      if (reactTo) await tg(env, "setMessageReaction", { chat_id: chatId, message_id: reactTo, reaction: [{ type: "emoji", emoji: "👀" }] });
      // یادآوری کوتاه: برای هر جواب حداکثر یکی در هر NOTE_TTL، و بعد از آن پاک می‌شه (کرون هر دقیقه)
      if (await claimNoteSlot(env, chatId, cached.message_id)) {
        const note = await tg(env, "sendMessage", {
          chat_id: chatId,
          text: "جواب بالاست ↑",
          reply_to_message_id: cached.message_id,
          allow_sending_without_reply: false,
        });
        await env.DB.prepare(
          "INSERT INTO metro_messages (chat_id, message_id, delete_at_utc) VALUES (?, ?, ?) ON CONFLICT(chat_id, message_id) DO UPDATE SET delete_at_utc = excluded.delete_at_utc"
        ).bind(chatId, note.message_id, nowUtc() + NOTE_TTL).run();
      }
      return;
    } catch {
      // پیام اصلی پاک شده یا در دسترس نیست: جواب تازه می‌دیم
    }
  }

  const messageId = await send();
  if (!messageId) return; // شناسه‌ی پیام نیست: کش نمی‌کنیم
  await env.DB.prepare(
    `INSERT INTO week_cache (key, chat_id, message_id, created_utc) VALUES (?, ?, ?, ?)
     ON CONFLICT(key, chat_id) DO UPDATE SET message_id = excluded.message_id, created_utc = excluded.created_utc`
  ).bind(key, chatId, messageId, nowUtc()).run();
}

async function shortHash(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// پرسش «فردا…»: هفته‌ای که فردا در آنه (وسط هفته همان هفته‌ی جاریه؛ جمعه‌شب هفته‌ی بعد)
export const asksTomorrow = (text) => /(?:^|\s)فردا(?=\s|$|[؟?!.،,])/.test(String(text || "").replace(/\u200c/g, " "));

export async function answerPublic(env, chatId, cmd, replyTo = null, dayOffset = 0) {
  const startIso = await getSetting(env, "semester_start", "2026-09-12");
  const target = dayOffset ? addDays(tehranToday(), dayOffset) : tehranToday();
  const text = buildAnswer(cmd, startIso, target, { ahead: !dayOffset && weekAheadNow() });
  return sendCachedAnswer(env, chatId, `${cmd}|${target}`, text, () => sendFresh(env, chatId, text, replyTo), replyTo);
}
