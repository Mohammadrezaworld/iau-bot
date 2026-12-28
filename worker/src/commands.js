// دستورهای ادمین در DM. کاربرهای عادی در DM هیچ پاسخی نمی‌گیرن.
import { sendMessage, sendJsonDocument, sendHtml } from "./telegram.js";
import { isAdmin, isOwner, audit, buildBackup, statusText, logText, getRole } from "./admin.js";
import { answerPublic, getSetting, sendCachedAnswer, buildAnswer } from "./public.js";
import { tehranToday, weekAheadNow } from "./calendar.js";
import { parseDateInput, normalizeDigits } from "./jalali.js";
import { startWizard, handleWizardText, removeList } from "./wizard.js";
import { updatesText, scrapeCommand } from "./channels.js";
import { tg } from "./telegram.js";
import { jozveBotCommand, dmSearchPage, looksLikeFileAsk, recordMiss, requestKind } from "./group_files.js";
import { faDate } from "./calendar.js";
import { handleManage, publicContacts, publicResources, publicEvents, MANAGE_HELP } from "./manage.js";
import { handleMetroDocument, metroInfoText, handleMetroCommand } from "./metro.js";
import { keywordCommand } from "./keywords.js";
import { resumeCommand } from "./scrape_mode.js";
import { holidayCommand } from "./holidays.js";
import { undoLast } from "./undo.js";
import { setQuietCommand } from "./channels.js";
import { editList } from "./wizard.js";
import { jozveListText, jozveRemoveList, jozveCategoryCommand, openDmMenu, dmIsMember, sendGate, DM_NOT_MEMBER, takeDmClick } from "./jozve.js";
import { scrapeLogText } from "./monitor.js";
import { adminMenu } from "./admin_menu.js";
import { handleContentMessage } from "./content_admin.js";

// دستورهایی که سطح content هم مجازه
const CONTENT_CMDS = new Set([
  "/start", "/help", "/cancel", "/ok", "/status",
  "/call", "/links", "/events", "/updates", "/menu", "/jozve", "/metro",
  "/call_add", "/call_edit", "/call_remove", "/call_list",
  "/link_add", "/link_edit", "/link_remove", "/link_list",
  "/event_add", "/event_remove", "/event_list",
  "/jozve_list", "/jozve_remove", "/jozve_category",
]);

export const PUBLIC_CMDS = ["/week", "/next", "/term", "/left", "/call", "/links", "/events", "/updates"];

export async function runPublic(env, chatId, cmd, replyTo = null, dayOffset = 0) {
  if (["/call"].includes(cmd)) {
    const html = await publicContacts(env);
    return sendCachedAnswer(env, chatId, "/call", html, async () => (await sendHtml(env, chatId, html)).message_id);
  }
  if (["/links"].includes(cmd)) {
    const text = await publicResources(env);
    return sendCachedAnswer(env, chatId, "/links", text, async () =>
      (await tg(env, "sendMessage", { chat_id: chatId, text, disable_web_page_preview: true })).message_id);
  }
  if (["/events"].includes(cmd)) return sendMessage(env, chatId, await publicEvents(env));
  if (["/updates"].includes(cmd)) return sendMessage(env, chatId, await updatesText(env));
  return answerPublic(env, chatId, cmd, replyTo, dayOffset);
}

// پیوی: هر بار جواب تازه (کش «جواب بالاست ↑» مال گروهه)
async function runPublicFresh(env, chatId, cmd) {
  if (cmd === "/call") return sendHtml(env, chatId, await publicContacts(env));
  if (cmd === "/links") return tg(env, "sendMessage", { chat_id: chatId, text: await publicResources(env), disable_web_page_preview: true });
  if (cmd === "/events") return sendMessage(env, chatId, await publicEvents(env));
  const startIso = await getSetting(env, "semester_start", "2026-09-12");
  return tg(env, "sendMessage", { chat_id: chatId, text: buildAnswer(cmd, startIso, tehranToday(), { ahead: weekAheadNow() }), disable_web_page_preview: true });
}

const DM_WELCOME = [
  "سلام، خوش اومدی 👋",
  "جزوه، نمونه‌سوال، تقویم ترم، مترو و بقیه‌ی خدمات گروه اینجاست تا گروه شلوغ نشه.",
  "از دکمه‌ها انتخاب کن، یا اسم درس رو بنویس (مثلاً «جزوه سیستم عامل»):",
].join("\n");

// پیام‌های پیوی کاربر عادی (ادمین‌ها به handleAdminMessage می‌رن). خدمات فقط برای اعضای گروه اصلی.
// بقیه‌ی پیام‌ها بی‌صدا نادیده گرفته می‌شن.
export async function handleDmUser(env, msg) {
  if (!msg.from || (await isAdmin(env, msg.from.id))) return false;
  const chatId = msg.chat.id;
  const uid = msg.from.id;
  const { cmd } = parseCmd(msg.text);
  if (cmd === "/start") {
    if (!(await dmIsMember(env, uid))) return sendGate(env, chatId, `سلام، خوش اومدی 👋\n${DM_NOT_MEMBER}`);
    // خوش‌آمد و دکمه‌های منو در یک پیام
    return openDmMenu(env, uid, DM_WELCOME, true);
  }
  if (cmd === "/jozve" || cmd === "/menu") return openDmMenu(env, uid);
  if (cmd === "/help") return openDmMenu(env, uid, DM_HELP);
  if (cmd === "/metro") {
    if (!(await dmIsMember(env, uid))) return sendGate(env, chatId, DM_NOT_MEMBER);
    return handleMetroCommand(env, msg);
  }
  // /updates در پیوی نیست: برای کاربر لازم نیست وضعیت بررسی کانال‌ها رو بخونه
  if (PUBLIC_CMDS.includes(cmd) && cmd !== "/updates") {
    if (!(await dmIsMember(env, uid))) return sendGate(env, chatId, DM_NOT_MEMBER);
    return runPublicFresh(env, chatId, cmd);
  }
  // متن عادی (نه دستور): جستجوی جزوه توی ایندکس گروه؛ پیدا نشد → منو. دستورهای ناشناخته/ادمینی بی‌صدا می‌مونن.
  if (msg.text && !msg.text.trim().startsWith("/")) {
    if (!(await dmIsMember(env, uid))) return sendGate(env, chatId, DM_NOT_MEMBER);
    return dmTypedSearch(env, uid, msg.text, msg.message_id);
  }
  return true;
}

const DM_FOUND = "این‌ها پیدا شد؛ روی هر مورد بزن تا پستش باز شه:";
const DM_NOT_FOUND = "چیزی پیدا نشد 🤔 اسم درس رو کوتاه‌تر بنویس (مثلاً «جزوه سیستم عامل») یا از دکمه‌ها بگرد 👇";
// جستجوی تایپی پیوی (کاربر عضو یا ادمین): سهمیه همون سهمیه‌ی کلیک منو (بیش از اون بی‌صدا)
// نتیجه ریپلای به پیام خود کاربره تا «بیشتر» متن جستجو رو از همون ریپلای بخونه (متنی ذخیره نمی‌شه)
const moreRow = (page) => [{ text: "➕ بیشتر", callback_data: `ds:${page}` }];
async function dmTypedSearch(env, uid, text, replyTo = null) {
  if (!(await takeDmClick(env, uid))) return true;
  const p = await dmSearchPage(env, text, 0);
  if (p) {
    const kb = p.more && replyTo ? [...p.rows, moreRow(1)] : p.rows;
    const reply = replyTo ? { reply_to_message_id: replyTo, allow_sending_without_reply: true } : {};
    await tg(env, "sendMessage", { chat_id: uid, text: DM_FOUND, disable_web_page_preview: true, ...reply, reply_markup: { inline_keyboard: kb } });
    return true;
  }
  await recordMiss(env, text, requestKind(text)); // فقط اسم درس شمرده می‌شه، نه متن
  return openDmMenu(env, uid, looksLikeFileAsk(text) ? DM_NOT_FOUND : DM_UNKNOWN);
}

const DM_HELP = [
  "راهنما 📌",
  "همه‌چی با دکمه‌های زیره: جزوه و نمونه‌سوال (دسته، درس، استاد)، تقویم ترم، مترو، شماره‌ها، لینک‌ها و رویدادها.",
  "جزوه رو تایپی هم می‌تونی بگردی، مثلاً بنویس «جزوه سیستم عامل».",
  "هر وقت منو گم شد، /menu بزن.",
].join("\n");
const DM_UNKNOWN = "از دکمه‌های زیر انتخاب کن 👇";

export function parseCmd(text) {
  const t = (text || "").trim();
  const cmd = t.split(/\s+/)[0].toLowerCase().split("@")[0];
  const arg = t.slice(t.split(/\s+/)[0].length).trim();
  return { cmd, arg };
}

const HELP = [
  "دستورهای ادمین:",
  "/status — وضعیت ربات",
  "/log — ۲۰ تغییر آخر",
  "/scrape_log — ۲۰ رویداد آخر اسکرپ (خطا، توقف و برگشت، ارسال به گروه)",
  "/bale_mode dry|live — حالت اسکرپ بله: آزمایشی (فقط گزارش) یا واقعی (ارسال)",
  "/backup — فایل پشتیبان",
  "/set_semester ۱۴۰۵-۰۶-۲۱ — شروع ترم (شنبه، شمسی)",
  "/set_group -100… — شناسه‌ی گروه",
  "/metro_info — جدول‌های مترو فعال",
  "/keyword_list — کلمات کلیدی اعلان کانال‌ها",
  "/keyword_add متن — افزودن کلمه‌ی کلیدی",
  "/keyword_remove [متن] — حذف کلمه‌ی کلیدی (بدون متن: لیست با دکمه)",
  "/jozve_list — تعداد جزوه‌ها به تفکیک درس و استاد",
  "/jozve_bot — روشن/خاموش جواب ربات به درخواست جزوه در گروه (فقط مالک)",
  "/jozve_remove — حذف فایل از فهرست جزوه‌ها (با دکمه)",
  "/jozve_category — فهرست دسته‌ی درس‌ها؛ تعیین: /jozve_category درس | دسته",
  "جزوه: فایل رو توی کانال خصوصی جزوه‌ها بفرست، با کپشن: درس | استاد | عنوان",
  "/holiday_list — فهرست تعطیلات",
  "/holiday_add ۱۴۰۵/۱۰/۰۲ عنوان — افزودن تعطیلی",
  "/holiday_remove [تاریخ] — حذف تعطیلی (بدون تاریخ: لیست با دکمه)",
  "/set_quiet ۰۲-۰۶ — ساعت سکوت کانال‌ها (به وقت تهران)",
  "/scrape_pause — توقف ارسال پست‌های کانال‌ها به گروه (فقط مالک)",
  "/scrape_resume [all] — ادامه ارسال؛ پیش‌فرض: پست‌های معوق ارسال نشن، فقط جدیدها؛ all: معوق‌ها هم برن (فقط مالک)",
  "/scrape_status — وضعیت ارسال و تعداد پست‌های معوق",
  "/undo — برگشت آخرین تغییر کلمات، تعطیلات یا جدول مترو (۵ تغییر آخر)",
  "جدول مترو: فایل xlsx را همین‌جا در پیوی بفرست (فقط ادمین کامل)؛ پیش‌نمایش و تأیید دارد.",
  "/help — همین راهنما",
  "/cancel — لغو کار نیمه‌تمام",
  "/admins — فهرست ادمین‌ها (فقط مالک)",
  "/admin_add شناسه — افزودن ادمین و انتخاب سطح دسترسی (فقط مالک)",
  "/admin_remove شناسه — حذف ادمین (فقط مالک)",
  "/manage — مدیریت محتوای کانال: فهرست، ویرایش، حذف و افزودن (فقط مالک)",
  "",
  "افزودن رویداد/شماره/لینک: فقط دستور رو بزن (مثلاً /event_add) و مرحله‌به‌مرحله جواب بده.",
  "حذف: /event_remove یا /call_remove یا /link_remove رو بزن و از دکمه‌ها انتخاب کن.",
  "",
  MANAGE_HELP,
  "",
  "دستورهای عمومی (/week /next /term /left /call /links /events) هم در DM برای تست کار می‌کنن.",
].join("\n");

export async function handleAdminMessage(env, message) {
  const chatId = message.chat.id;
  const userId = message.from && message.from.id;
  if (!userId) return;

  // کاربر عادی: بی‌صدا نادیده گرفته می‌شه
  if (!(await isAdmin(env, userId))) return;

  // مدیریت محتوا (فقط مالک): /manage و پیام‌های جلسه‌ی فعالش. غیرمالک برای /manage هیچ جوابی نمی‌گیره.
  const owner = await isOwner(env, userId);
  if (!owner && parseCmd(message.text).cmd === "/manage") return;
  if (owner && (await handleContentMessage(env, message))) return;

  const role = await getRole(env, userId);
  if (message.document) {
    if (role === "content") return sendMessage(env, chatId, "این کار برای سطح دسترسی شما نیست.");
    return handleMetroDocument(env, message);
  }
  const { cmd, arg } = parseCmd(message.text);

  if (role === "content" && cmd.startsWith("/") && !CONTENT_CMDS.has(cmd)) {
    return sendMessage(env, chatId, "این دستور برای سطح دسترسی شما نیست.");
  }

  // اگه جریان مرحله‌به‌مرحله فعاله، متن ادمین جواب اون مرحله‌ست
  if (!cmd.startsWith("/") || cmd === "/cancel") {
    if (cmd === "/cancel") {
      await env.DB.prepare("DELETE FROM admin_sessions WHERE user_id = ?").bind(userId).run();
      return sendMessage(env, chatId, "لغو شد.");
    }
    if (await handleWizardText(env, message)) return;
    // ادمین بدون جریان فعال: متن عادی = جستجوی جزوه (مثل کاربر عادی)
    if (message.text && message.text.trim()) return dmTypedSearch(env, userId, message.text, message.message_id);
    return;
  }

  // ادمین در پیوی: جواب تازه، بدون «جواب بالاست ↑» (/updates متن وضعیت خودش رو داره)
  if (PUBLIC_CMDS.includes(cmd)) return cmd === "/updates" ? runPublic(env, chatId, cmd) : runPublicFresh(env, chatId, cmd);
  // /start و /menu برای ادمین: منوی دکمه‌ای ادمین؛ /jozve: منوی جزوه‌ها (همون مسیر کاربر عادی)
  if (cmd === "/start" || cmd === "/menu") return adminMenu(env, chatId, userId, await isOwner(env, userId));
  if (cmd === "/jozve") return openDmMenu(env, userId);
  if (cmd === "/metro") return handleMetroCommand(env, message);

  // افزودن بدون آرگومان: مرحله‌به‌مرحله. حذف بدون آرگومان: لیست با دکمه
  const wizardFlows = { "/event_add": "event", "/call_add": "call", "/link_add": "link" };
  if (wizardFlows[cmd] && !arg) return startWizard(env, userId, chatId, wizardFlows[cmd]);
  const editTypes = { "/call_edit": "call", "/link_edit": "link" };
  if (editTypes[cmd] && !arg) return editList(env, chatId, editTypes[cmd]);
  const removeTypes = { "/event_remove": "event", "/call_remove": "call", "/link_remove": "link" };
  if (removeTypes[cmd] && !arg) return removeList(env, chatId, removeTypes[cmd]);

  const managed = await handleManage(env, userId, cmd, arg, `msg:${chatId}:${message.message_id}`);
  if (managed !== null) return sendMessage(env, chatId, managed);

  switch (cmd) {
    case "/start":
    case "/help":
      return sendMessage(env, chatId, HELP);
    case "/status":
      return sendMessage(env, chatId, await statusText(env));
    case "/bale_mode": {
      // فقط مالک: حالت اسکرپ بله؛ dry = آزمایشی (فقط گزارش)، live = واقعی (ارسال به گروه)
      if (!(await isOwner(env, userId))) return;
      const mode = String(arg || "").trim().toLowerCase();
      if (mode !== "dry" && mode !== "live") return sendMessage(env, chatId, "فرمت: /bale_mode dry یا /bale_mode live");
      await env.DB.prepare(
        "INSERT INTO settings (key, value) VALUES ('bale_dry_run', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      ).bind(mode === "dry" ? "1" : "0").run();
      return sendMessage(env, chatId, mode === "dry" ? "بله: حالت آزمایشی (فقط گزارش به مالک)" : "بله: حالت واقعی (ارسال به گروه)");
    }
    case "/scrape_log":
      return sendMessage(env, chatId, await scrapeLogText(env));
    case "/jozve_bot":
      return jozveBotCommand(env, chatId, await isOwner(env, userId), arg);
    case "/jozve_list":
      return sendMessage(env, chatId, await jozveListText(env));
    case "/jozve_remove":
      return jozveRemoveList(env, chatId);
    case "/jozve_category":
      return jozveCategoryCommand(env, chatId, userId, arg);
    case "/holiday_list":
    case "/holiday_add":
    case "/holiday_remove":
      return holidayCommand(env, chatId, userId, cmd, arg);
    case "/undo":
      return sendMessage(env, chatId, await undoLast(env, userId));
    case "/set_quiet":
      return setQuietCommand(env, chatId, userId, arg);
    case "/scrape_resume":
      return resumeCommand(env, chatId, userId, arg, await isOwner(env, userId));
    case "/scrape_pause":
    case "/scrape_status":
      return scrapeCommand(env, chatId, userId, cmd, arg, await isOwner(env, userId));
    case "/keyword_list":
    case "/keyword_add":
    case "/keyword_remove":
      return keywordCommand(env, chatId, userId, cmd, arg);
    case "/metro_info":
      return sendMessage(env, chatId, await metroInfoText(env));
    case "/log":
      return sendMessage(env, chatId, await logText(env));
    case "/backup":
      await audit(env, userId, "backup", "manual");
      return sendJsonDocument(env, chatId, "iaut-backup.json", await buildBackup(env), "پشتیبان دستی");
    case "/set_semester": {
      const iso = parseDateInput(arg);
      if (!iso) return sendMessage(env, chatId, "فرمت درست: /set_semester ۱۴۰۵-۰۶-۲۱ (شمسی)");
      const old = await getSetting(env, "semester_start", "");
      await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('semester_start', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(iso).run();
      await audit(env, userId, "set_semester", `${old} -> ${iso}`);
      return sendMessage(env, chatId, `شروع ترم ثبت شد: ${faDate(iso)}`);
    }
    case "/admins": {
      if (!(await isOwner(env, userId))) return;
      const { results } = await env.DB.prepare(
        "SELECT a.user_id, COALESCE(r.role, 'full') AS role FROM admins a LEFT JOIN admin_roles r ON r.user_id = a.user_id ORDER BY a.user_id"
      ).all();
      const roleName = { full: "کامل", content: "محتوا" };
      const list = [`مالک: ${env.OWNER_ID}`, ...results.map((r) => `${r.user_id} — ${roleName[r.role] || r.role}`)];
      return sendMessage(env, chatId, list.join("\n"));
    }
    case "/admin_add": {
      if (!(await isOwner(env, userId))) return; // فقط مالک، و بی‌صدا برای بقیه
      const id = normalizeDigits(arg);
      if (!/^\d{5,15}$/.test(id)) return sendMessage(env, chatId, "فرمت: /admin_add 123456789 (شناسه‌ی عددی تلگرام)");
      return tg(env, "sendMessage", {
        chat_id: chatId,
        text: `سطح دسترسی ادمین ${id} رو انتخاب کن:\n• کامل: همه‌ی دستورها\n• محتوا: فقط جزوه، شماره، لینک و رویداد`,
        reply_markup: {
          inline_keyboard: [[
            { text: "کامل", callback_data: `adm:full:${id}` },
            { text: "محتوا", callback_data: `adm:content:${id}` },
          ], [{ text: "لغو", callback_data: "w:cancel" }]],
        },
      });
    }
    case "/admin_remove": {
      if (!(await isOwner(env, userId))) return;
      const id = normalizeDigits(arg);
      if (!/^\d{5,15}$/.test(id)) return sendMessage(env, chatId, "فرمت: /admin_remove 123456789");
      if (id === String(env.OWNER_ID)) return sendMessage(env, chatId, "مالک قابل حذف نیست.");
      await env.DB.prepare("DELETE FROM admins WHERE user_id = ?").bind(Number(id)).run();
      await env.DB.prepare("DELETE FROM admin_roles WHERE user_id = ?").bind(Number(id)).run();
      await audit(env, userId, "admin_remove", id);
      return sendMessage(env, chatId, `ادمین ${id} حذف شد.`);
    }
    case "/set_group": {
      const gid = normalizeDigits(arg);
      if (!/^-?\d{5,20}$/.test(gid)) return sendMessage(env, chatId, "فرمت درست: /set_group -1001234567890");
      await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('group_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(gid).run();
      await audit(env, userId, "set_group", gid);
      return sendMessage(env, chatId, "شناسه‌ی گروه ثبت شد.");
    }
    default:
      return sendMessage(env, chatId, "دستور ناشناخته. /help رو بزن.");
  }
}


// دکمه‌ی «➕ بیشتر» زیر نتیجه‌ی جستجوی پیوی: همون پیام با صفحه‌ی بعد عوض می‌شه
export async function handleDmMoreCallback(env, cq) {
  const ans = (text = "") => tg(env, "answerCallbackQuery", { callback_query_id: cq.id, ...(text ? { text } : {}) });
  const uid = cq.from.id, m = cq.message;
  if (String(uid) !== String(m.chat.id)) return ans();
  if (!(await dmIsMember(env, uid))) return ans(DM_NOT_MEMBER);
  if (!(await takeDmClick(env, uid))) return ans("لطفاً کمی صبر کن.");
  const page = Number(String(cq.data).slice(3)) || 0;
  const q = m.reply_to_message && m.reply_to_message.text;
  const p = q ? await dmSearchPage(env, q, page) : null;
  if (!p) {
    await tg(env, "editMessageReplyMarkup", { chat_id: m.chat.id, message_id: m.message_id, reply_markup: { inline_keyboard: ((m.reply_markup && m.reply_markup.inline_keyboard) || []).filter((r) => !(r[0] && r[0].callback_data)) } });
    return ans("چیز دیگه‌ای پیدا نشد");
  }
  const prev = ((m.reply_markup && m.reply_markup.inline_keyboard) || []).filter((r) => r[0] && r[0].url);
  const kb = [...prev, ...p.rows, ...(p.more ? [moreRow(page + 1)] : [])];
  await tg(env, "editMessageReplyMarkup", { chat_id: m.chat.id, message_id: m.message_id, reply_markup: { inline_keyboard: kb } });
  return ans();
}
