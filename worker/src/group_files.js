// جزوه‌های گروه: فایل‌هایی که اعضا توی گروه می‌فرستن ثبت می‌شن (نام فایل + کپشن)،
// و وقتی کسی بپرسه «جزوه‌ی مدار کسی داره؟» ربات لینک حداکثر ۳ پست پیدا‌شده رو ریپلای می‌کنه.
// فایل‌های کانال جزوه (jozve_files و exam_files) هم توی همین ایندکس هستن (source = 'channel').
// جستجو متنیه (توکن + پیشوند)، نه معنایی؛ هر کوئری با PRIMARY KEY جدول توکن‌ها اجرا می‌شه (بدون SCAN).
import { COURSE_NAMES } from "./course_vocab.js";
import { tg } from "./telegram.js";

const FILE_EXT = new Set(["pdf", "doc", "docx", "ppt", "pptx", "zip", "rar", "7z", "xls", "xlsx"]);
const FILE_MIME = /^application\/(pdf|msword|vnd\.openxmlformats|vnd\.ms-|zip|x-rar|x-7z|vnd\.rar)/;
const MAX_TOKENS = 40; // حداکثر توکن برای هر فایل
const MAX_TERMS = 5; // حداکثر کلمه‌ی جستجو از هر پرسش
const MAX_WORDS = 20; // پیام بلندتر پرسش جزوه حساب نمی‌شه
const MAX_RESULTS = 3;
const PER_TERM = 200; // سقف ردیف برای هر کلمه
const nowS = () => Math.floor(Date.now() / 1000);

// کلمه‌های درخواست («کسی داره؟»، «می‌خوام») و کلمه‌های بی‌اثر در جستجو
const REQUEST_WORDS = new Set([
  "داره", "دارین", "دارید", "دارن", "داری", "دارد", "میخوام", "میخواستم", "خوام", "خواستم", "خواستن", "لازم", "نیاز",
  "بفرسته", "بفرستین", "بفرستید", "بفرستی", "بفرستن", "میشه", "کجاست", "کسی", "هست", "هستش",
]);
const STOP_WORDS = new Set([
  ...REQUEST_WORDS,
  "نمونه", "سوال", "سوالات", "سوالای", "فایل", "pdf", "doc", "docx", "ppt", "pptx", "zip", "rar",
  "استاد", "درس", "دکتر", "مهندس", "لطفا", "ممنون", "مرسی", "سلام", "دوستان", "بچه", "عزیزان", "همگی", "سپاس",
  "کی", "اگه", "اگر", "یه", "یک", "رو", "را", "از", "با", "برای", "واسه", "این", "اون", "ان", "هم", "و", "یا", "که",
  "به", "در", "تو", "توی", "کجا", "پیدا", "کنم", "کنید", "کنه", "کنین", "من", "ما", "شما", "مال", "اینجا", "گروه",
  "دارم", "کامل", "کاملش", "کاملشو", "اش", "اشو", "شو", "کپی", "کپ", "قبل", "قبلی", "خوب", "خوبی", "باحالی", "برا", "اینا",
  "ای", "ایی", "هارو", "بیزحمت", "زحمت", "بی", "وقت", "وقتتون", "بخیر", "درود", "میشم", "لطف", "برام", "البته", "فک", "چیزی",
  "نداره", "ندارین", "ندارید", "اقای", "خانم", "خانوم", "اقا", "میاد", "میده", "میدن", "دیگشم", "واس", "اونم", "همین", "ترجیحا", "اینترم", "ازدوستان",
  "نه", "اره", "آره", "نظرتون", "نظرت", "نظر", "نظری", "یعنی", "چی", "چرا", "چیکار", "الان", "فکر", "فکرکنم", "احتمالا",
  "جلسه", "ترم", "خب", "امتحان", "امتحانات", "پایانترم", "میانترم", "پایان", "میان", "میانترمی", "ببخشید", "راستی", "میتونه", "میتونید", "بده", "بدید", "بدین", "می", "ها", "های",
]);

// یکسان‌سازی فارسی/عربی، ارقام، نیم‌فاصله و علائم
export function normFa(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ةۀ]/g, "ه")
    .replace(/[أإآ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// «مدارهای» و «مدارها» → «مدار» (فقط وقتی ریشه حداقل ۳ حرفه)
function stem(w) {
  for (const suf of ["های", "ها"]) {
    if (w.length - suf.length >= 3 && w.endsWith(suf)) return w.slice(0, -suf.length);
  }
  return w;
}

const isJozveWord = (w) => w.startsWith("جزو");
// کلمه‌هایی که فقط نوع فایل خواسته‌شده رو می‌گن، نه اسم درس
const KIND_WORDS = new Set(["کتاب", "کتابش", "کتابای", "تمرین", "تمرینات", "تمرینا", "تمرینای", "تمرینش", "حل", "المسائل", "حلالمسائل",
  "پایان", "پایانترم", "میان", "میانترم", "ترم", "امتحان", "امتحانات", "امتحانش", "منبع", "منابع",
  "کار", "کاری", "کارها", "کارهای", "کارای", "کارهاش"]);
// کلمه‌های گپ («کی امتحان داریم؟») که با اضافه‌شدن «امتحان/کتاب» به ماشه، نباید کلمه‌ی جستجو بشن
const CHAT_WORDS = new Set(["داریم", "داشتیم", "دارین", "کیه", "چیه", "کجا", "کجاس", "چطور", "چطوری", "چند", "چندمه", "چنده", "کدوم", "کی", "شروع", "میشه", "بود", "بودن", "هستن", "خوبه", "سخته", "اسونه"]);
export function wantsFileWords(words) {
  const has = (w) => words.includes(w);
  return words.some((w) => isJozveWord(w) || w.startsWith("کتاب") || w.startsWith("تمرین") || w.startsWith("امتحان") || w === "پایانترم" || w === "میانترم" || w === "حلالمسائل")
    || (has("نمونه") && words.some((w) => w.startsWith("سوال")))
    || ((has("پایان") || has("میان")) && has("ترم"))
    || (has("حل") && has("المسائل"))
    // «سوالات X رو کسی داره؟» بی «نمونه»؛ «سوال» تنها نه («یه سوال داشتم»)
    || words.some((w) => /^(سوالات|سوالای)$/.test(w))
    // «گزارش کار آز فیزیک ۲»
    || words.some((w, i) => /^گزارش/.test(w) && /^کار/.test(words[i + 1] || ""));
}

// جدول مخفف و هم‌معنی درس‌ها: هم روی پرسش و هم روی اسم/کپشن فایل اجرا می‌شه،
// پس «جزوه OS» به فایل «سیستم عامل» می‌رسه. ورودی‌ها روی متن یکسان‌شده (normFa) هستن؛ ترتیب مهمه.
// عدد چسبیده («os2») جدا می‌شه: «سیستم عامل 2».
const ALIASES = [
  ["os|operating system|operating systems", "سیستم عامل"],
  ["ds|data structure|data structures|ساختمان داده ها|ساختمان دادها|داده ساختارها|داده ساختار ها|داده ساختار|ساختارهای داده|ساختار های داده|ساختار داده ها|ساختار داده", "ساختمان داده"],
  ["db|database|databases|دیتابیس|دیتا بیس", "پایگاه داده"],
  ["ai|artificial intelligence|مبانی هوش مصنوعی", "هوش مصنوعی"],
  // نام‌های رسمی سرفصل مهندسی کامپیوتر (وزارت علوم، ۱۴۰۳) و اسم‌های خودمونی‌شون
  // چارت‌های قدیمی (ورودی ۹۶ به بعد، نرم‌افزار و IT) و دروس عمومی
  ["ریزپردازنده و زبان اسمبلی|ریز پردازنده و زبان اسمبلی|ریزپردازنده و اسمبلی|زبان ماشین و اسمبلی|زبان ماشین|اسمبلی|میکرو", "ریزپردازنده"],
  ["هوش مصنوعی و سیستم های خبره|هوش مصنوعی و سیستم خبره", "هوش مصنوعی"],
  ["اصول طراحی کامپایلر|اصول کامپایلر", "کامپایلر"],
  ["سیگنال ها و سیستم ها|سیگنال و سیستم|سیگنال سیستم", "سیگنال"],
  ["مدارهای واسط|مدار های واسط|مدار واسط|interface", "مدار واسط"],
  ["طراحی شی گرای سیستم ها|طراحی شی گرا|شی گرا|oop", "شی گرا"],
  ["مدارهای مجتمع پرتراکم|مدار های مجتمع پرتراکم|vlsi", "پرتراکم"],
  ["زبان انگلیسی عمومی|زبان انگلیسی|انگلیسی عمومی", "زبان عمومی"],
  ["زبان و ادبیات فارسی|ادبیات فارسی|فارسی عمومی|زبان فارسی", "فارسی"],
  ["اقتصاد مهندسی|engineering economy", "اقتصاد"],
  ["تاریخ فرهنگ و تمدن اسلامی|تاریخ و تمدن اسلامی|تاریخ تمدن اسلامی|تاریخ تمدن", "تاریخ تمدن"],
  ["اندیشه اسلامی ۱|اندیشه اسلامی 1|اندیشه ۱", "اندیشه 1"],
  ["اندیشه اسلامی ۲|اندیشه اسلامی 2|اندیشه ۲", "اندیشه 2"],
  ["انقلاب اسلامی ایران|انقلاب اسلامی", "انقلاب"],
  ["دانش خانواده و جمعیت|دانش خانواده|خانواده و جمعیت", "دانش خانواده"],
  ["تفسیر موضوعی نهج البلاغه|نهج البلاغه", "نهج البلاغه"],
  ["تربیت بدنی ۱|تربیت بدنی 1|ورزش ۱|ورزش 1", "تربیت بدنی 1"],
  ["تربیت بدنی ۲|تربیت بدنی 2|ورزش ۲|ورزش 2", "تربیت بدنی 2"],
  ["مبانی کامپیوتر و برنامه سازی|مبانی کامپیوتر و برنامه نویسی|مبانی برنامه سازی|مبانی برنامه نویسی|مبانی کامپیوتر|fundamentals of programming", "مبانی کامپیوتر"],
  ["advanced programming|برنامه سازی پیشرفته|برنامه نویسی پیشرفته", "برنامه سازی پیشرفته"],
  ["برنامه نویسی", "برنامه سازی"],
  ["مدارهای الکتریکی و الکترونیکی|مدار های الکتریکی و الکترونیکی|مدار الکتریکی و الکترونیکی|مدارهای الکتریکی|مدار های الکتریکی|electric circuits", "مدار الکتریکی"],
  ["مدارهای منطقی|مدار های منطقی", "مدار منطقی"],
  ["طراحی کامپیوتری سیستم های دیجیتال|طراحی سیستم های دیجیتال|سیستم های دیجیتال|سیستم دیجیتال|digital systems|digital design", "طراحی سیستم دیجیتال"],
  ["سیستم های نهفته و بی درنگ|سیستم های نهفته|سیستم نهفته|نهفته و بی درنگ|embedded systems|embedded", "سیستم نهفته"],
  ["شبکه های کامپیوتری|شبکه کامپیوتری|computer networks", "شبکه"],
  ["امنیت سیستم های کامپیوتری|امنیت شبکه|security", "امنیت"],
  ["تحلیل و طراحی نرم افزار|تحلیل و طراحی سیستم ها|تحلیل و طراحی سیستم|تحلیل سیستم", "تحلیل طراحی نرم افزار"],
  ["software engineering", "مهندسی نرم افزار"],
  ["روش پژوهش و ارائه|روش پژوهش و ارایه|روش تحقیق", "روش پژوهش"],
  ["زبان تخصصی کامپیوتر", "زبان تخصصی"],
  ["طراحی پایگاه داده ها|طراحی پایگاه داده|پایگاه داده ها|پایگاه دادها", "پایگاه داده"],
  ["طراحی زبان های برنامه سازی|طراحی زبانهای برنامه سازی|اصول طراحی زبان", "طراحی زبان"],
  ["طراحی کامپایلرها|طراحی کامپایلر|compilers|compiler", "کامپایلر"],
  ["داده کاوی|دیتا ماینینگ|دیتاماینینگ|data mining", "داده کاوی"],
  ["روش های عددی|numerical", "محاسبات عددی"],
  ["linear algebra", "جبر خطی"],
  ["information retrieval", "بازیابی اطلاعات"],
  ["شبیه سازی کامپیوتری", "شبیه سازی"],
  ["آمار و احتمال مهندسی|آمار و احتمال|احتمال و آمار|آمار احتمال|statistics|probability|amar", "آمار"],
  ["ریاضیات گسسته|ریاضی گسسته|ساختمان های گسسته|ساختمانهای گسسته|ساختمان گسسته|discrete|discrete math", "گسسته"],
  ["نظریه زبان ها و ماشین|نظریه زبانها و ماشین|نظریه زبان و ماشین|نظریه ماشین ها|نظریه ماشینها|نظریه ماشین|نظریه زبان ها|نظریه زبانها|اتوماتا|automata|toc", "نظریه زبان"],
  ["differential equations", "معادلات دیفرانسیل"],
  ["ریاضیات", "ریاضی"],
  ["computer architecture|memari", "معماری کامپیوتر"],
  ["ریز پردازنده|میکروپروسسور|microprocessor|micro", "ریزپردازنده"],
  ["logic circuit|logic circuits|digital logic", "مدار منطقی"],
  ["algorithm|algorithms|algo", "الگوریتم"],
  ["signal|signals", "سیگنال"],
  ["network|networks|networking", "شبکه"],
  ["physics|physic|fizik|فیزیک عمومی", "فیزیک"],
  ["riazi|riyazi|ریاضی عمومی", "ریاضی"],
  ["zaban", "زبان"],
  ["electronic|electronics", "الکترونیک"],
  ["assembly", "ریزپردازنده"],
  ["python", "پایتون"],
].map(([from, to]) => [new RegExp(`(?<= )(?:${from.split("|").map((a) => normFa(a)).join("|")})(?: ?(\\d))?(?= )`, "g"), normFa(to)]);
// «آز فیزیک» (با مد) = آزمایشگاه؛ «از» بی‌مد حرف اضافه‌ست و دست نمی‌خوره
const LAB_SHORT = /آز(?=[\s\u200c._-]*(فیزیک|شیمی|مدار|الکترونیک|ریز|معماری|سیستم|شبکه|پایگاه|منطق|کامپیوتر|زبان|سیگنال|سخت|نرم|کنترل))/g;
export function canonFa(text) {
  let t = ` ${normFa(String(text || "").replace(LAB_SHORT, "آزمایشگاه "))} `;
  // «ریاضی یک»، «فیزیک دو» → عدد (فقط بعد از اسم درس‌های شماره‌دار؛ «یک جزوه» دست نمی‌خوره)
  t = t.replace(/(?<= )(ریاضی|فیزیک|اندیشه|اسلامی|الکتریکی|ترکیبی|کارگاه|معارف|عمومی) (یک|دو|سه)(?= )/g, (_, a, n) => `${a} ${{ "یک": 1, "دو": 2, "سه": 3 }[n]}`);
  // «ترم پیش/قبل/های قبل» یعنی ترم گذشته، نه «زبان پیش»
  t = t.replace(/(?<= )(ترم|ترمای|ترمهای|ترم های)( های)? (پیش|قبل|قبلی|گذشته)(?= )/g, "ترم");
  // «فیزیک2» → «فیزیک 2»
  t = t.replace(/(?<= )([\u0600-\u06FF]{2,})(\d)(?= )/g, "$1 $2");
  for (const [re, to] of ALIASES) t = t.replace(re, (_, d) => (d ? `${to} ${d}` : to));
  // فامیلی دوتکه: «محمد نژاد» = «محمدنژاد»، «حسن زاده» = «حسن‌زاده» (هم پرسش، هم فایل)
  t = t.replace(SURNAME_SPLIT, "$1$2");
  return t.trim();
}
const SURNAME_SPLIT = /(?<= )([\u0600-\u06FF]{2,}) (نژاد|زاده|پور|نیا|فر|راد|منش|وند|خواه|کیا|نسب)(?= )/g;
// اسم استاد بعد از «استاد/دکتر/…» در متن پرسش (توکن‌های کانونی). خواسته شده ولی فایلش نیست = بی‌صدا
// اسم کوچیک رایج: «جلال حسن زاده»، «سحر خوش فطرت» بی‌فایل = استاد خواسته‌شده (بی‌صدا)، ولی «گروهی تقلبی» گپه
const FIRST_NAMES = new Set("آرش آرین آزاده آمنه ابراهیم ابوالفضل احد احمد اردشیر ارش ارین ازاده اسماعیل اصغر اللهوردی الناز اله الهام الهه امنه امید امیر امیرحسین امیرعلی اکبر ایرج ایوب بابک بهاره بهروز بهزاد بهنام بیژن ترانه تقی توحید جعفر جلال جلیل جمال جواد حامد حدیث حسام حسن حسین حمید حمیدرضا حمیده خدیجه خلیل داود داوود راضیه رامین رحمان رحیم رسول رضا رضوان رقیه رویا ریحانه زری زهرا زینب سارا ساسان سامان ستاره سجاد سحر سعید سمانه سمیرا سمیه سهیل سوده سولماز سونیا سپیده سکینه سیاوش سیما سینا شاهین شاپور شایان شبنم شقایق شهاب شهرام شهلا شهناز شیرین شیما شیوا صادق صدیقه صغری طاهره طیبه عادل عارف عاطفه عالیه عباس عبدالله عذرا عرفان علی عیسی غلامحسین غلامرضا غلامعلی فائزه فاطمه فاطیما فرامرز فرزاد فرزانه فرشاد فرشته فرناز فرهاد فریبا فریده فریدون قاسم لاله لیلا لیلی مازیار مجتبی مجید محبوبه محسن محمد محمدامین محمدحسین محمدرضا محمدعلی محمدمهدی محمود مختار مرتضی مرضیه مریم مسعود مصطفی معصومه ملیحه منصور منوچهر منیره منیژه مهتاب مهدی مهران مهرداد مهری مهسا مهناز موسی میترا میلاد مینا نادر نازنین ناصر نجمه نرگس نسرین نسیم نصرالله نعمت نفیسه نگار نیلوفر نیما هادی هاشم هاله هانیه هدی هومن وجیهه وحید ولی پروانه پرویز پریا پریسا پوریا پویا پیمان ژیلا کاظم کامران کبری کریم کورش کوروش کیمیا کیوان گلاره گلناز یاسر یاسمن یزدان یعقوب یوسف یونس یگانه".split(" ").map((w) => normFa(w)));
const PROF_NOT_NAME = new Set(["دیگه", "دیگ", "دیگری", "دیگهای", "خودمون", "خودم", "مهم", "میشناسه", "میشناسید", "میشناسین", "خوب", "خوبی", "بهتر"]);
const PROF_MARK = new Set(["استاد", "استادِ", "دکتر", "مهندس", "خانم", "خانوم", "اقای", "اقا", "جناب", "سرکار"]);
export function profTerms(text) {
  const words = canonFa(text).split(" ").filter(Boolean);
  const out = new Set();
  for (let i = 0; i < words.length; i++) {
    if (!PROF_MARK.has(words[i])) continue;
    for (let j = i + 1; j < Math.min(words.length, i + 4); j++) {
      const w = stem(words[j]);
      if (PROF_MARK.has(w) || /^\d+$/.test(w) || isJozveWord(w) || REQUEST_WORDS.has(w)) break;
      if (STOP_WORDS.has(w) || w.length < 2) continue;
      if (courseAnyWords().has(w) || PROF_NOT_NAME.has(w)) break;
      out.add(w);
    }
  }
  return out;
}

// توکن‌های قابل جستجو: بدون کلمه‌های بی‌اثر، «جزوه»، و کلمه‌های تک‌حرفی
// canon=false: بدون جدول مخفف (برای تشخیص اسم فایل نامفهوم؛ «os2.pdf» اسم واضحی نیست)
export function tokensOf(text, canon = true) {
  const out = [];
  for (const raw of (canon ? canonFa(text) : normFa(text)).split(" ")) {
    // عدد تک‌رقمی («ریاضی ۲») نگه داشته می‌شه؛ حرف تنها نه
    if ((raw.length < 2 && !/^\d$/.test(raw)) || STOP_WORDS.has(raw) || isJozveWord(raw)) continue;
    const w = stem(raw);
    if (!out.includes(w)) out.push(w);
    if (out.length >= MAX_TOKENS) break;
  }
  return out;
}

// گپ درباره‌ی جزوه/امتحان، نه درخواست فایل (اسکن خروجی گروه، ۱۰ آذر ۱۴۰۵):
// «امتحان از جزوه میاد؟»، «جزو معارفه؟»، «من جزوه دارم خواستی بگو»، «کسی فردا امتحان X داره؟»، «امتحان X کی هست؟»
const NOTES_PREP = new Set(["از", "عین", "تو", "توی", "مثل", "حد", "سطح", "طبق", "با", "شبیه"]);
const JOZ_NOT_FILE = /^(گیرند|معارف|دروس|درس|رشته|گروه|کدوم|بخش|سوابق|واحد|\d)/;
const OFFER_WORDS = new Set(["دارم", "میفرستم", "بفرستم", "میدم", "خواستی", "خواستین", "خواستید", "خواست", "میخواین", "میخواید"]);
const NEED_WORDS = new Set(["لازم", "نیاز", "میخوام", "میخواستم", "خوام", "خواستم"]);
const SEND_WORDS = /^(بفرست(?!م$)|میفرستی|میفرستین|میفرستید|لازم$|نیاز$|میخوام$|میخواستم$|خوام$|خواستم$)/;
const EXAM_CHAT = new Set(["فردا", "امروز", "الان", "پسفردا", "تایم", "تایمش", "ساعت", "تاریخ", "زمان", "چند", "چنده", "چطور", "چطوره",
  "چطوری", "چجور", "سطح", "میدونه", "میدونید", "میدونین", "دونه", "خبر", "خبری", "اطلاع", "پاس", "برنامشو", "مجازی",
  "مجازیه", "حضوری", "گفتن", "گفته", "گفتن؟", "چیا", "سراغ", "میشناسه", "میشناسین", "شناسه", "بلد", "شهریور", "تیر", "خرداد", "بهمن", "کی", "کیه", "عوض", "سخت", "راحته"]);
// «استاد X جزوه میده؟»: درباره‌ی استاده، نه درخواست فایل
const GIVE_WORDS = new Set(["میده", "میدن", "نمیده", "داده", "میگیره", "میگه", "حجمه", "کمه", "زیاده", "راحته", "سخته", "چطوره", "چطوریه", "کرده", "تهیه", "فرستاد", "فرستادن", "بخونیم", "کافیه", "بهتره", "بود", "میگیری"]);
const STRONG_ASK = new Set(["داره", "نداره", "ندارین", "ندارید", "نداری", "ندارن", "دارین", "دارید", "دارن", "داری", "دارد", "بفرسته", "بفرستین", "بفرستید", "بفرستی", "بفرستن", "کجاست"]);
// «تاریخ امتحان» گپه؛ «تاریخ تحلیلی/تمدن» اسم درسه
const examChatAt = (words, i) => EXAM_CHAT.has(words[i]) && !(words[i] === "تاریخ" && /^(تحلیلی|تحلیل|تمدن|فرهنگ|صدر|اسلام|و)$/.test(words[i + 1] || ""));
const isJozveAt = (words, i) => {
  const w = words[i];
  if (!isJozveWord(w)) return false;
  // «جزو» بی «ه»: «جزو معارفه؟»، «جزو گیرندگان»، «جزو ۲ درصد» حرف اضافه‌ست
  if (w === "جزو" && (!words[i + 1] || JOZ_NOT_FILE.test(words[i + 1]) || !courseAnyWords().has(stem(words[i + 1])))) return false;
  return true;
};
function isFileChat(words, classic, q = true) {
  const joz = words.map((_, i) => i).filter((i) => isJozveAt(words, i));
  // «پیش‌نیاز/هم‌نیاز» درباره‌ی انتخاب واحده، نه «نیاز دارم»
  const prereq = words.some((w, i) => /^(پیشنیاز|همنیاز)/.test(w) || (w === "نیاز" && /^(پیش|هم)$/.test(words[i - 1] || "")));
  if (prereq) return true;
  const need = words.some((w) => NEED_WORDS.has(w) || SEND_WORDS.test(w));
  // «مگه»: سؤال بلاغی («کدوم جزوه داره مگه»)؛ «تدریس»: درباره‌ی کلاس؛ «نخوادش»: خرید/فروش کتاب کاغذی
  const strong0 = words.some((w) => STRONG_ASK.has(w) && w !== "داره" && w !== "نداره");
  if (!need && !strong0 && words.some((w) => w === "مگه" || w.startsWith("تدریس"))) return true;
  if (words.some((w) => /^(نخواد|نمیخواد|نمیخوادش|نخوادش|نمیخوان)$/.test(w))) return true;
  // بدون «؟»: «X جزوه داره»، «میتونه جزوه بگیری» خبره، نه پرسش؛ فقط «کسی/دارین/بفرستید/لازم دارم» درخواسته
  // «X رو داره»، «کی داره» هم درخواسته
  const asker = words.some((w, i) => w === "کسی" || w === "کسیکه" || (STRONG_ASK.has(w) && !/^(داره|نداره|دارد|دارن|ندارن)$/.test(w))
    || (w === "داره" && /^(رو|را|کی|کیا)$/.test(words[i - 1] || "")));
  if (!q && !need && !asker) return true;
  // پیشنهاد فایل («من جزوه دارم، خواستی پیام بده»)
  if (!need && words.some((w) => OFFER_WORDS.has(w))) return true;
  // ترکی: «جزوه‌سی وار؟»، «واریز؟»
  const strong = words.some((w) => STRONG_ASK.has(w) || /^وار(یز|سیز|می|دی)?$/.test(w));
  // «باغمیشه جزوه میده؟»، «سوالاش راحته یا نه؟»: بدون «داره/بفرستید» درباره‌ی استاد/درسه
  if (!strong && !need && words.some((w) => GIVE_WORDS.has(w))) return true;
  // «برنامه‌ی میان‌ترم/امتحانات» فایل جزوه نیست
  if (words.some((w, i) => /^برنامه/.test(w) && /^(امتحان|میان|میانترم|پایان|پایانترم)/.test(words[i + 1] || ""))) return true;
  // فقط «؟»/«میشه»/«هست» بدون «داره/بفرستید» و جمله‌ی بلند: گپه («امار چون جزوش زیاد میشه فک کنم…»)
  if (!strong && !need && words.length > 7) return true;
  if (classic) {
    const sample = words.includes("نمونه") && words.some((w) => w.startsWith("سوال"));
    if (!sample && !joz.length) return true; // فقط «جزو»ی حرف اضافه
    // همه‌ی «جزوه»ها بعد از «از/عین/تو…»: درباره‌ی جزوه حرف می‌زنه
    if (!sample && !need && joz.every((i) => i > 0 && NOTES_PREP.has(words[i - 1]))) return true;
    return false;
  }
  // فقط کتاب/تمرین/امتحان: «هست/کسی» کافی نیست («میانترم مدار تو طباطبایی هست؟»)
  if (!strong && !need) return true;
  // «زبان میان ترم داره؟» یعنی درس میان‌ترم داره؛ «میان ترم زبان کسی داره؟» درخواسته
  if (!need && !asker) return true;
  // فقط کتاب/تمرین/امتحان: گپ امتحان («کی هست؟»، «فردا»، «چطوره») جواب نمی‌گیره
  // ولی «سوالات X رو دارین؟ امتحانش چطوره؟» هنوز درخواسته
  const asksPapers = strong && words.some((w) => w.startsWith("سوال") || w === "برگه" || w === "نمونه");
  if (words.some((_, i) => examChatAt(words, i)) && !need && !asksPapers) return true;
  // «امتحان/میان‌ترم» تنها بدون «سوال/برگه/نمونه» یا «بفرستید»: معمولاً «کسی امتحان X داره؟» یعنی امتحان داره، نه فایل
  // «کسی پایان ترم X رو داره؟» درخواسته؛ فقط «امتحان» تنها دوپهلوئه
  const examOnly = words.some((w) => w.startsWith("امتحان"))
    && !words.some((w) => w.startsWith("کتاب") || w.startsWith("تمرین") || w === "حلالمسائل" || w === "حل" || w === "پایانترم" || w === "میانترم" || w === "پایان" || w === "میان");
  if (examOnly && !need && !words.some((w) => w.startsWith("سوال") || w === "برگه" || w === "نمونه")) {
    const prevTerm = words.some((w, i) => w.startsWith("ترم") && /^(پیش|قبل|قبلی|گذشته|های)$/.test(words[i + 1] || ""));
    if (!prevTerm) return true;
  }
  return false;
}

// پرسش جزوه: کلمه‌ای که با «جزو» شروع بشه (یا «نمونه سوال») + علامت سؤال یا کلمه‌ی درخواست؛ خروجی کلمه‌های جستجو یا null
export function parseJozveRequest(text) {
  const raw = String(text || "");
  if (!raw || raw.startsWith("/")) return null;
  const words = normFa(raw).split(" ").filter(Boolean);
  if (!words.length || words.length > MAX_WORDS) return null;
  // «جزوه…»، «نمونه سوال»، «پایان‌ترم/میان‌ترم/امتحان…»، «کتاب…»، «تمرین…»، «حل المسائل»
  if (!wantsFileWords(words)) return null;
  const askWord = words.some((w) => REQUEST_WORDS.has(w));
  const asks = /[؟?]/.test(raw) || askWord;
  if (!asks) return null;
  // «کتاب/تمرین/امتحان» توی گپ زیاد میاد («کی امتحان داریم؟»): اینا فقط با کلمه‌ی درخواست («داره»، «میخوام») پرسش حساب می‌شن
  const classic = words.some(isJozveWord) || (words.includes("نمونه") && words.some((w) => w.startsWith("سوال")));
  // «میشه» دوپهلوئه («امتحانا مجازی میشه؟»): برای کتاب/تمرین/امتحان کلمه‌ی درخواست واقعی لازمه
  const strongAsk = words.some((w) => REQUEST_WORDS.has(w) && w !== "میشه");
  if (!classic && !strongAsk) return null;
  if (isFileChat(words, classic, /[؟?]/.test(raw))) return null;
  // کلمه‌های نوع («کتاب»، «تمرین»، «پایان ترم») جستجو نمی‌شن؛ فقط رتبه رو عوض می‌کنن (requestKind)
  return labTerms(tokensOf(raw).filter((w) => !KIND_WORDS.has(w) && !CHAT_WORDS.has(w))).slice(0, MAX_TERMS);
}
// «گزارش کار» یعنی فایل آز: جای «گزارش» خود «ازمایشگاه» جستجو می‌شه (وگرنه «گزارش» تنها، آز درس دیگه رو میاره)
const labTerms = (ts) => (ts.includes("گزارش") ? [...new Set(ts.map((t) => (t === "گزارش" ? "ازمایشگاه" : t)))] : ts);

// فایل قابل ثبت پیام گروه (PDF، Word، PowerPoint، Excel، ZIP/RAR)
export function groupDocOf(msg) {
  const d = msg && msg.document;
  if (!d) return null;
  const name = String(d.file_name || "");
  const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  if (!FILE_EXT.has(ext) && !FILE_MIME.test(String(d.mime_type || ""))) return null;
  return { file_name: name, file_key: String(d.file_unique_id || ""), file_size: Number(d.file_size) || 0 };
}

// عکس گروه: فقط وقتی جواب یه درخواست («پایان ترم ریاضی کسی داره؟») باشه یا کپشنش نوع فایل رو بگه
// (عکس معمولی و میم ثبت نمی‌شه). اسم فایل نداره؛ اسم دکمه از کپشن یا متن همون درخواست میاد.
const PHOTO_CAPTION_KIND = /جزو|نمونه سوال|پایان ?ترم|میان ?ترم|امتحان|تمرین|حل ?المسائل/;
function photoOf(msg) {
  const p = msg && Array.isArray(msg.photo) && msg.photo.length ? msg.photo[msg.photo.length - 1] : null;
  return p ? { file_name: "", file_key: String(p.file_unique_id || ""), file_size: Number(p.file_size) || 0 } : null;
}
export function groupPhotoOf(msg) {
  const p = photoOf(msg);
  if (!p) return null;
  const r = msg.reply_to_message;
  const repliesToRequest = r && !r.photo && parseJozveRequest(r.text || r.caption || "");
  return repliesToRequest || photoKindCaption(msg.caption) ? p : null;
}
// کپشن عکس که خودش می‌گه نمونه سوال/جزوه است: باید اسم درس داشته باشه، کوتاه باشه و اطلاعیه/خبر نباشه
// («امتحانات حضوری است»، «تعویق امتحانات پایان‌ترم»، «تاریخ پایان ترم زبان ترکیبی» عکس سوال نیستن)
const PHOTO_NEWS = /اطلاعیه|اطلاع|تعویق|تاریخ|برگزار|حضوری|مجازی|فوری|پیگیری|سخنگو|وزارت|رئیس|رییس|کمیته|#/;
const PHOTO_CAPTION_MAX_LINES = 4;
export function photoKindCaption(caption) {
  const c = String(caption || "");
  const head = captionHead(c);
  if (!PHOTO_CAPTION_KIND.test(normFa(c)) || weakFileName(head)) return false;
  if (c.split("\n").filter((l) => l.trim()).length > PHOTO_CAPTION_MAX_LINES) return false;
  if (PHOTO_NEWS.test(c) || PHOTO_NEWS.test(normFa(c))) return false;
  return labelHasCourse(head);
}
export const groupMediaOf = (msg) => groupDocOf(msg) || groupPhotoOf(msg);

// کلمه‌های جستجوی یک فایل: نام فایل (بی‌پسوند) + کپشن + درس و استاد (اگه دستی مشخص شده)
// کپشن: فقط دو خط اول غیرخالی، و فقط خط‌های کوتاه (عنوان). خط بلند = توضیح/معرفی کتاب، جستجو رو شلوغ می‌کنه
// (مثلاً معرفی کتاب یادگیری ماشین که «شبکه‌های عصبی» داره نباید برای «جزوه شبکه» بیاد)
const CAPTION_LINE_MAX_WORDS = 12;
export function captionHead(caption) {
  return String(caption || "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 2)
    .filter((l) => l.split(/\s+/).length <= CAPTION_LINE_MAX_WORDS).join(" ");
}
export function fileTokens(f) {
  // «(1)» آخر اسم فایل شماره‌ی کپی دانلوده، نه شماره‌ی درس (وگرنه «ریاضی ۱» به «ریاضی 2 (1)» می‌خوره)
  const name = String(f.file_name || "").replace(/\.[a-z0-9]{1,5}$/i, "").replace(/\s*[(（]\s*[0-9۰-۹]{1,2}\s*[)）]\s*$/, "");
  return tokensOf(`${name} ${f.course || ""} ${f.professor || ""} ${captionHead(f.caption)}`);
}

// نام فایل بی‌معنی: هیچ کلمه‌ی ۳حرفی‌ای جز کلمه‌های عمومی (scan، IMG، فایل…) نداره
const GENERIC = new Set(["scan", "scanned", "img", "image", "doc", "document", "file", "new", "final", "copy", "photo", "camscanner",
  "telegram", "whatsapp", "untitled", "download", "اسکن", "فایل", "جدید", "نسخه", "عکس", "کپی"]);
export function weakFileName(name) {
  return !tokensOf(String(name || "").replace(/\.[a-z0-9]{1,5}$/i, ""), false)
    .some((t) => (t.match(/\p{L}/gu) || []).length >= 3 && !GENERIC.has(t.replace(/\d+$/, "")));
}

// کلید اسم برای تشخیص فایل تکراری: اسم یکسان‌شده بدون «(1)» کپی دانلود
export function nameKey(fileName) {
  const n = String(fileName || "").replace(/\s*[(（]\s*[0-9۰-۹]{1,2}\s*[)）]\s*(?=\.[a-z0-9]{1,5}$|$)/i, "");
  return normFa(n);
}
// حجم و کلید اسم (برای پیدا کردن همون فایل که دوباره فرستاده یا فوروارد شده)
async function saveFileMeta(env, fileId, f) {
  const size = Number(f.file_size) || 0;
  if (!fileId || !size) return;
  await env.DB.prepare("INSERT OR REPLACE INTO group_file_meta (file_id, file_size, name_key) VALUES (?, ?, ?)")
    .bind(fileId, size, nameKey(f.file_name)).run();
}
// همون فایل که قبلاً با برچسب ثبت شده (شناسه‌ی یکتای تلگرام یکی، یا اسم و حجم یکی)؛ خود این پیام حساب نمی‌شه
export async function findTaggedDuplicate(env, fileId, doc) {
  if (doc.file_key) {
    const r = await env.DB.prepare(
      "SELECT * FROM group_files WHERE file_key = ? AND id != ? AND course != '' ORDER BY id LIMIT 1"
    ).bind(doc.file_key, fileId || 0).first();
    if (r) return r;
  }
  const size = Number(doc.file_size) || 0;
  const key = nameKey(doc.file_name);
  if (!size || !key) return null;
  return env.DB.prepare(
    `SELECT g.* FROM group_file_meta m JOIN group_files g ON g.id = m.file_id
     WHERE m.name_key = ? AND m.file_size = ? AND m.file_id != ? AND g.course != '' ORDER BY g.id LIMIT 1`
  ).bind(key, size, fileId || 0).first();
}

// ثبت یک فایل در ایندکس (تکراری بی‌اثره: UNIQUE(chat_id, message_id))
export async function indexFile(env, f) {
  const tokens = fileTokens(f);
  const ins = await env.DB.prepare(
    `INSERT OR IGNORE INTO group_files (source, chat_id, message_id, file_name, caption, file_key, date_utc, course, professor)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(f.source, String(f.chat_id), f.message_id, f.file_name || "", String(f.caption || "").slice(0, 1000), f.file_key || "", f.date_utc || nowS(), f.course || "", f.professor || "").run();
  if (!ins || !ins.meta || !ins.meta.changes) return false;
  const row = await env.DB.prepare("SELECT id FROM group_files WHERE chat_id = ? AND message_id = ?")
    .bind(String(f.chat_id), f.message_id).first();
  if (!row) return false;
  for (const t of tokens) {
    await env.DB.prepare("INSERT OR IGNORE INTO group_file_tokens (token, file_id) VALUES (?, ?)").bind(t, row.id).run();
  }
  await saveFileMeta(env, row.id, f);
  // همان فایل که دوباره (مثلاً بی‌کپشن) فرستاده شده: کلمه‌های نسخه‌های قبلی رو هم می‌گیره تا جدیدترین لینک پیدا بشه
  if (f.file_key) {
    const { results: prev } = await env.DB.prepare(
      "SELECT id FROM group_files WHERE file_key = ? AND id < ? ORDER BY id DESC LIMIT 5"
    ).bind(f.file_key, row.id).all();
    for (const p of prev) {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO group_file_tokens (token, file_id) SELECT token, ? FROM group_file_tokens WHERE file_id = ?"
      ).bind(row.id, p.id).run();
    }
  }
  return true;
}

// بولتن (برنامه/شماره کلاس دانشکده‌ها و ساختمان‌ها، بولتن معارف) جزوه نیست و ثبت نمی‌شه
// لیست دروس ارائه‌شده/انتخاب واحد هم جزوه نیست (مگه اینکه «جزوه» یا «نمونه سوال» توش باشه)
const BULLETIN = /بولتن|بلتن|bult[ae]n|bolt[ae]n|bulletin|برنامه کلاس|شماره کلاس/;
const COURSE_LIST = /لیست دروس|دروس (عمومی|تخصصی|ارائه|ارایه|مهر|بهمن)|برنامه هفتگی|برنامه اولیه|انتخاب واحد/;
export function isBulletin(fileName, caption) {
  const t = normFa(`${fileName || ""} ${caption || ""}`);
  if (BULLETIN.test(t)) return true;
  return COURSE_LIST.test(t) && !/جزو|نمونه سوال/.test(t);
}

// پیام گروه با فایل → ثبت (در ساعت سکوت هم، چون فقط نوشتن در DB است و پیامی فرستاده نمی‌شه)
export async function indexGroupMessage(env, msg) {
  const doc = groupMediaOf(msg);
  if (!doc || isBulletin(doc.file_name, msg.caption)) return false;
  const ok = await indexFile(env, {
    source: "group", chat_id: msg.chat.id, message_id: msg.message_id,
    file_name: doc.file_name, caption: msg.caption || "", file_key: doc.file_key, file_size: doc.file_size, date_utc: msg.date,
  });
  if (ok && msg.media_group_id) await shareAlbumLabel(env, msg, doc);
  if (!ok || !needsLabel(doc.file_name, msg.caption)) return ok;
  // فایل بی‌نشون: ۱) اگه جواب یه پیامه («جزوه ریاضی کسی داره؟») کلمه‌های همون پیام؛ ۲) وگرنه منتظر پیام بعدی فرستنده
  const id = await fileIdOf(env, msg.chat.id, msg.message_id);
  const r = msg.reply_to_message;
  const replied = r && hintTokens(r.text || r.caption || "");
  if (replied) return addFileLabel(env, id, replied, r.text || r.caption || "");
  if (msg.from && !msg.from.is_bot) {
    const now = msg.date || nowS();
    await env.DB.prepare("DELETE FROM group_pending WHERE chat_id = ? AND user_id = ? AND at_utc < ?")
      .bind(String(msg.chat.id), msg.from.id, now - PENDING_SECS).run();
    await env.DB.prepare("INSERT OR REPLACE INTO group_pending (chat_id, user_id, file_id, at_utc) VALUES (?, ?, ?, ?)")
      .bind(String(msg.chat.id), msg.from.id, id, now).run();
  }
  return ok;
}

// ---- آلبوم: فایل‌هایی که با هم فرستاده شدن (۲ تا ۱۰ تا) ----
// فایل بی‌اسم درس («derivate.pdf»، «هوپیتال.pdf») کلمه‌های درس و استاد فایل هم‌آلبومش («جزوه ریاضی ۱») رو می‌گیره
const ALBUM_SECS = 600;
export function albumLabelTokens(f) {
  const name = String(f.file_name || "").replace(/\.[a-z0-9]{1,5}$/i, "").replace(/^\s*[(（]\s*[0-9۰-۹]{1,2}\s*[)）]\s*/, "");
  const text = `${name} ${f.course || ""} ${f.professor || ""} ${captionHead(f.caption)}`;
  if (!labelHasCourse(text)) return null;
  const ts = tokensOf(text);
  const out = new Set();
  ts.forEach((t, i) => {
    if (courseAnyWords().has(t)) out.add(t);
    else if (/^\d+$/.test(t) && i > 0 && courseAnyWords().has(ts[i - 1])) out.add(t);
  });
  for (const p of profTerms(text)) out.add(p);
  return out.size ? [...out] : null;
}
async function shareAlbumLabel(env, msg, doc) {
  const chat = String(msg.chat.id), album = String(msg.media_group_id), now = msg.date || nowS();
  const id = await fileIdOf(env, msg.chat.id, msg.message_id);
  if (!id) return;
  await env.DB.prepare("DELETE FROM group_album WHERE at_utc < ?").bind(now - ALBUM_SECS).run();
  await env.DB.prepare("INSERT OR IGNORE INTO group_album (chat_id, album_id, file_id, at_utc) VALUES (?, ?, ?, ?)").bind(chat, album, id, now).run();
  const { results: sibs } = await env.DB.prepare(
    `SELECT g.id, g.file_name, g.caption, g.course, g.professor FROM group_album a JOIN group_files g ON g.id = a.file_id
     WHERE a.chat_id = ? AND a.album_id = ? AND a.file_id != ? LIMIT 10`
  ).bind(chat, album, id).all();
  if (!sibs.length) return;
  const mine = albumLabelTokens({ file_name: doc.file_name, caption: msg.caption || "" });
  const pairs = [];
  if (mine) { for (const s of sibs) if (!albumLabelTokens(s)) for (const t of mine) pairs.push([t, s.id]); }
  else { const from = sibs.map(albumLabelTokens).find(Boolean); if (from) for (const t of from) pairs.push([t, id]); }
  if (!pairs.length) return;
  const st = "INSERT OR IGNORE INTO group_file_tokens (token, file_id) VALUES (?, ?)";
  await env.DB.batch(pairs.slice(0, 60).map(([t, f]) => env.DB.prepare(st).bind(t, f)));
}

// ---- فایل‌های بی‌نشون (اسم نامفهوم و بدون کپشن معنی‌دار) ----
const PENDING_SECS = 180; // پیام متنی تا ۳ دقیقه بعد از فایل
const HINT_MAX_WORDS = 12;
export const needsLabel = (fileName, caption) => weakFileName(fileName) && weakFileName(captionHead(caption));

// متنی که می‌شه کپشن فایل حسابش کرد: پرسش جزوه (کلمه‌هاش) یا جمله‌ی کوتاه معنی‌دار؛ دستور و پیام بلند نه
export function hintTokens(text) {
  const t = String(text || "").trim();
  if (!t || t.startsWith("/")) return null;
  const req = parseJozveRequest(t);
  if (req) return req.length ? req : null;
  if (/[؟?]/.test(t) || normFa(t).split(" ").length > HINT_MAX_WORDS || weakFileName(t)) return null;
  const toks = tokensOf(t).filter((w) => !HINT_FILLER.has(w));
  return toks.length ? toks : null;
}
const HINT_FILLER = new Set(["اینم", "اینه", "اینو", "اینا", "اونم", "بفرما", "بفرمایید", "بیا", "بیاین", "فرستادم", "گذاشتم", "همینه", "ایناهاش", "بچها", "دوستان"]);

async function fileIdOf(env, chatId, messageId) {
  const row = await env.DB.prepare("SELECT id FROM group_files WHERE chat_id = ? AND message_id = ?").bind(String(chatId), messageId).first();
  return row ? row.id : null;
}

// کلمه‌ها به فایل اضافه می‌شن و متن (اگه کپشن معنی‌دار نداشت) کپشنش می‌شه تا روی دکمه هم بیاد
async function addFileLabel(env, fileId, tokens, text) {
  if (!fileId || !tokens || !tokens.length) return false;
  for (const t of tokens) {
    await env.DB.prepare("INSERT OR IGNORE INTO group_file_tokens (token, file_id) VALUES (?, ?)").bind(t, fileId).run();
  }
  const row = await env.DB.prepare("SELECT caption FROM group_files WHERE id = ?").bind(fileId).first();
  if (row && weakFileName(captionHead(row.caption))) {
    const line = String(text || "").split("\n")[0].trim().slice(0, 200);
    await env.DB.prepare("UPDATE group_files SET caption = ? WHERE id = ?").bind(line, fileId).run();
  }
  return true;
}

// پیام متنی گروه: اگه فرستنده‌ش تازه فایل بی‌نشون فرستاده، همین پیام نشون اون فایل(ها) می‌شه.
// فقط اولین پیام متنی بعد از فایل حساب می‌شه (چه به درد بخوره چه نه)، تا گپ بعدی روی فایل نیفته.
export async function attachPendingText(env, msg) {
  if (!msg.from || msg.from.is_bot || !msg.text) return false;
  const { results } = await env.DB.prepare(
    "SELECT file_id, at_utc FROM group_pending WHERE chat_id = ? AND user_id = ? LIMIT 10"
  ).bind(String(msg.chat.id), msg.from.id).all();
  if (!results.length) return false;
  await env.DB.prepare("DELETE FROM group_pending WHERE chat_id = ? AND user_id = ?").bind(String(msg.chat.id), msg.from.id).run();
  const now = msg.date || nowS();
  const toks = hintTokens(msg.text);
  if (!toks) return false;
  let n = 0;
  for (const r of results) if (now - r.at_utc <= PENDING_SECS && (await addFileLabel(env, r.file_id, toks, msg.text))) n += 1;
  return n > 0;
}

export const TAG_ACK_TTL = 300; // «ثبت شد» / «حذف شد»: ۵ دقیقه
export const TAG_HELP_TTL = 600; // راهنما: ۱۰ دقیقه (باید خونده بشه)
export const TAG_HELP = "📎 برای ثبت این فایل، اسم درس (و اگه می‌دونی استاد) رو بعد از /tag بنویس:\n/tag ریاضی ۱ حسن زاده\n\n✏️ اشتباه شد؟ دوباره /tag بزن، جای قبلی رو می‌گیره.\n🗑 برای حذف از جزوه‌ها: /untag\n\n(این پیام ۱۰ دقیقه دیگه پاک می‌شه)";

export const JOZVE_ANSWER_TTL = 1800;
async function tempMark(env, chatId, messageId, ttl) {
  await env.DB.prepare(
    "INSERT INTO metro_messages (chat_id, message_id, delete_at_utc) VALUES (?, ?, ?) ON CONFLICT(chat_id, message_id) DO UPDATE SET delete_at_utc = excluded.delete_at_utc"
  ).bind(chatId, messageId, nowS() + ttl).run();
}

// پیام موقت ربات (ثبت شد / حذف شد): کران دقیقه‌ای (cleanupMetroMessages) بعد از ۱۰ دقیقه پاکش می‌کنه
async function tempAck(env, chatId, replyTo, text, ttl = TAG_ACK_TTL) {
  const ack = await tg(env, "sendMessage", { chat_id: chatId, reply_to_message_id: replyTo, disable_notification: true, text });
  if (ack && ack.message_id) {
    await env.DB.prepare(
      "INSERT INTO metro_messages (chat_id, message_id, delete_at_utc) VALUES (?, ?, ?) ON CONFLICT(chat_id, message_id) DO UPDATE SET delete_at_utc = excluded.delete_at_utc"
    ).bind(chatId, ack.message_id, nowS() + ttl).run();
  }
  return ack;
}

// /untag (ریپلای روی فایل یا عکس؛ ادمین یا فرستنده‌ی همون فایل): فایل کلاً از جزوه‌ها حذف می‌شه و دیگه جواب درخواستی نمی‌شه.
// خود پیام توی گروه می‌مونه؛ اگه بعداً /tag بخوره دوباره ثبت می‌شه.
export async function handleUntagCommand(env, msg, isAdminUser) {
  const r = msg.reply_to_message;
  const doc = r && (groupDocOf(r) || photoOf(r));
  const allowed = isAdminUser || (r && r.from && msg.from && r.from.id === msg.from.id);
  if (!doc || !allowed) return false;
  const id = await fileIdOf(env, msg.chat.id, r.message_id);
  if (!id) {
    await tempAck(env, msg.chat.id, r.message_id, "این فایل توی جزوه‌ها ثبت نشده بود.");
    return false;
  }
  const row = await env.DB.prepare("SELECT course FROM group_files WHERE id = ?").bind(id).first();
  await removeGroupFile(env, id);
  await logTag(env, msg, id, r.message_id, "untag", row ? row.course : "");
  await tempAck(env, msg.chat.id, r.message_id, "🗑 از جزوه‌ها حذف شد.");
  return true;
}

// حذف فایل از جزوه‌ها (پست گروه می‌مونه): ایندکس، کلمه‌ها، حجم و بکاپ
export async function removeGroupFile(env, id) {
  await env.DB.prepare("DELETE FROM group_file_tokens WHERE file_id = ?").bind(id).run();
  await env.DB.prepare("DELETE FROM group_files WHERE id = ?").bind(id).run();
  await env.DB.prepare("DELETE FROM group_file_meta WHERE file_id = ?").bind(id).run();
  await dropBackup(env, id);
}

// لاگ /tag و /untag برای «مدیریت محتوا»ی مالک؛ فقط ۳۰۰ تای آخر نگه داشته می‌شه
export const TAG_LOG_KEEP = 300;
async function logTag(env, msg, fileId, fileMsgId, action, label) {
  const u = msg.from || {};
  const name = [u.first_name, u.last_name].filter(Boolean).join(" ") || (u.username ? `@${u.username}` : String(u.id || ""));
  const ins = await env.DB.prepare(
    "INSERT INTO group_tag_log (at_utc, user_id, user_name, file_id, chat_id, message_id, action, label) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(msg.date || nowS(), u.id || 0, name.slice(0, 64), fileId || 0, String(msg.chat.id), fileMsgId, action, String(label || "").slice(0, 200)).run();
  const last = ins && ins.meta ? Number(ins.meta.last_row_id) : 0;
  if (last > TAG_LOG_KEEP) await env.DB.prepare("DELETE FROM group_tag_log WHERE id <= ?").bind(last - TAG_LOG_KEEP).run();
}

// برچسب باید اسم یه درس داشته باشه («آینده مهندسی کامپیوتر» و «سلام» ثبت نمی‌شن)؛ کلمه‌های کلی مثل «مهندسی» و «کامپیوتر» به تنهایی حساب نمی‌شن
const GENERIC_COURSE_WORDS = new Set(["مهندسی", "کامپیوتر", "کامپیوتری", "سیستم", "طراحی", "مبانی", "اصول", "ازمایشگاه", "آزمایشگاه", "کارگاه", "عمومی",
  "روش", "پیشرفته", "کاربرد", "کاربردهای", "فناوری", "اطلاعات", "مدیریت", "تاریخ", "اسلامی", "اسلام", "پیش", "رسمی", "نظری", "عملی", "سازمانی", "ساخت"]);
let courseVocab = null;
function courseWords() {
  if (!courseVocab) {
    courseVocab = new Set();
    for (const n of COURSE_NAMES) for (const t of tokensOf(n)) if (!/^\d+$/.test(t) && !GENERIC_COURSE_WORDS.has(t)) courseVocab.add(t);
  }
  return courseVocab;
}
// همه‌ی کلمه‌های اسم درس‌ها (کلی‌ها هم): کلمه‌ای که اینجا نیست اسم استاد یا گپه
let courseAll = null;
function courseAnyWords() {
  if (!courseAll) { courseAll = new Set(); for (const n of COURSE_NAMES) for (const t of tokensOf(n)) courseAll.add(t); }
  return courseAll;
}
export function labelHasCourse(label) {
  const v = courseWords();
  return tokensOf(label).some((t) => v.has(t));
}
export const TAG_NO_COURSE = "❔ اسم درس توی برچسب نیست، ثبت نشد. مثال:\n/tag جزوه ریاضی ۱ استاد حسن زاده";

// /tag درس استاد — ریپلای روی فایل گروه؛ ادمین یا خود فرستنده‌ی فایل. فایل ثبت‌نشده همین‌جا ثبت می‌شه.
export async function handleTagCommand(env, msg, arg, isAdminUser) {
  const r = msg.reply_to_message;
  const doc = r && (groupDocOf(r) || photoOf(r));
  const allowed = isAdminUser || (r && r.from && msg.from && r.from.id === msg.from.id);
  const toks = tokensOf(arg || "");
  if (!doc || !allowed || !toks.length) {
    // راهنما فقط برای خود فرستنده‌ی فایل (نه ادمین یا بقیه) تا /tag خالی نشه اسپم
    const own = r && r.from && msg.from && r.from.id === msg.from.id;
    if (doc && own) {
      // راهنما موقته (۱۰ دقیقه) و زیر خود فایل میاد، چون پیام دستور ممکنه پاک بشه
      await tempAck(env, msg.chat.id, r.message_id, TAG_HELP, TAG_HELP_TTL);
    }
    return false;
  }
  // برچسب بی‌درس (شوخی/اسپم): ادمین‌ها آزادن (درس تازه‌ای که توی فهرست نیست)
  if (!isAdminUser && !labelHasCourse(arg)) {
    await tempAck(env, msg.chat.id, r.message_id, TAG_NO_COURSE, TAG_HELP_TTL);
    return false;
  }
  let id = await fileIdOf(env, msg.chat.id, r.message_id);
  if (!id) {
    await indexFile(env, { source: "group", chat_id: msg.chat.id, message_id: r.message_id, file_name: doc.file_name, caption: r.caption || "", file_key: doc.file_key, file_size: doc.file_size, date_utc: r.date || nowS() });
    id = await fileIdOf(env, msg.chat.id, r.message_id);
  }
  if (!id) return false;
  await saveFileMeta(env, id, doc);
  // همون فایل قبلاً با برچسب ثبت شده (دوباره فرستاده یا فوروارد شده): ثبت دوم نمی‌شه، نسخه‌ی قبلی معرفی می‌شه
  const dup = await findTaggedDuplicate(env, id, doc);
  if (dup) {
    const link = fileLink(env, dup);
    await tempAck(env, msg.chat.id, r.message_id, `📌 این فایل قبلاً ثبت شده: ${String(dup.course).slice(0, 100)}${link ? `\n${link}` : ""}`);
    return false;
  }
  // تگ جای تگ قبلی رو می‌گیره: کلمه‌های فایل از نو ساخته می‌شن (اسم فایل + کپشن اصلی پیام + همین تگ)،
  // پس اگه کسی اشتباه تگ کرد، با یه /tag درست، کلمه‌های اشتباه پاک می‌شن
  const keep = fileTokens({ file_name: doc.file_name, caption: r.caption || "" });
  await env.DB.prepare("DELETE FROM group_file_tokens WHERE file_id = ?").bind(id).run();
  for (const t of [...new Set([...keep, ...toks])]) {
    await env.DB.prepare("INSERT OR IGNORE INTO group_file_tokens (token, file_id) VALUES (?, ?)").bind(t, id).run();
  }
  // برچسب دستی همیشه کپشن دکمه می‌شه
  // course هم پر می‌شه چون labelOf اول course رو نشون می‌ده (اسم فایل فینگلیش «madar Electeriki» ضعیف حساب نمی‌شه و جای برچسب رو می‌گرفت)
  const label = String(arg).trim().slice(0, 200);
  await env.DB.prepare("UPDATE group_files SET caption = ?, course = ? WHERE id = ?").bind(label, label, id).run();
  // بکاپ خصوصی (خطاش جلوی ثبت تگ رو نمی‌گیره؛ کران بعداً دوباره امتحان می‌کنه)
  try { await ensureBackup(env, id, msg.chat.id, r.message_id, label); } catch (e) { console.error("tag_backup_error", String(e && e.message || e).slice(0, 200)); }
  await logTag(env, msg, id, r.message_id, "tag", label);
  await tempAck(env, msg.chat.id, r.message_id, `🏷 ثبت شد: ${String(arg).trim().slice(0, 100)}`);
  return true;
}

// نوع درخواست از متن پرسش: «نمونه سوال/امتحان/پایانترم» = exam، وگرنه jozve
export function requestKind(text) {
  const t = normFa(text);
  if (/نمونه سوال|سوالات|سوالای|امتحان|پایان ?ترم|میان ?ترم|final|midterm/.test(t)) return "exam";
  if (/(^| )جزو/.test(t)) return "jozve";
  if (/(^| )تمرین|حل ?المسائل/.test(t)) return "exercise";
  if (/(^| )(کتاب|منبع|منابع)/.test(t)) return "book";
  return "jozve";
}
// فایل از همون نوعی هست که خواسته شده؟ (کتاب/تمرین/نمونه سوال نبود → بی‌صدا)
export function matchesKind(r, kind) {
  const k = fileKinds(r);
  if (kind === "exercise") return k.has("exercise") || k.has("answer");
  return k.has(kind);
}

// نوع فایل از اسم و کپشن (برای رتبه‌بندی، نه فیلتر): جزوه، نمونه‌سوال، آزمایشگاه، کتاب، پاسخنامه/آزمونک
const KIND_RE = {
  jozve: /جزو|jozve|jozveh|خلاصه|اسلاید|slide|lecture|note|فصل|جلسه/,
  exam: /نمونه سوال|سوالات|سوال|امتحان|پایان ?ترم|میان ?ترم|final|midterm|mid term|exam|ازمون(?!ک)/,
  lab: /ازمایشگاه|ازمایش|گزارش کار|دستور کار|\blab\b|laboratory/,
  book: /کتاب|جلد|هالیدی|halliday|مرجع|\bbook|edition|ویرایش|ترجمه/,
  chart: /چارت|chart|سرفصل|تقویم|شهریه|برنامه درسی|برنامه ازمایشگاه|برنامه امتحان/,
  answer: /پاسخنامه|پاسخ|جواب|ازمونک|solution|quiz|کاربرگ/,
  exercise: /تمرین|حل ?المسائل|homework|\bhw\b|assignment|سری/,
};
export function fileKinds(r) {
  const t = canonFa(`${r.file_name || ""} ${captionHead(r.caption)}`);
  return new Set(Object.keys(KIND_RE).filter((k) => KIND_RE[k].test(t)));
}
// امتیاز نوع: چیزی که خواسته شده بالا، چیزی که خواسته نشده (آز، کتاب، پاسخ آزمونک) پایین
function kindScore(kinds, kind, terms) {
  const asked = (re) => terms.some((t) => re.test(t));
  let s = 0;
  if (kind === "exam") s += kinds.has("exam") ? 6 : kinds.has("jozve") ? 1 : 0;
  else if (kind === "book") s += (kinds.has("book") ? 10 : kinds.has("jozve") ? 1 : 0) - (kinds.has("exercise") ? 3 : 0); // خود کتاب قبل از حل‌المسائلش
  else if (kind === "exercise") s += kinds.has("exercise") ? 10 : kinds.has("answer") ? 5 : kinds.has("jozve") ? 1 : 0;
  else s += kinds.has("jozve") ? 4 : kinds.has("exam") ? -2 : 0;
  if (kinds.has("lab") && !asked(/^(ازمایش|گزارش|دستور)/)) s -= 8;
  if (kinds.has("book") && kind !== "book" && !asked(/^(کتاب|جلد)/)) s -= 3;
  if (kinds.has("chart") && !asked(/^(چارت|chart|سرفصل)/)) s -= 8;
  if (kinds.has("answer") && kind !== "exercise" && !asked(/^(پاسخ|جواب|ازمونک|کاربرگ)/)) s -= 4;
  return s;
}

// جستجو: هر کلمه با پیشوند روی کلید اصلی. اول فقط فایل‌هایی که همه‌ی کلمه‌ها رو دارن؛
// اگه هیچی نبود و ۳+ کلمه بود، همه جز یکی. بعد رتبه: نوع فایل، کلمه توی اسم، جدیدتر.
export async function searchFiles(env, terms, kind = "jozve", profs = new Set(), limit = MAX_RESULTS) {
  if (!terms.length) return [];
  // اسم استاد: کلمه‌ی غیردرسی. آخرین کلمه‌ی هر اسم (فامیلی) اجباریه؛ کلمه‌ی قبلش (اسم کوچیک) اختیاری
  const isName = (t) => !/^\d+$/.test(t) && !courseAnyWords().has(t);
  const firstNames = (ts) => new Set(ts.filter((t, i) => isName(t) && i + 1 < ts.length && isName(ts[i + 1])));
  let firstName = firstNames(terms);
  const score = new Map();
  const missing = new Set();
  const hit = new Map();
  for (const t of terms) {
    // عدد دقیق («ریاضی ۱» نباید به «11-24» تاریخ اسم فایل بخوره)؛ کلمه با پیشوند
    const exact = /^\d+$/.test(t);
    const { results } = await env.DB.prepare(
      "SELECT DISTINCT file_id FROM group_file_tokens WHERE token >= ? AND token < ? LIMIT ?"
    ).bind(t, exact ? `${t}\u0000` : `${t}\uffff`, PER_TERM).all();
    if (!results.length) missing.add(t);
    hit.set(t, new Set(results.map((r) => r.file_id)));
    for (const r of results) score.set(r.file_id, (score.get(r.file_id) || 0) + 1);
  }
  // کلمه‌ای که توی هیچ فایلی نیست و اسم درس هم نیست (غلط تایپی «دوشتان»، اسم کوچیک استاد) حساب نمی‌شه
  // استاد خواسته شده («استاد رفعتی») و هیچ فایلی ازش نیست: بی‌صدا، نه فایل استاد دیگه (مالک، ۱۰ آذر ۱۴۰۵)
  // اسم کامل بی‌فایل («جلال حسن زاده»: اسم و فامیلی هر دو بی‌فایل) هم استاد خواسته‌شده‌ست
  const fullNameMissing = (t) => { const i = terms.indexOf(t); return i > 0 && FIRST_NAMES.has(terms[i - 1]); };
  if ([...missing].some((t) => isName(t) && !firstName.has(t) && (profs.has(t) || fullNameMissing(t)))) return [];
  const dropped = [...missing].filter((t) => !courseAnyWords().has(t));
  if (dropped.length && dropped.length < terms.length) {
    terms = terms.filter((t) => !dropped.includes(t));
    // کلمه‌ای کنار گذاشته شد و چیزی که می‌مونه اسم هیچ درسی نیست («نظرتون … مجازی»): گپه، جواب نمی‌ده
    if (!terms.some((t) => courseAnyWords().has(t))) return [];
    firstName = firstNames(terms);
  }
  // فقط «آز/گزارش کار» بی اسم درس («گزارش کارهاشو بفرستین»، «آز مدارالکتریکی» که درسش شناخته نشد): بی‌صدا، نه آز فیزیک
  if (terms.includes("ازمایشگاه") && !terms.some((t) => t !== "ازمایشگاه" && courseAnyWords().has(t))) return [];
  // فایلی که فامیلی استاد خواسته‌شده رو نداره هیچ‌وقت نمیاد (نه با «همه جز یکی»)
  // اجباری: فامیلی استادی که با «استاد/دکتر…» خواسته شده، و شماره‌ی درس («ریاضی ۱» نباید ریاضی ۲ بیاره)
  const surnames = terms.filter((t) => (profs.has(t) && !firstName.has(t)) || /^\d+$/.test(t));
  const hasSurnames = (id) => surnames.every((t) => (hit.get(t) || new Set()).has(id));
  let ids = [...score.entries()].filter(([, n]) => n >= terms.length).map(([id]) => id);
  if (!ids.length && terms.length >= 3) ids = [...score.entries()].filter(([id, n]) => n >= terms.length - 1 && hasSurnames(id)).map(([id]) => id);
  // کم بود و کلمه‌ی جاافتاده اسم کوچیک استاده («فاطمه» دشتی): «همه جز اون» هم بیاد، پایین‌تر
  else if (ids.length < MAX_RESULTS && terms.length >= 3) {
    const soft = firstName;
    const extra = [...score.entries()].filter(([id, n]) => n === terms.length - 1 && hasSurnames(id) && [...soft].some((t) => !(hit.get(t) || new Set()).has(id))).map(([id]) => id);
    ids = ids.concat(extra);
  }
  ids = ids.sort((a, b) => score.get(b) - score.get(a) || b - a).slice(0, 40);
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT id, source, chat_id, message_id, file_name, caption, file_key, course, professor FROM group_files WHERE id IN (${ids.map(() => "?").join(",")})`
  ).bind(...ids).all();
  const nameHits = (r) => { const n = ` ${canonFa(`${r.file_name} ${r.course || ""} ${r.professor || ""}`)} `; return terms.filter((t) => n.includes(` ${t}`)).length; };
  // چارت/سرفصل و فایل آزمایشگاه وقتی خواسته نشده اصلاً نمیان (آز فیزیک درس جداست، چارت جزوه نیست)
  const unasked = (re) => !terms.some((t) => re.test(t));
  for (let i = results.length - 1; i >= 0; i--) {
    const k = fileKinds(results[i]);
    const labAsked = !unasked(/^(ازمایش|گزارش|دستور)/);
    // آز خواسته شده ولی فایل آز نیست (جزوه‌ی خود درس) → نه؛ آز درس جداست
    if ((k.has("chart") && unasked(/^(چارت|chart|سرفصل)/)) || (k.has("lab") !== labAsked)) results.splice(i, 1);
  }
  const rank = new Map(results.map((r) => [r.id, score.get(r.id) * 20 + kindScore(fileKinds(r), kind, terms) + nameHits(r) * 2]));
  // همان فایل (file_key یکی) که چند بار فرستاده شده: بهترین امتیاز نسخه‌ها، ولی لینک جدیدترین
  const best = new Map();
  for (const r of results) if (r.file_key) best.set(r.file_key, Math.max(best.get(r.file_key) ?? -1e9, rank.get(r.id)));
  for (const r of results) if (r.file_key) rank.set(r.id, best.get(r.file_key));
  results.sort((a, b) => rank.get(b.id) - rank.get(a.id) || b.id - a.id);
  const seen = new Set();
  const out = [];
  for (const r of results) {
    // یک فایل که چند بار فرستاده شده (همان file_key یا همان اسم و کپشن) فقط یک بار، جدیدترین
    // همان اسم دکمه هم تکراری حساب می‌شه (دو دکمه‌ی هم‌اسم برای کاربر یکی‌ان)
    const keys = [r.file_key, `n:${normFa(r.file_name)}|${normFa(captionHead(r.caption))}`, `l:${normFa(labelOf(r, 0))}`].filter(Boolean);
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

// لینک پست: سوپرگروه خصوصی (فقط اعضا) یا کانال عمومی جزوه
export function fileLink(env, r) {
  if (r.source === "channel") {
    const u = env.JOZVE_PUBLIC_USERNAME || "";
    return u ? `https://t.me/${u}/${r.message_id}` : null;
  }
  const s = String(r.chat_id);
  return s.startsWith("-100") ? `https://t.me/c/${s.slice(4)}/${r.message_id}` : null;
}

function labelOf(r, i) {
  const named = [r.course, r.professor].filter(Boolean).join(" — ");
  // اسم فایل نامفهوم (CamScanner…، 1_978….pdf) ولی کپشن داره: خط اول کپشن
  const captionLine = String(r.caption || "").split("\n")[0].trim();
  const base = named || (captionLine && weakFileName(r.file_name) ? captionLine : r.file_name) || String(r.caption || "").split("\n")[0] || `فایل ${i + 1}`;
  return Array.from(base).slice(0, 60).join("");
}

// پرسش جزوه در گروه: فقط وقتی چیزی پیدا بشه ریپلای می‌کنه
export async function answerJozveRequest(env, msg, terms) {
  if (!terms || !terms.length) return false;
  const kind = requestKind(msg.text || msg.caption || "");
  const found = await searchFiles(env, terms, kind, profTerms(msg.text || msg.caption || ""));
  if (!found.length) return recordMiss(env, msg.text || msg.caption || "", kind); // پیدا نشد: بی‌صدا (پیام اضافه توی گروه نمی‌ره)
  // کتاب/تمرین/نمونه سوال خواسته شده ولی از اون نوع هیچی نیست: بی‌صدا (مالک: جزوه جاشون نشون داده نشه)
  if (kind !== "jozve" && !found.some((r) => matchesKind(r, kind))) return recordMiss(env, msg.text || msg.caption || "", kind);
  const header = "این‌ها پیدا شد؛ روی هر مورد بزن تا پستش باز شه:";
  const rows = found
    .map((r, i) => ({ r, i, url: fileLink(env, r) }))
    .filter((x) => x.url)
    .map((x) => [{ text: labelOf(x.r, x.i), url: x.url }]);
  if (!rows.length) return false;
  const sent = await tg(env, "sendMessage", {
    chat_id: msg.chat.id, reply_to_message_id: msg.message_id, disable_web_page_preview: true,
    text: header,
    reply_markup: { inline_keyboard: rows },
  });
  // جواب جزوه بعد از ۳۰ دقیقه پاک می‌شه تا گروه شلوغ نمونه (کران دقیقه‌ای)
  if (sent && sent.message_id) await tempMark(env, msg.chat.id, sent.message_id, JOZVE_ANSWER_TTL);
  return true;
}

// جستجوی تایپی در پیوی: همون موتور گروه، بدون نیاز به «کسی داره؟». خروجی ردیف‌های دکمه‌ی لینک یا null
export function dmSearchTerms(text) {
  const raw = String(text || "").trim();
  if (!raw || raw.startsWith("/")) return [];
  const words = normFa(raw).split(" ").filter(Boolean);
  if (!words.length || words.length > MAX_WORDS) return [];
  return labTerms(tokensOf(raw).filter((w) => !KIND_WORDS.has(w) && !CHAT_WORDS.has(w))).slice(0, MAX_TERMS);
}
export const looksLikeFileAsk = (text) => wantsFileWords(normFa(String(text || "")).split(" ").filter(Boolean));
// ---- درس‌های خواسته‌شده‌ی بی‌فایل (برای مالک): فقط کلید درس + نوع، مثل «ریاضی 1 · نمونه سوال» ----
const KIND_FA = { exam: "نمونه سوال", book: "کتاب", exercise: "تمرین", lab: "آز" };
export function missCourseKey(text, kind = "jozve") {
  const ts = tokensOf(String(text || ""));
  const out = [];
  ts.forEach((t, i) => {
    if (courseAnyWords().has(t) && t !== "ازمایشگاه") out.push(t);
    else if (/^\d+$/.test(t) && i > 0 && courseAnyWords().has(ts[i - 1])) out.push(t);
  });
  if (!out.length || !labelHasCourse(out.join(" "))) return "";
  const k = [...new Set(out)].slice(0, 6).join(" ");
  if (/ازمایش|گزارش کار/.test(normFa(text))) kind = "lab";
  return KIND_FA[kind] ? `${k} · ${KIND_FA[kind]}` : k;
}
export async function recordMiss(env, text, kind = "jozve") {
  const key = missCourseKey(text, kind);
  if (key) {
    await env.DB.prepare(
      "INSERT INTO group_miss (course_key, n, last_utc) VALUES (?, 1, ?) ON CONFLICT(course_key) DO UPDATE SET n = n + 1, last_utc = excluded.last_utc"
    ).bind(key.slice(0, 80), nowS()).run();
  }
  return false;
}
export async function dmSearchRows(env, text) {
  const p = await dmSearchPage(env, text, 0);
  return p ? p.rows : null;
}
// «بیشتر» در پیوی: صفحه‌ی page (۳تایی، حداکثر DM_MAX_PAGES صفحه). more = صفحه‌ی بعد هست
export const DM_PAGE = 3;
export const DM_MAX_PAGES = 4;
export async function dmSearchPage(env, text, page = 0) {
  const terms = dmSearchTerms(text);
  if (!terms.length || page < 0 || page >= DM_MAX_PAGES) return null;
  const kind = requestKind(text);
  const found = await searchFiles(env, terms, kind, profTerms(text), (page + 1) * DM_PAGE + 1);
  if (!found.length) return null;
  if (kind !== "jozve" && !found.some((r) => matchesKind(r, kind))) return null;
  const all = found.map((r, i) => ({ r, i, url: fileLink(env, r) })).filter((x) => x.url);
  const rows = all.slice(page * DM_PAGE, (page + 1) * DM_PAGE).map((x) => [{ text: labelOf(x.r, x.i), url: x.url }]);
  if (!rows.length) return null;
  return { rows, more: all.length > (page + 1) * DM_PAGE && page + 1 < DM_MAX_PAGES };
}

// فایل‌های تگ‌خورده‌ی گروه (/tag) برای منوی پیوی: تگ به «نوع؟ درس استاد/دکتر استاد» شکسته می‌شه
// مثال: «جزوه مدار الکتریکی استاد سرهنگ زاده» → جزوه، مدار الکتریکی، سرهنگ زاده
const TAG_KIND_HEAD = /^(جزوه|جزوات|جزوه ی|نمونه سوال(ات)?|سوالات|امتحان|پایان ?ترم|میان ?ترم|تمرین(ات)?|حل ?المسائل|کتاب|منبع)( |$)/;
export function parseTagLabel(label) {
  let t = String(label || "").replace(/\u200c/g, " ").replace(/\s+/g, " ").trim();
  let head = "";
  for (let i = 0; i < 3; i++) {
    const m = normFa(t).match(TAG_KIND_HEAD);
    if (!m) break;
    head += ` ${m[1]}`;
    t = t.split(" ").slice(m[0].trim().split(" ").length).join(" ");
  }
  const parts = t.split(/ (?:استاد|دکتر|مهندس|اقای|آقای|خانم) /);
  let course = parts[0].replace(/^(استاد|دکتر) .*/, "").trim();
  const professor = parts.slice(1).join(" ").trim();
  const nh = normFa(head);
  const kind = /سوال|امتحان|ترم/.test(nh) ? "exam" : /کتاب|منبع/.test(nh) ? "book" : "note";
  return { course, professor, kind };
}
// ردیف‌های تگ‌خورده برای یک نوع منو (note/exam/book)؛ اسم درس با درس‌های کانال یکی می‌شه («ریاضی1» = «ریاضی ۱»)
export const TAG_MENU_LIMIT = 500;
export async function taggedMenuRows(env, kind, knownCourses = []) {
  const { results } = await env.DB.prepare(
    "SELECT id, source, chat_id, message_id, file_name, caption, course FROM group_files WHERE course > '' ORDER BY course LIMIT ?"
  ).bind(TAG_MENU_LIMIT).all();
  const known = new Map(knownCourses.map((c) => [canonFa(c), c]));
  const out = [];
  for (const r of results) {
    const p = parseTagLabel(r.course);
    if (!p.course) continue;
    let k = p.kind;
    if (k === "note") { const ks = fileKinds(r); if (ks.has("exam")) k = "exam"; else if (ks.has("book")) k = "book"; }
    if (k !== kind) continue;
    const url = fileLink(env, r);
    if (!url) continue;
    const c = canonFa(p.course);
    const course = known.get(c) || p.course;
    if (!known.has(c)) known.set(c, course);
    out.push({ id: r.id, course, professor: p.professor || "نامشخص", url, label: Array.from(String(r.caption || r.course)).slice(0, 60).join("") });
  }
  return out;
}

// ثبت فایل‌های کانال جزوه در همین ایندکس (از handleJozvePost و /jozve_reindex)
export async function indexChannelFile(env, row, kindLabel) {
  return indexFile(env, {
    source: "channel", chat_id: env.JOZVE_CHANNEL, message_id: row.channel_msg_id,
    file_name: row.file_name || "", caption: [kindLabel, row.course, row.professor, row.title].filter(Boolean).join(" "),
    file_key: "", date_utc: row.created_utc || nowS(),
  });
}

// ردیف ایندکس یک پست کانال جزوه (فقط source='channel'؛ ردیف‌های گروه و /tag دست نمی‌خورن)
async function channelIndexId(env, channelMsgId) {
  if (!env.JOZVE_CHANNEL || !Number.isSafeInteger(Number(channelMsgId))) return null;
  const row = await env.DB.prepare("SELECT id FROM group_files WHERE chat_id = ? AND message_id = ? AND source = 'channel'")
    .bind(String(env.JOZVE_CHANNEL), Number(channelMsgId)).first();
  return row ? row.id : null;
}

// حذف پست کانال از ایندکس جستجو (حذف از پیوی مالک و /jozve_remove): ردیف، کلمه‌ها و بکاپ احتمالی
export async function dropChannelIndex(env, channelMsgId) {
  const id = await channelIndexId(env, channelMsgId);
  if (!id) return false;
  await env.DB.prepare("DELETE FROM group_file_tokens WHERE file_id = ?").bind(id).run();
  await env.DB.prepare("DELETE FROM group_files WHERE id = ?").bind(id).run();
  await env.DB.prepare("DELETE FROM group_file_meta WHERE file_id = ?").bind(id).run();
  await dropBackup(env, id);
  return true;
}

// ویرایش فیلدهای پست کانال از پیوی: کپشن ایندکس به همون فرمت indexChannelFile و کلمه‌ها از نو با fileTokens
// (course و professor برای ردیف‌های کانال خالی می‌مونن، مثل ثبت اول)
export async function syncChannelIndex(env, row, kindLabel) {
  const id = await channelIndexId(env, row.channel_msg_id);
  if (!id) return false;
  const caption = [kindLabel, row.course, row.professor, row.title].filter(Boolean).join(" ").slice(0, 1000);
  const cur = await env.DB.prepare("SELECT file_name FROM group_files WHERE id = ?").bind(id).first();
  const tokens = fileTokens({ file_name: (cur && cur.file_name) || row.file_name || "", caption });
  await env.DB.prepare("UPDATE group_files SET caption = ? WHERE id = ?").bind(caption, id).run();
  await env.DB.prepare("DELETE FROM group_file_tokens WHERE file_id = ?").bind(id).run();
  for (const t of tokens) {
    await env.DB.prepare("INSERT OR IGNORE INTO group_file_tokens (token, file_id) VALUES (?, ?)").bind(t, id).run();
  }
  return true;
}

// بازسازی ایندکس کانال (جدول‌های کوچک و محدود جزوه و نمونه‌سوال؛ فقط مالک)
export async function reindexChannel(env) {
  let n = 0;
  for (const [table, label] of [["jozve_files", "جزوه"], ["exam_files", "نمونه سوال"]]) {
    const { results } = await env.DB.prepare(
      `SELECT course, professor, title, file_name, channel_msg_id, created_utc FROM ${table}`
    ).all();
    for (const r of results) if (await indexChannelFile(env, r, label)) n += 1;
  }
  return n;
}

// ---- روشن/خاموش جواب‌دادن ربات به درخواست جزوه در گروه (فقط مالک) ----
// خاموش: نه جواب «کسی داره؟»، نه /tag، نه برچسب از پیام بعدی. ثبت بی‌صدای فایل‌ها ادامه داره تا موقع روشن‌شدن ایندکس کامل باشه.
export async function jozveBotOn(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'jozve_group_on'").first();
  return !row || String(row.value) !== "0";
}
async function setJozveBot(env, on) {
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('jozve_group_on', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(on ? "1" : "0").run();
}
function jozveBotPanel(on) {
  return {
    text: on ? "📚 ربات جزوه‌ی گروه: روشن ✅\nبه «جزوه‌ی … کسی داره؟» جواب می‌ده." : "📚 ربات جزوه‌ی گروه: خاموش ⛔️\nجواب نمی‌ده؛ فایل‌های تازه بی‌صدا ثبت می‌شن.",
    reply_markup: { inline_keyboard: [[{ text: on ? "خاموش کن" : "روشن کن", callback_data: on ? "jt:0" : "jt:1" }]] },
  };
}
// /jozve_bot [on|off] — فقط مالک
export async function jozveBotCommand(env, chatId, isOwnerUser, arg) {
  if (!isOwnerUser) return;
  const a = String(arg || "").trim().toLowerCase();
  if (a === "on" || a === "off") await setJozveBot(env, a === "on");
  return tg(env, "sendMessage", { chat_id: chatId, ...jozveBotPanel(await jozveBotOn(env)) });
}
export async function handleJozveBotCallback(env, cq, isOwnerUser) {
  if (!isOwnerUser) return tg(env, "answerCallbackQuery", { callback_query_id: cq.id, text: "فقط مالک" });
  const on = cq.data === "jt:1";
  await setJozveBot(env, on);
  await tg(env, "answerCallbackQuery", { callback_query_id: cq.id, text: on ? "روشن شد" : "خاموش شد" });
  return tg(env, "editMessageText", { chat_id: cq.message.chat.id, message_id: cq.message.message_id, ...jozveBotPanel(on) });
}

// ---- بکاپ فایل‌های تگ‌خورده ----
// موقع /tag فایل به کانال خصوصی BACKUP_CHANNEL کپی می‌شه (عمومی نمی‌شه).
// ساعتی یه بار (دقیقه‌ی ۱۷) فایل‌هایی که ۶ ساعت چک نشدن دسته‌ای امتحان می‌شن: کپی آزمایشی بی‌صدا به بکاپ و پاک‌کردنش.
// اگه تلگرام بگه پیام گروه دیگه نیست، فقط همون فایل از بکاپ به کانال عمومی (JOZVE_CHANNEL) کپی می‌شه
// و ردیف group_files به پیام کانال اشاره می‌کنه، پس دکمه‌ها (گروه، پیوی، منو) خودکار لینک کانال رو می‌دن.
export const BACKUP_CHECK_EVERY = 6 * 3600;
function backupChat(env) {
  const v = String(env.BACKUP_CHANNEL || "").trim();
  if (!v) return "";
  return /^\d+$/.test(v) ? `-100${v}` : v; // آیدی بدون -100 هم قبوله
}
const GONE_RE = /message to copy not found|message to forward not found|message not found|MESSAGE_ID_INVALID/i;

// کپشن کپی بکاپ: برچسب /tag (پست اصلی گروه معمولاً کپشن نداره و برچسب توی پیام جدای /tag بوده)
export function backupCaption(label) {
  const l = String(label || "").trim();
  return l ? `📚 ${l}`.slice(0, 1000) : undefined;
}

export async function ensureBackup(env, fileId, chatId, messageId, label = "") {
  const bc = backupChat(env);
  if (!bc || !fileId) return false;
  const caption = backupCaption(label);
  const has = await env.DB.prepare("SELECT backup_chat, backup_msg_id FROM group_file_backup WHERE file_id = ?").bind(fileId).first();
  if (has) {
    // /tag دوباره با برچسب تازه: کپشن بکاپ هم به‌روز می‌شه (خطاش مهم نیست)
    if (caption && has.backup_msg_id > 0) {
      try { await tg(env, "editMessageCaption", { chat_id: has.backup_chat, message_id: has.backup_msg_id, caption }); } catch {}
    }
    return true;
  }
  const res = await tg(env, "copyMessage", { chat_id: bc, from_chat_id: String(chatId), message_id: messageId, disable_notification: true, ...(caption ? { caption } : {}) });
  if (!res || !res.message_id) return false;
  await env.DB.prepare(
    "INSERT OR IGNORE INTO group_file_backup (file_id, orig_chat, orig_msg_id, backup_chat, backup_msg_id, checked_utc) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(fileId, String(chatId), messageId, bc, res.message_id, nowS()).run();
  return true;
}

async function dropBackup(env, fileId) {
  const b = await env.DB.prepare("SELECT backup_chat, backup_msg_id FROM group_file_backup WHERE file_id = ?").bind(fileId).first();
  if (!b) return;
  try { await tg(env, "deleteMessage", { chat_id: b.backup_chat, message_id: b.backup_msg_id }); } catch {}
  await env.DB.prepare("DELETE FROM group_file_backup WHERE file_id = ?").bind(fileId).run();
}

// ---- چک ساعتی و دسته‌ای (سقف Worker رایگان: ۵۰ درخواست در هر اجرا) ----
// copyMessages/deleteMessages تا ۱۰۰ پیام رو با یه درخواست می‌برن. پیام پیدا‌نشده رو تلگرام رد می‌کنه و کپی کمتری برمی‌گردونه.
// تعداد برابر = همه سالمن (۴ درخواست برای ۱۰۰ فایل). کمتر = یکی پاک شده و فقط چندتا از همون دسته تکی چک می‌شن.
export const BACKUP_BATCH = 90; // زیر ۱۰۰ پارامتر D1 (UPDATE … IN)
export const BACKUP_SINGLE_MAX = 2; // چک تکی در هر اجرا (بقیه ساعت بعد)
export const BACKUP_SPLIT_BUDGET = 14; // درخواست‌های نصف‌کردن دسته در هر اجرا
export const BACKUP_FILL_MAX = 5; // تگ‌خورده‌ی بی‌بکاپ در هر اجرا، تکی و با کپشن (copyMessages کپشن نمی‌گیره)
export const BACKUP_RUN_MINUTE = 17; // دقیقه‌ی ۱۷ هر ساعت، داخل همون کران دقیقه‌ای (کران جدید نمی‌خواد)

async function copyBatch(env, toChat, fromChat, ids) {
  try {
    const res = await tg(env, "copyMessages", { chat_id: toChat, from_chat_id: String(fromChat), message_ids: ids, disable_notification: true });
    return Array.isArray(res) ? res.map((x) => x.message_id) : [];
  } catch (e) {
    console.error("backup_batch_error", String(e && e.message || e).slice(0, 200));
    return null; // نامعلوم: این دور کاری نمی‌کنیم
  }
}
async function deleteBatch(env, chat, ids) {
  if (!ids.length) return;
  try { await tg(env, "deleteMessages", { chat_id: chat, message_ids: ids }); } catch {}
}

// یه فایل: هنوز توی گروهه؟ نه → از بکاپ به کانال عمومی
async function probeOne(env, b, now) {
  let gone = false;
  try {
    const probe = await tg(env, "copyMessage", { chat_id: b.backup_chat, from_chat_id: b.orig_chat, message_id: b.orig_msg_id, disable_notification: true });
    if (probe && probe.message_id) { try { await tg(env, "deleteMessage", { chat_id: b.backup_chat, message_id: probe.message_id }); } catch {} }
  } catch (e) {
    gone = Boolean(e && e.refused && GONE_RE.test(String(e.message || "")));
    if (!gone) console.error("backup_probe_error", b.file_id, String(e && e.message || e).slice(0, 200));
  }
  if (gone) {
    const f = await env.DB.prepare("SELECT caption, course FROM group_files WHERE id = ?").bind(b.file_id).first();
    const label = String((f && (f.course || f.caption)) || "").slice(0, 900);
    const moved = await tg(env, "copyMessage", { chat_id: String(env.JOZVE_CHANNEL), from_chat_id: b.backup_chat, message_id: b.backup_msg_id, caption: label ? `📚 ${label}` : undefined });
    if (moved && moved.message_id) {
      await env.DB.batch([
        env.DB.prepare("UPDATE group_files SET source = 'channel', chat_id = ?, message_id = ? WHERE id = ?").bind(String(env.JOZVE_CHANNEL), moved.message_id, b.file_id),
        env.DB.prepare("UPDATE group_file_backup SET moved_msg_id = ?, checked_utc = ? WHERE file_id = ?").bind(moved.message_id, now, b.file_id),
      ]);
      return "moved";
    }
  }
  await env.DB.prepare("UPDATE group_file_backup SET checked_utc = ? WHERE file_id = ?").bind(now, b.file_id).run();
  return "ok";
}

export async function checkTaggedBackups(env, now = nowS(), force = false) {
  const bc = backupChat(env);
  if (!bc) return { skipped: true };
  if (!force && new Date(now * 1000).getUTCMinutes() !== BACKUP_RUN_MINUTE) return { skipped: true };
  const out = { backed: 0, checked: 0, moved: 0, single: 0 };
  let singles = BACKUP_SINGLE_MAX;

  // ۱) تگ‌خورده‌های بی‌بکاپ (قبل از این قابلیت، یا /tag که کپیش خطا داد): تکی با کپشن برچسب، حداکثر BACKUP_FILL_MAX
  const { results: miss } = await env.DB.prepare(
    "SELECT id, chat_id, message_id, course FROM group_files WHERE course > '' AND source = 'group' AND id NOT IN (SELECT file_id FROM group_file_backup) LIMIT ?"
  ).bind(BACKUP_FILL_MAX).all();
  for (const m of miss) {
    out.single++;
    try { if (await ensureBackup(env, m.id, m.chat_id, m.message_id, m.course)) out.backed++; }
    catch (e) {
      // پست قبل از بکاپ پاک شده یا کپی ممنوعه: یه بار علامت می‌خوره (-1) و دیگه تکرار نمی‌شه
      if (e && e.refused) await env.DB.prepare(
        "INSERT OR IGNORE INTO group_file_backup (file_id, orig_chat, orig_msg_id, backup_chat, backup_msg_id, checked_utc, moved_msg_id) VALUES (?, ?, ?, ?, 0, ?, -1)"
      ).bind(m.id, String(m.chat_id), m.message_id, bc, now).run();
    }
  }

  // ۲) چک ۶ ساعته‌ی پست‌های گروه: دسته‌ای
  const { results: due } = await env.DB.prepare(
    "SELECT file_id, orig_chat, orig_msg_id, backup_chat, backup_msg_id FROM group_file_backup WHERE moved_msg_id = 0 AND checked_utc < ? ORDER BY checked_utc LIMIT ?"
  ).bind(now - BACKUP_CHECK_EVERY, BACKUP_BATCH).all();
  if (!due.length) return out;
  const chat = due[0].orig_chat;
  const rows = due.filter((b) => b.orig_chat === chat && b.backup_chat === bc).sort((a, b) => a.orig_msg_id - b.orig_msg_id);
  const copies = await copyBatch(env, bc, chat, rows.map((b) => b.orig_msg_id));
  if (!copies) return out;
  await deleteBatch(env, bc, copies);
  if (copies.length === rows.length) {
    const ids = rows.map((b) => b.file_id);
    await env.DB.prepare(`UPDATE group_file_backup SET checked_utc = ? WHERE file_id IN (${ids.map(() => "?").join(",")})`).bind(now, ...ids).run();
    out.checked += rows.length;
    return out;
  }
  // یکی یا چندتا پاک شدن: دسته نصف می‌شه تا همون‌ها پیدا بشن (هر نصف ۲ درخواست؛ سقف بودجه، بقیه ساعت بعد)
  // فقط نصف اول کپی می‌شه؛ کمبود نصف دوم از کمبود کل معلومه (هر سطح ۲ درخواست، ۹۰ فایل ≈ ۷ سطح)
  let budget = BACKUP_SPLIT_BUDGET;
  const alive = [];
  const gone = [];
  const stack = [{ part: rows, missing: rows.length - copies.length }];
  while (stack.length) {
    const { part, missing } = stack.pop();
    if (!missing) { alive.push(...part); continue; }
    if (missing === part.length) { gone.push(...part); continue; }
    if (budget < 2) continue; // بقیه ساعت بعد (checked_utc عوض نمی‌شه)
    budget -= 2;
    const left = part.slice(0, Math.ceil(part.length / 2));
    const right = part.slice(left.length);
    const c = await copyBatch(env, bc, chat, left.map((b) => b.orig_msg_id));
    if (!c) break;
    await deleteBatch(env, bc, c);
    const ml = left.length - c.length;
    stack.push({ part: left, missing: ml }, { part: right, missing: missing - ml });
  }
  if (alive.length) {
    const ids = alive.map((b) => b.file_id);
    await env.DB.prepare(`UPDATE group_file_backup SET checked_utc = ? WHERE file_id IN (${ids.map(() => "?").join(",")})`).bind(now, ...ids).run();
    out.checked += alive.length;
  }
  // پاک‌شده‌ها (تکی تأیید و انتقال؛ سقف BACKUP_SINGLE_MAX)
  for (const b of gone.slice(0, singles)) {
    out.single++; out.checked++;
    if ((await probeOne(env, b, now)) === "moved") out.moved++;
  }
  return out;
}

// ---- خلاصه‌ی هفتگی برای مالک: فایل‌های تازه‌ی گروه که اسم درس ندارن (فقط پیوی مالک، گروه چیزی نمی‌بینه) ----
// جمعه ۱۲:۰۰ تهران = ۰۸:۳۰ UTC، داخل همون کران دقیقه‌ای. نشانگر: آخرین id دیده‌شده (settings)
export const DIGEST_UTC = { day: 5, hour: 8, minute: 30 };
export const DIGEST_MAX_LINES = 30;
export const DIGEST_MISS_TOP = 10;
const DIGEST_SCAN = 300;
export async function sendUntaggedDigest(env, now = nowS(), force = false) {
  const d = new Date(now * 1000);
  if (!force && (d.getUTCDay() !== DIGEST_UTC.day || d.getUTCHours() !== DIGEST_UTC.hour || d.getUTCMinutes() !== DIGEST_UTC.minute)) return { skipped: true };
  if (!env.OWNER_ID) return { skipped: true };
  const get = async (k) => { const r = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(k).first(); return r ? r.value : null; };
  const set = (k, v) => env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(k, String(v)).run();
  if (!force && Number(await get("untagged_digest_at")) > now - 6 * 86400) return { skipped: true };
  let cursor = await get("untagged_digest_last_id");
  const first = cursor === null;
  if (first) { const m = await env.DB.prepare("SELECT MAX(id) AS mx FROM group_files").first(); cursor = Math.max(0, Number(m && m.mx) - DIGEST_SCAN); }
  const { results: rows } = await env.DB.prepare(
    "SELECT id, chat_id, message_id, file_name, caption, course, professor, date_utc FROM group_files WHERE id > ? ORDER BY id LIMIT ?"
  ).bind(Number(cursor), DIGEST_SCAN).all();
  let lastId = Number(cursor);
  for (const r of rows) lastId = Math.max(lastId, r.id);
  // اولین بار فقط ۷ روز اخیر (فایل‌های قدیمی بی‌برچسب قبلاً جدا لیست شدن)
  const cand = rows.filter((r) => r.chat_id && String(r.chat_id).startsWith("-100") && !r.course
    && (!first || Number(r.date_utc) >= now - 7 * 86400)
    && !labelHasCourse(`${String(r.file_name || "").replace(/\.[a-z0-9]{1,5}$/i, "")} ${captionHead(r.caption)}`));
  // کلمه‌ی درس از راه دیگه (آلبوم، جواب درخواست، پیام بعدی فرستنده) هم حساب می‌شه
  let missing = cand;
  if (cand.length) {
    const v = courseWords(), has = new Set();
    for (let i = 0; i < cand.length; i += 90) { // زیر ۱۰۰ پارامتر D1
      const part = cand.slice(i, i + 90);
      const { results: toks } = await env.DB.prepare(
        `SELECT file_id, token FROM group_file_tokens WHERE file_id IN (${part.map(() => "?").join(",")})`
      ).bind(...part.map((r) => r.id)).all();
      for (const t of toks) if (v.has(t.token)) has.add(t.file_id);
    }
    missing = cand.filter((r) => !has.has(r.id));
  }
  const { results: miss } = await env.DB.prepare("SELECT course_key, n FROM group_miss ORDER BY n DESC LIMIT ?").bind(DIGEST_MISS_TOP).all();
  if (missing.length || miss.length) {
    const lines = missing.slice(0, DIGEST_MAX_LINES).map((r, i) => {
      const name = String(r.file_name || "").trim() || captionHead(r.caption).slice(0, 60) || "🖼 عکس";
      return `${i + 1}. ${name}\nhttps://t.me/c/${String(r.chat_id).slice(4)}/${r.message_id}`;
    });
    const more = missing.length > DIGEST_MAX_LINES ? `\n… و ${missing.length - DIGEST_MAX_LINES} تای دیگه` : "";
    const parts = [];
    if (missing.length) parts.push(`🏷 فایل‌های تازه‌ی گروه که اسم درس ندارن (${missing.length}):\n\n${lines.join("\n\n")}${more}\n\nبرای ثبت: روی لینک بزن، توی گروه روی فایل ریپلای کن و بنویس:\n/tag جزوه ریاضی ۱ استاد فلانی`);
    if (miss.length) parts.push(`🔎 این هفته خواسته شد ولی فایلی پیدا نشد:\n${miss.map((m) => `• ${m.course_key} — ${m.n} بار`).join("\n")}`);
    const text = parts.join("\n\n———\n\n");
    await tg(env, "sendMessage", { chat_id: env.OWNER_ID, text: text.slice(0, 4000), disable_web_page_preview: true });
  }
  await env.DB.prepare("DELETE FROM group_miss").run();
  await set("untagged_digest_last_id", lastId);
  await set("untagged_digest_at", now);
  return { sent: missing.length, misses: miss.length };
}
