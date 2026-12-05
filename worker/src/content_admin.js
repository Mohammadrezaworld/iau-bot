// مدیریت محتوای کانال جزوه در پیوی (فقط مالک): فهرست صفحه‌ای، ویرایش فیلدها، حذف با تأیید، و افزودن فایل تازه.
// دکمه‌ها (همه زیر ۶۴ بایت، با شناسه‌ی ردیف نه نام):
//   cm:k نوع‌ها · cm:lb:<K>:<id> فهرست قدیمی‌ترها از زیر id · cm:la:<K>:<id> فهرست جدیدترها از بالای id
//   cm:v:<K>:<id> نمای مورد · cm:e:<K>:<id>:<f> ویرایش فیلد · cm:d:<K>:<id> پرسش حذف · cm:y:<K>:<id> حذف قطعی
//   cm:a:<K> افزودن · cm:s رد کردن عنوان/ترم · cm:ok ثبت و انتشار · cm:c لغو · cm:x بستن
// K: n جزوه · e نمونه‌سوال · b کتاب · u دوره · h چنل مفید
// جلسه‌ی ورودی در admin_sessions (flow: cm_edit یا cm_add)؛ /cancel همون مسیر لغو عمومی رو داره.
import { tg, tryDeleteMessage } from "./telegram.js";
import { audit } from "./admin.js";
import { getSession, saveSession, clearSession } from "./wizard.js";
import { claimExternal, finishExternal, LeaseLostError, AmbiguousError } from "./effects.js";
import {
  TABLE, LABEL, TITLE, EMPTY, EXAM_WORD, MAX_NAME_BYTES, MAX_CATEGORY_BYTES, DEFAULT_CATEGORY,
  parseCaption, handleJozvePost,
} from "./jozve.js";
import { dropChannelIndex, syncChannelIndex, removeGroupFile, fileLink } from "./group_files.js";

const PAGE = 8;
const FIRST_PAGE = 9007199254740991; // «همه‌ی شناسه‌ها کوچک‌تر از این» = صفحه‌ی اول (جدیدترین‌ها)
const MAX_TITLE = 60;
const KIND_OF = { n: "note", e: "exam", b: "book", u: "course", h: "channel" };
const LETTER = { note: "n", exam: "e", book: "b", course: "u", channel: "h" };
const KIND_WORD = { book: "کتاب", course: "دوره", channel: "چنل" }; // اولین بخش کپشن نوع‌های جدید (مثل NEW_KIND_WORD)
// نام فیلدها برای هر نوع؛ title فقط جزوه و نمونه‌سوال، دسته فقط درس‌های جزوه و نمونه‌سوال
const FIELDS = {
  note: { course: "درس", professor: "استاد", title: "عنوان" },
  exam: { course: "درس", professor: "استاد", title: "ترم" },
  book: { course: "نام کتاب", professor: "نویسنده" },
  course: { course: "نام دوره", professor: "مدرس" },
  channel: { course: "نام چنل", professor: "موضوع" },
};
const HAS_CATEGORY = new Set(["note", "exam"]);
const FIELD_OF = { c: "course", p: "professor", t: "title", g: "category" };
const FIELD_LETTER = { course: "c", professor: "p", title: "t", category: "g" };
const bytes = (s) => new TextEncoder().encode(s).length;
const nowS = () => Math.floor(Date.now() / 1000);

// کپشن به همون فرمت ثبت دستی کانال (parseCaption همین رو می‌خونه)
export function buildCaption(kind, r) {
  if (KIND_WORD[kind]) return [KIND_WORD[kind], r.course, r.professor].join(" | ");
  const parts = kind === "exam" ? [EXAM_WORD, r.course, r.professor] : [r.course, r.professor];
  if (r.title) parts.push(r.title);
  return parts.join(" | ");
}

// بررسی یک مقدار تازه؛ خروجی { value } یا { error }
function checkField(kind, field, raw) {
  const v = String(raw || "").trim().replace(/\s+/g, " "); // رقم‌ها دست نمی‌خورن (نام درس‌ها با رقم فارسی ثبت شدن)
  if (field === "category") {
    if (v.length < 2) return { error: "دسته حداقل ۲ حرف باشه." };
    if (bytes(v) > MAX_CATEGORY_BYTES) return { error: `دسته حداکثر ${MAX_CATEGORY_BYTES} بایت باشه.` };
    return { value: v };
  }
  if (v.includes("|")) return { error: "علامت | مجاز نیست." };
  if (field === "title") {
    if (v === "-" || v === "بدون عنوان" || v === "بدون ترم") return { value: "" };
    if (Array.from(v).length > MAX_TITLE) return { error: `حداکثر ${MAX_TITLE} حرف.` };
    return { value: v };
  }
  if (v.length < 2) return { error: `${FIELDS[kind][field]} حداقل ۲ حرف باشه.` };
  if (bytes(v) > MAX_NAME_BYTES) return { error: `${FIELDS[kind][field]} حداکثر ${MAX_NAME_BYTES} بایت (تقریباً ۱۴ حرف فارسی) باشه.` };
  return { value: v };
}

const short = (s, n = 40) => { const a = Array.from(String(s)); return a.length > n ? a.slice(0, n - 1).join("") + "…" : a.join(""); };
const itemLabel = (kind, r) => short(`${r.course} — ${r.professor}${r.title ? " — " + r.title : ""}`);

async function getItem(env, kind, id) {
  if (!TABLE[kind] || !Number.isSafeInteger(id)) return null;
  return env.DB.prepare(`SELECT id, course, professor, title, file_name, channel_msg_id FROM ${TABLE[kind]} WHERE id = ?`).bind(id).first();
}

async function categoryOfCourse(env, course) {
  const r = await env.DB.prepare("SELECT category FROM course_categories WHERE course = ?").bind(course).first();
  return r ? r.category : "";
}

// نمای اول: انتخاب نوع
function kindsView() {
  const b = (kind) => ({ text: LABEL[kind], callback_data: `cm:lb:${LETTER[kind]}:${FIRST_PAGE}` });
  return {
    text: "🗂 مدیریت محتوا — نوع رو انتخاب کن:",
    markup: { inline_keyboard: [[b("note"), b("exam")], [b("book"), b("course"), b("channel")], [{ text: "🏷 تگ‌های گروه", callback_data: "cm:tl:0" }], [{ text: "بستن", callback_data: "cm:x" }]] },
  };
}

// فهرست صفحه‌ای با کلید شناسه (بدون OFFSET و COUNT تا کوئری اسکن نشه)
// dir = "b": قدیمی‌تر از cursor (نزولی) · dir = "a": جدیدتر از cursor (صعودی، بعد برعکس)
async function listView(env, kind, dir, cursor) {
  const t = TABLE[kind];
  const L = LETTER[kind];
  let rows;
  if (dir === "a") {
    rows = (await env.DB.prepare(`SELECT id, course, professor, title FROM ${t} WHERE id > ? ORDER BY id LIMIT ?`).bind(cursor, PAGE + 1).all()).results;
    if (!rows.length) return listView(env, kind, "b", FIRST_PAGE);
    rows = rows.slice(0, PAGE).reverse();
  } else {
    rows = (await env.DB.prepare(`SELECT id, course, professor, title FROM ${t} WHERE id < ? ORDER BY id DESC LIMIT ?`).bind(cursor, PAGE + 1).all()).results;
    rows = rows.slice(0, PAGE);
  }
  const buttons = rows.map((r) => [{ text: itemLabel(kind, r), callback_data: `cm:v:${L}:${r.id}` }]);
  const nav = [];
  if (rows.length) {
    const newer = await env.DB.prepare(`SELECT id FROM ${t} WHERE id > ? ORDER BY id LIMIT 1`).bind(rows[0].id).first();
    const older = await env.DB.prepare(`SELECT id FROM ${t} WHERE id < ? ORDER BY id DESC LIMIT 1`).bind(rows[rows.length - 1].id).first();
    if (newer) nav.push({ text: "« قبلی", callback_data: `cm:la:${L}:${rows[0].id}` });
    if (older) nav.push({ text: "بعدی »", callback_data: `cm:lb:${L}:${rows[rows.length - 1].id}` });
  }
  return {
    text: rows.length ? `${TITLE[kind]} (جدیدترین اول) — روی هر مورد بزن:` : EMPTY[kind],
    markup: { inline_keyboard: [
      ...buttons,
      ...(nav.length ? [nav] : []),
      [{ text: "➕ افزودن", callback_data: `cm:a:${L}` }],
      [{ text: "بازگشت", callback_data: "cm:k" }],
    ] },
  };
}

async function itemView(env, kind, row, note = "") {
  const L = LETTER[kind];
  const f = FIELDS[kind];
  const lines = [`${LABEL[kind]} #${row.id}`, `${f.course}: ${row.course}`, `${f.professor}: ${row.professor}`];
  if (f.title) lines.push(`${f.title}: ${row.title || "—"}`);
  if (HAS_CATEGORY.has(kind)) lines.push(`دسته: ${(await categoryOfCourse(env, row.course)) || DEFAULT_CATEGORY}`);
  if (row.file_name) lines.push(`فایل: ${row.file_name}`);
  if (env.JOZVE_PUBLIC_USERNAME) lines.push(`پست: https://t.me/${env.JOZVE_PUBLIC_USERNAME}/${row.channel_msg_id}`);
  if (note) lines.unshift(note, "");
  const edits = Object.keys(f).map((k) => ({ text: `✏️ ${f[k]}`, callback_data: `cm:e:${L}:${row.id}:${FIELD_LETTER[k]}` }));
  if (HAS_CATEGORY.has(kind)) edits.push({ text: "✏️ دسته", callback_data: `cm:e:${L}:${row.id}:g` });
  const rows = [];
  for (let k = 0; k < edits.length; k += 2) rows.push(edits.slice(k, k + 2));
  rows.push([{ text: "🗑 حذف", callback_data: `cm:d:${L}:${row.id}` }, { text: "بازگشت", callback_data: `cm:lb:${L}:${row.id + 1}` }]);
  return { text: lines.join("\n"), markup: { inline_keyboard: rows } };
}

// لاگ /tag و /untag گروه (جدیدترین اول، صفحه‌ای با کلید شناسه)؛ هر تگی که هنوز ثبته دکمه‌ی حذف داره
export const TAG_LOG_PAGE = 8;
const tehranTime = (t) => new Date(t * 1000).toLocaleString("fa-IR", { timeZone: "Asia/Tehran", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
async function tagLogView(env, before, note = "") {
  const sql = before > 0
    ? "SELECT * FROM group_tag_log WHERE id < ? ORDER BY id DESC LIMIT ?"
    : "SELECT * FROM group_tag_log WHERE id > ? ORDER BY id DESC LIMIT ?";
  const { results } = await env.DB.prepare(sql).bind(before > 0 ? before : 0, TAG_LOG_PAGE + 1).all();
  const more = results.length > TAG_LOG_PAGE;
  const rows = results.slice(0, TAG_LOG_PAGE);
  const back = [{ text: "بازگشت", callback_data: "cm:k" }];
  if (!rows.length) return { text: `${note}🏷 هنوز تگی ثبت نشده.`, markup: { inline_keyboard: [back] } };
  const lines = [];
  const buttons = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const live = r.action === "tag" && await env.DB.prepare("SELECT 1 FROM group_files WHERE id = ? AND course = ?").bind(r.file_id, r.label).first();
    const link = fileLink(env, { source: "group", chat_id: r.chat_id, message_id: r.message_id });
    const mark = r.action === "tag" ? (live ? "🏷" : "▫️") : "🗑";
    lines.push(`${i + 1}. ${mark} ${r.label || "—"}\n   ${r.user_name} · ${tehranTime(r.at_utc)}${link ? `\n   ${link}` : ""}`);
    if (live) buttons.push({ text: `🗑 ${i + 1}`, callback_data: `cm:tu:${r.id}` });
  }
  const kb = [];
  for (let i = 0; i < buttons.length; i += 4) kb.push(buttons.slice(i, i + 4));
  if (more) kb.push([{ text: "قدیمی‌تر »", callback_data: `cm:tl:${rows[rows.length - 1].id}` }]);
  kb.push(back);
  return { text: `${note}🏷 تگ‌های گروه (🏷 ثبت · 🗑 حذف‌شده · ▫️ عوض/پاک‌شده)\n\n${lines.join("\n")}`, markup: { inline_keyboard: kb } };
}

// ویرایش پنل؛ اگه نشد (پیام خیلی قدیمی و…)، پیام تازه
async function show(env, chatId, msgId, view) {
  const payload = { text: view.text, reply_markup: view.markup, disable_web_page_preview: true };
  if (msgId) {
    try {
      return await tg(env, "editMessageText", { chat_id: chatId, message_id: msgId, ...payload });
    } catch (err) {
      if (/not modified/i.test(String(err && err.message))) return null;
      console.error("cm_edit", err && err.message ? err.message : "unknown");
    }
  }
  return tg(env, "sendMessage", { chat_id: chatId, ...payload });
}

// /manage یا دکمه‌ی «مدیریت محتوا»
export async function openContentManager(env, chatId) {
  return show(env, chatId, null, kindsView());
}

const STALE = "این جریان دیگه فعال نیست.";
const cancelRow = (back) => [{ text: "انصراف", callback_data: back }];

// پرسش مرحله‌ی بعدیِ افزودن
function addPrompt(kind, step) {
  const key = addSteps(kind)[step];
  if (key === "file") return { text: `➕ افزودن ${LABEL[kind]}\nفایل رو همین‌جا بفرست (سند یا عکس).`, markup: { inline_keyboard: [cancelRow("cm:c")] } };
  const name = FIELDS[kind][key];
  if (key === "title") {
    return { text: `${name}؟ (اختیاری)`, markup: { inline_keyboard: [[{ text: `بدون ${name}`, callback_data: "cm:s" }], cancelRow("cm:c")] } };
  }
  return { text: `${name}؟`, markup: { inline_keyboard: [cancelRow("cm:c")] } };
}
const addSteps = (kind) => (FIELDS[kind].title ? ["file", "course", "professor", "title"] : ["file", "course", "professor"]);

function addSummary(kind, d) {
  const f = FIELDS[kind];
  const lines = [`خلاصه (${LABEL[kind]}):`, `${f.course}: ${d.course}`, `${f.professor}: ${d.professor}`];
  if (f.title) lines.push(`${f.title}: ${d.title || "—"}`);
  lines.push("", `کپشن: ${buildCaption(kind, d)}`, "", "در کانال منتشر بشه؟");
  return { text: lines.join("\n"), markup: { inline_keyboard: [[{ text: "ثبت", callback_data: "cm:ok" }, { text: "انصراف", callback_data: "cm:c" }]] } };
}

// پیام مالک در پیوی وقتی جلسه‌ی مدیریت محتوا فعاله. true = مصرف شد.
export async function handleContentMessage(env, message) {
  const userId = message.from.id;
  const chatId = message.chat.id;
  const text = String(message.text || "").trim();
  if (text.split(/\s+/)[0].toLowerCase().split("@")[0] === "/manage") {
    await openContentManager(env, chatId);
    return true;
  }
  const sess = await getSession(env, userId);
  if (!sess || !String(sess.flow).startsWith("cm_")) return false;
  if (text.startsWith("/")) {
    // /cancel مسیر لغو عمومی رو داره؛ هر دستور دیگه جلسه رو می‌بنده و عادی اجرا می‌شه
    if (!/^\/cancel(@|\s|$)/i.test(text)) await clearSession(env, userId);
    return false;
  }
  const d = JSON.parse(sess.data || "{}");
  if (d._lastMid === message.message_id) return true; // retry همون پیام
  d._lastMid = message.message_id;
  const kind = d.kind;
  if (!TABLE[kind]) { await clearSession(env, userId); return false; }

  if (sess.flow === "cm_edit") {
    if (!text) { await tg(env, "sendMessage", { chat_id: chatId, text: "مقدار تازه رو به‌صورت متن بفرست (یا /cancel)." }); return true; }
    return applyEdit(env, chatId, userId, kind, Number(d.id), d.field, text);
  }

  // cm_add
  const steps = addSteps(kind);
  const key = steps[sess.step];
  if (key === "file") {
    let media = null;
    if (message.document) media = { document: message.document, file_name: message.document.file_name || "" };
    else if (Array.isArray(message.photo) && message.photo.length) media = { photo: message.photo, file_name: "" };
    if (!media) { await tg(env, "sendMessage", { chat_id: chatId, text: "اول فایل رو بفرست (سند یا عکس)، یا /cancel." }); return true; }
    d.file_mid = message.message_id;
    d.media = media;
  } else if (key) {
    if (!text) { await tg(env, "sendMessage", { chat_id: chatId, text: "جواب رو به‌صورت متن بفرست (یا /cancel)." }); return true; }
    const c = checkField(kind, key, text);
    if (c.error) { await tg(env, "sendMessage", { chat_id: chatId, text: `${c.error} دوباره بفرست.` }); return true; }
    d[key] = c.value;
  } else {
    await tg(env, "sendMessage", { chat_id: chatId, text: "از دکمه‌های «ثبت» یا «انصراف» استفاده کن." });
    return true;
  }
  return addNext(env, chatId, userId, kind, sess.step + 1, d);
}

async function addNext(env, chatId, userId, kind, step, d) {
  await saveSession(env, userId, "cm_add", step, d);
  const view = step < addSteps(kind).length ? addPrompt(kind, step) : addSummary(kind, d);
  await tg(env, "sendMessage", { chat_id: chatId, text: view.text, reply_markup: view.markup, disable_web_page_preview: true });
  return true;
}

// ثبت مقدار تازه‌ی یک فیلد + هم‌سان‌کردن کپشن پست کانال
async function applyEdit(env, chatId, userId, kind, id, field, text) {
  const row = await getItem(env, kind, id);
  if (!row) {
    await clearSession(env, userId);
    await tg(env, "sendMessage", { chat_id: chatId, text: "این مورد دیگه نیست." });
    return true;
  }
  const c = checkField(kind, field, text);
  if (c.error) { await tg(env, "sendMessage", { chat_id: chatId, text: `${c.error} دوباره بفرست (یا /cancel).` }); return true; }
  let note = "✅ ویرایش شد.";
  if (field === "category") {
    // دسته مال درسه (همه‌ی فایل‌های همین درس)، نه یک فایل؛ کپشن عوض نمی‌شه
    await env.DB.prepare(
      "INSERT INTO course_categories (course, category) VALUES (?, ?) ON CONFLICT(course) DO UPDATE SET category = excluded.category"
    ).bind(row.course, c.value).run();
  } else {
    const next = { ...row, [field]: c.value };
    const check = parseCaption(buildCaption(kind, next));
    if (check.error) { await tg(env, "sendMessage", { chat_id: chatId, text: `${check.error} دوباره بفرست (یا /cancel).` }); return true; }
    await env.DB.prepare(`UPDATE ${TABLE[kind]} SET ${field} = ? WHERE id = ?`).bind(c.value, id).run();
    // ایندکس جستجوی گروه/پیوی هم همون کلمه‌های تازه رو بگیره (کلمه‌های قبلی دیگه پیدا نشن)؛ خطاش ویرایش رو خراب نکنه
    await syncChannelIndex(env, next, LABEL[kind]).catch((err) => console.error("cm_index", err && err.message ? err.message : "unknown"));
    // تغییر نام درس: دسته‌ی قبلی همراهش می‌ره (اگه درس تازه دسته نداره)
    if (field === "course" && HAS_CATEGORY.has(kind) && c.value !== row.course) {
      const oldCat = await categoryOfCourse(env, row.course);
      if (oldCat) await env.DB.prepare("INSERT OR IGNORE INTO course_categories (course, category) VALUES (?, ?)").bind(c.value, oldCat).run();
    }
    try {
      await tg(env, "editMessageCaption", { chat_id: env.JOZVE_CHANNEL, message_id: row.channel_msg_id, caption: buildCaption(kind, next) });
    } catch (err) {
      const msg = String(err && err.message ? err.message : "unknown");
      if (!/not modified/i.test(msg)) {
        console.error("cm_caption", msg);
        note = "✅ در فهرست ویرایش شد؛ ولی کپشن پست کانال عوض نشد.";
      }
    }
  }
  await audit(env, userId, `content_edit_${field}`, `${TABLE[kind]}:${id}`);
  await clearSession(env, userId);
  const fresh = await getItem(env, kind, id);
  await show(env, chatId, null, await itemView(env, kind, fresh || row, note));
  return true;
}

// انتشار فایل افزوده‌شده در کانال: copyMessage از پیوی مالک با کپشن ساخته‌شده، بعد همون مسیر ثبت پست کانال
async function publishAdd(env, chatId, userId, sess, ctx) {
  const d = JSON.parse(sess.data || "{}");
  const kind = d.kind;
  const caption = buildCaption(kind, d);
  const parsed = parseCaption(caption);
  if (parsed.error || parsed.kind !== kind || !d.file_mid) {
    await clearSession(env, userId);
    return tg(env, "sendMessage", { chat_id: chatId, text: `ثبت نشد. ${parsed.error || "اطلاعات ناقصه؛ دوباره از اول شروع کن."}` });
  }
  // کلید پایدار جلسه: تکرار همین تأیید دوباره در کانال پست نمی‌کنه
  const opKey = `cm_add:${userId}:${d._sid}`;
  const claim = await claimExternal(env, ctx, opKey, "cm_add");
  if (claim.status === "lease_lost") throw new LeaseLostError();
  if (claim.status === "ambiguous") throw new AmbiguousError(opKey);
  if (claim.status === "busy") return tg(env, "sendMessage", { chat_id: chatId, text: "در حال انجامه؛ کمی صبر کن." });
  let channelMsgId = claim.status === "done" ? claim.msgId : null;
  if (!channelMsgId) {
    try {
      // فقط به کانال جزوه؛ هیچ مقصد دیگه‌ای نداره
      const copied = await tg(env, "copyMessage", { chat_id: env.JOZVE_CHANNEL, from_chat_id: chatId, message_id: d.file_mid, caption });
      channelMsgId = copied.message_id;
      await finishExternal(env, ctx, opKey, { ok: true, msgId: channelMsgId, result: `cm_add ${TABLE[kind]}` });
    } catch (err) {
      const msg = err && err.message ? err.message : "unknown";
      if (err && err.refused) {
        await finishExternal(env, ctx, opKey, { ok: false, error: msg });
        return tg(env, "sendMessage", { chat_id: chatId, text: "ارسال به کانال نشد (تلگرام رد کرد). دوباره «ثبت» رو بزن یا /cancel." });
      }
      throw new AmbiguousError(opKey);
    }
  }
  // ربات پیام‌های خودش رو به‌صورت channel_post نمی‌گیره؛ پس همون ثبت پست کانال مستقیم صدا زده می‌شه
  await handleJozvePost(env, {
    message_id: channelMsgId,
    chat: { id: env.JOZVE_CHANNEL, type: "channel" },
    date: nowS(),
    caption,
    ...(d.media.document ? { document: d.media.document } : { photo: d.media.photo }),
  });
  await audit(env, userId, "content_add", `${TABLE[kind]}:${channelMsgId}`);
  await clearSession(env, userId);
  const row = await env.DB.prepare(`SELECT id, course, professor, title, file_name, channel_msg_id FROM ${TABLE[kind]} WHERE channel_msg_id = ?`).bind(channelMsgId).first();
  if (!row) return tg(env, "sendMessage", { chat_id: chatId, text: "در کانال منتشر شد ولی ثبت نشد؛ /jozve_list رو چک کن." });
  return show(env, chatId, null, await itemView(env, kind, row, "✅ در کانال منتشر و ثبت شد."));
}

// دکمه‌های cm:* (index.js فقط برای مالک در پیوی صداش می‌زنه)
export async function handleContentCallback(env, cq, ctx = null) {
  const data = String(cq.data || "");
  const chatId = cq.message.chat.id;
  const msgId = cq.message.message_id;
  const userId = cq.from.id;
  const parts = data.split(":");
  const op = parts[1];
  const kind = KIND_OF[parts[2]];
  const id = Number(parts[3]);

  if (op === "x") return tryDeleteMessage(env, chatId, msgId);
  // لاگ تگ‌ها: cm:tl:<قبل از id> · cm:tu:<log id> پرسش حذف · cm:ty:<log id> حذف از جزوه‌ها
  if (op === "tl" && Number.isSafeInteger(Number(parts[2]))) return show(env, chatId, msgId, await tagLogView(env, Number(parts[2])));
  if ((op === "tu" || op === "ty") && Number.isSafeInteger(Number(parts[2]))) {
    const log = await env.DB.prepare("SELECT * FROM group_tag_log WHERE id = ?").bind(Number(parts[2])).first();
    const live = log && log.action === "tag" && await env.DB.prepare("SELECT 1 FROM group_files WHERE id = ? AND course = ?").bind(log.file_id, log.label).first();
    if (!live) return show(env, chatId, msgId, await tagLogView(env, 0, "این تگ دیگه ثبت نیست.\n\n"));
    if (op === "tu") {
      return show(env, chatId, msgId, {
        text: `حذف «${log.label}» از جزوه‌ها؟\nپست گروه می‌مونه، فقط از جستجو و منو برداشته می‌شه.`,
        markup: { inline_keyboard: [[{ text: "بله، حذف", callback_data: `cm:ty:${log.id}` }, { text: "انصراف", callback_data: "cm:tl:0" }]] },
      });
    }
    await removeGroupFile(env, log.file_id);
    await audit(env, userId, "tag_remove", `group_files:${log.file_id}:${log.message_id}`);
    return show(env, chatId, msgId, await tagLogView(env, 0, `🗑 حذف شد: ${log.label}\n\n`));
  }
  if (op === "k") return show(env, chatId, msgId, kindsView());
  if ((op === "lb" || op === "la") && kind && Number.isSafeInteger(id)) return show(env, chatId, msgId, await listView(env, kind, op === "la" ? "a" : "b", id));

  if (op === "c") {
    await clearSession(env, userId);
    return show(env, chatId, msgId, { text: "لغو شد.", markup: { inline_keyboard: [[{ text: "بازگشت", callback_data: "cm:k" }]] } });
  }

  if (op === "v" && kind) {
    const sess = await getSession(env, userId);
    if (sess && sess.flow === "cm_edit") await clearSession(env, userId); // «انصراف» ویرایش
    const row = await getItem(env, kind, id);
    if (!row) return show(env, chatId, msgId, { text: "این مورد دیگه نیست.", markup: { inline_keyboard: [[{ text: "بازگشت", callback_data: `cm:lb:${LETTER[kind]}:${FIRST_PAGE}` }]] } });
    return show(env, chatId, msgId, await itemView(env, kind, row));
  }

  if (op === "e" && kind) {
    const field = FIELD_OF[parts[4]];
    const row = await getItem(env, kind, id);
    if (!row) return show(env, chatId, msgId, { text: "این مورد دیگه نیست.", markup: { inline_keyboard: [[{ text: "بازگشت", callback_data: "cm:k" }]] } });
    if (!field || (field === "category" ? !HAS_CATEGORY.has(kind) : !FIELDS[kind][field])) return null;
    await saveSession(env, userId, "cm_edit", 0, { kind, id, field });
    const name = field === "category" ? "دسته" : FIELDS[kind][field];
    const cur = field === "category" ? (await categoryOfCourse(env, row.course)) || DEFAULT_CATEGORY : row[field] || "—";
    const hint = field === "title" ? "\n(برای خالی کردن «-» بفرست)" : field === "category" ? `\n(دسته‌ی درس «${row.course}» برای همه‌ی فایل‌هاش عوض می‌شه)` : "";
    return show(env, chatId, msgId, {
      text: `✏️ ${name} فعلی: ${cur}\nمقدار تازه رو بفرست.${hint}\nلغو: /cancel`,
      markup: { inline_keyboard: [cancelRow(`cm:v:${LETTER[kind]}:${id}`)] },
    });
  }

  if (op === "d" && kind) {
    const row = await getItem(env, kind, id);
    if (!row) return show(env, chatId, msgId, { text: "این مورد دیگه نیست.", markup: { inline_keyboard: [[{ text: "بازگشت", callback_data: "cm:k" }]] } });
    return show(env, chatId, msgId, {
      text: `حذف «${itemLabel(kind, row)}»؟\nردیف فهرست و پست کانال هر دو پاک می‌شن.`,
      markup: { inline_keyboard: [[{ text: "بله، حذف", callback_data: `cm:y:${LETTER[kind]}:${id}` }, { text: "انصراف", callback_data: `cm:v:${LETTER[kind]}:${id}` }]] },
    });
  }

  if (op === "y" && kind) {
    const row = await getItem(env, kind, id);
    const back = { inline_keyboard: [[{ text: "بازگشت", callback_data: `cm:lb:${LETTER[kind]}:${FIRST_PAGE}` }]] };
    if (!row) return show(env, chatId, msgId, { text: "این مورد دیگه نیست.", markup: back });
    await env.DB.prepare(`DELETE FROM ${TABLE[kind]} WHERE id = ?`).bind(id).run();
    // لینک مرده توی جستجوی گروه و پیوی نمونه
    await dropChannelIndex(env, row.channel_msg_id).catch((err) => console.error("cm_index", err && err.message ? err.message : "unknown"));
    await tryDeleteMessage(env, env.JOZVE_CHANNEL, row.channel_msg_id); // خطا (پست قبلاً پاک شده و…) نادیده گرفته می‌شه
    await audit(env, userId, "content_remove", `${TABLE[kind]}:${id}:${row.channel_msg_id}`);
    return show(env, chatId, msgId, { text: `🗑 حذف شد: ${itemLabel(kind, row)}`, markup: back });
  }

  if (op === "a" && kind) {
    await saveSession(env, userId, "cm_add", 0, { kind, _sid: `${Date.now()}-${crypto.randomUUID()}` });
    return show(env, chatId, msgId, addPrompt(kind, 0));
  }

  if (op === "s" || op === "ok") {
    const sess = await getSession(env, userId);
    const d = sess && sess.flow === "cm_add" ? JSON.parse(sess.data || "{}") : null;
    if (!d || !TABLE[d.kind]) return show(env, chatId, msgId, { text: STALE, markup: { inline_keyboard: [] } });
    const steps = addSteps(d.kind);
    if (op === "s") {
      if (steps[sess.step] !== "title") return null;
      d.title = "";
      return addNext(env, chatId, userId, d.kind, sess.step + 1, d);
    }
    if (sess.step !== steps.length) return null; // «ثبت» فقط در مرحله‌ی خلاصه
    return publishAdd(env, chatId, userId, sess, ctx);
  }
  return null;
}
