import {
useEffect,
useMemo,
useRef,
useState,
type KeyboardEvent,
type TouchEvent
} from 'react';
import {
CalendarDays,
ChevronLeft,
ChevronRight,
NotebookPen,
Sparkles,
X
} from 'lucide-react';

// Full Jalali (Shamsi) calendar for the home tab: month navigation, direct
// month/year jump, today shortcut, day selection, Friday/official-holiday
// marking, the Gregorian day under each Jalali day, the Gregorian month(s)
// under the Jalali month title, and one «مناسبت روز» row under the grid.
//
// Date conversion uses the platform Persian calendar (Intl), so month
// lengths and leap years (Esfand 29/30) are exact. Occasions combine the
// fixed Jalali list, lunar (Hijri) occasions, and Gregorian occasions from
// the Iranian official-calendar occasion lists. Lunar dates use the
// islamic-umalqura calendar, with month-start overrides for Jalali 1405 so
// its official holidays land on the published 1405 dates.

const MONTH_NAMES_FA = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند'
];
const MONTH_NAMES_EN = [
  'Farvardin',
  'Ordibehesht',
  'Khordad',
  'Tir',
  'Mordad',
  'Shahrivar',
  'Mehr',
  'Aban',
  'Azar',
  'Dey',
  'Bahman',
  'Esfand'
];
// Saturday-first week, as in the Iranian calendar.
const WEEKDAYS_FA = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const WEEKDAYS_SHORT_FA = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
const WEEKDAYS_EN = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const WEEKDAYS_FULL_EN = [
  'Saturday',
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday'
];
// Gregorian month names, shown under the Jalali month title.
const GREGORIAN_MONTHS_FA = [
  'ژانویه',
  'فوریه',
  'مارس',
  'آوریل',
  'مه',
  'ژوئن',
  'ژوئیه',
  'اوت',
  'سپتامبر',
  'اکتبر',
  'نوامبر',
  'دسامبر'
];
const GREGORIAN_MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];
// The Gregorian month label and the small Gregorian day number under each
// day share one font, size, and weight so they read as a matched pair.
const GREGORIAN_TEXT_CLASS = 'text-[11px] font-bold leading-none tabular-nums';
const GREGORIAN_TEXT_STYLE = {
  fontFamily: "'Vazirmatn', system-ui, sans-serif"
} as const;

type DateParts = { year: number; month: number; day: number };
type OccasionInfo = { names: string[]; holiday: boolean };

// Fixed Jalali occasions, keyed month -> day -> names.
const SOLAR_OCCASIONS: Record<number, Record<number, string[]>> = {
  1: {
    1: ['آغاز نوروز'],
    2: ['ایام نوروز', 'هجوم مأموران پهلوی به مدرسه فیضیه قم', 'آغاز عملیات فتح‌المبین'],
    3: ['ایام نوروز'],
    4: ['ایام نوروز'],
    6: ['زادروز زرتشت'],
    7: ['روز هنرهای نمایشی'],
    12: ['روز جمهوری اسلامی ایران'],
    13: ['روز طبیعت'],
    15: ['روز ذخایر ژنتیکی و زیستی'],
    18: ['روز سلامتی'],
    19: ['شهادت آیت‌الله سیدمحمدباقر صدر و خواهر ایشان بنت‌الهدی'],
    20: ['روز ملی فناوری هسته‌ای', 'روز هنر انقلاب اسلامی'],
    21: ['شهادت امیر سپهبد علی صیاد شیرازی', 'تأسیس بنیاد مسکن انقلاب اسلامی'],
    25: ['روز بزرگداشت عطار نیشابوری'],
    29: ['روز ارتش جمهوری اسلامی و نیروی زمینی'],
    30: ['روز آزمایشگاهیان'],
    31: ['روز گندم و نان']
  },
  2: {
    1: ['روز بزرگداشت سعدی', 'روز نثر فارسی', 'روز شهدای ورزشکار'],
    2: ['تأسیس سپاه پاسداران انقلاب اسلامی', 'سالروز اعلام انقلاب فرهنگی', 'روز زمین پاک'],
    3: ['روز بزرگداشت شیخ بهایی', 'روز معماری', 'شهادت امیر سپهبد قرنی'],
    5: ['شکست حمله نظامی آمریکا به ایران در طبس'],
    7: ['روز ایمنی حمل‌ونقل'],
    9: ['روز شوراها', 'روز روان‌شناس و مشاور'],
    10: ['روز ملی خلیج فارس', 'آغاز عملیات بیت‌المقدس'],
    12: ['شهادت استاد مرتضی مطهری و روز معلم'],
    15: ['روز بزرگداشت شیخ صدوق', 'روز صنعت بتن آماده', 'روز صنعت تهویه مطبوع'],
    18: ['روز بیماری‌های خاص و صعب‌العلاج'],
    19: ['روز بزرگداشت شیخ کلینی', 'روز اسناد ملی و میراث مکتوب'],
    20: ['روز گل محمدی و گلاب'],
    22: ['روز مشاغل خانگی و تولید خانواده‌محور'],
    24: ['لغو امتیاز تنباکو'],
    25: ['روز پاسداشت زبان فارسی و بزرگداشت حکیم ابوالقاسم فردوسی'],
    27: ['روز ارتباطات و روابط عمومی'],
    28: ['روز بزرگداشت حکیم عمر خیام'],
    30: ['روز ملی جمعیت'],
    31: ['روز اهدای عضو، اهدای زندگی', 'روز بوم‌گردی']
  },
  3: {
    1: ['روز بهره‌وری و بهینه‌سازی مصرف', 'روز بزرگداشت ملاصدرا'],
    3: ['فتح خرمشهر در عملیات بیت‌المقدس و روز مقاومت، ایثار و پیروزی'],
    4: ['روز دزفول', 'روز مقاومت و پایداری'],
    5: ['روز نسیم مهر (روز حمایت از خانواده زندانیان)'],
    7: ['افتتاح اولین دوره مجلس شورای اسلامی', 'روز نقشه‌برداری'],
    8: ['روز مشاور املاک'],
    14: ['رحلت امام خمینی', 'انتخاب آیت‌الله خامنه‌ای به رهبری'],
    15: ['قیام ۱۵ خرداد', 'زندانی شدن امام خمینی'],
    20: ['روز جهانی صنایع دستی و روز ملی فرش'],
    26: ['شهادت بخارایی، امانی، صفار هرندی و نیک‌نژاد'],
    27: ['روز جهاد کشاورزی'],
    29: ['درگذشت دکتر علی شریعتی'],
    30: ['شهادت زائران حرم رضوی', 'روز صنعت موتورسیکلت'],
    31: ['شهادت دکتر مصطفی چمران', 'روز بسیج استادان']
  },
  4: {
    1: ['روز تبلیغ و اطلاع‌رسانی دینی', 'روز اصناف'],
    5: ['روز صنعت ابزارآلات'],
    6: ['روز عینک‌سازی و بینایی‌سنجی'],
    7: ['شهادت آیت‌الله دکتر بهشتی و یاران امام', 'روز قوه قضاییه', 'سالروز بمباران شیمیایی سردشت'],
    8: ['روز مبارزه با سلاح‌های شیمیایی و میکروبی'],
    10: [
      'روز صنعت و معدن',
      'روز دیپلماسی فرهنگی و تعامل با جهان',
      'یادروز ورود امام رضا به نیشابور',
      'روز آزادسازی شهر مهران',
      'روز بزرگداشت صائب تبریزی'
    ],
    11: ['شهادت آیت‌الله صدوقی'],
    12: [
      'حمله به هواپیمای مسافربری جمهوری اسلامی ایران',
      'روز افشای حقوق بشر آمریکایی',
      'روز بزرگداشت علامه امینی',
      'روز حمایت از تولید ملی و مبارزه با قاچاق کالا',
      'روز خیاط، صنعت نساجی و پوشاک'
    ],
    14: ['روز قلم', 'روز شهرداری و دهیاری'],
    16: ['روز مالیات'],
    18: ['روز ادبیات کودکان و نوجوانان', 'کشف کودتای نقاب'],
    21: ['روز عفاف و حجاب', 'حمله به مسجد گوهرشاد'],
    22: ['روز بزرگداشت خوارزمی و روز فناوری اطلاعات'],
    23: ['گشایش نخستین مجلس خبرگان رهبری', 'سالروز برجام'],
    25: ['روز بهزیستی و تأمین اجتماعی'],
    26: ['سالروز تأسیس شورای نگهبان'],
    27: ['اعلام پذیرش قطعنامه ۵۹۸ شورای امنیت'],
    30: ['روز بزرگداشت آیت‌الله سید ابوالقاسم کاشانی', 'روز خلبان']
  },
  5: {
    4: ['روز بزرگداشت شیخ صفی‌الدین اردبیلی'],
    5: ['سالروز عملیات مرصاد', 'اقامه اولین نماز جمعه'],
    6: ['روز کارآفرینی و آموزش‌های فنی‌وحرفه‌ای'],
    8: ['روز بزرگداشت شیخ شهاب‌الدین سهروردی', 'روز زنجان'],
    9: ['روز اهدای خون'],
    11: ['شهادت آیت‌الله شیخ فضل‌الله نوری'],
    14: ['صدور فرمان مشروطیت', 'روز حقوق بشر اسلامی و کرامت انسانی'],
    15: ['شهادت امیر سرلشکر خلبان عباس بابایی', 'انفجار بمب‌های اتمی در هیروشیما و ناگازاکی'],
    16: ['تشکیل جهاد دانشگاهی'],
    17: ['شهادت محمود صارمی و روز خبرنگار'],
    18: ['روز بزرگداشت شهدای مدافع حرم'],
    21: ['روز حمایت از صنایع کوچک'],
    22: ['روز تشکل‌ها و مشارکت‌های اجتماعی'],
    23: ['روز مقاومت اسلامی'],
    26: ['آغاز بازگشت آزادگان به میهن'],
    28: ['کودتای ۲۸ مرداد', 'گشایش مجلس خبرگان برای بررسی قانون اساسی'],
    30: ['روز بزرگداشت علامه مجلسی'],
    31: ['روز صنعت دفاعی', 'روز عسل']
  },
  6: {
    1: ['روز بزرگداشت ابوعلی سینا', 'روز پزشک', 'روز همدان'],
    2: ['آغاز هفته دولت', 'شهادت سیدعلی اندرزگو'],
    3: ['اشغال ایران توسط متفقین و فرار رضاخان'],
    4: ['روز کارمند'],
    5: ['روز بزرگداشت محمدبن زکریای رازی', 'روز داروسازی', 'روز کشتی'],
    8: ['روز مبارزه با تروریسم و شهادت شهیدان رجایی و باهنر'],
    10: ['روز بانکداری اسلامی'],
    11: ['روز صنعت چاپ'],
    12: ['روز مبارزه با استعمار انگلیس و شهادت رئیسعلی دلواری'],
    13: [
      'روز تعاون',
      'روز بزرگداشت ابوریحان بیرونی',
      'روز علوم پایه',
      'روز مردم‌شناسی',
      'روز حرکت‌های جهادی و امداد مردمی'
    ],
    14: ['شهادت آیت‌الله قدوسی و سرتیپ وحید دستجردی'],
    17: ['قیام ۱۷ شهریور'],
    19: ['وفات آیت‌الله سیدمحمود طالقانی'],
    20: ['شهادت آیت‌الله مدنی'],
    21: ['روز سینما'],
    25: ['روز کفاش، صنعت چرم و کفش', 'روز خرما'],
    26: ['روز فوریت‌های پزشکی (اورژانس)'],
    27: ['روز شعر و ادب فارسی', 'روز بزرگداشت استاد سیدمحمدحسین شهریار'],
    31: ['آغاز جنگ تحمیلی', 'آغاز هفته دفاع مقدس']
  },
  7: {
    1: ['روز پرچم', 'آغاز سال تحصیلی'],
    2: ['روز بزرگداشت شهدای منا'],
    4: ['روز سرباز'],
    5: ['شکست حصر آبادان در عملیات ثامن‌الائمه'],
    7: [
      'روز بزرگداشت فرماندهان شهید دفاع مقدس',
      'شهادت سرداران اسلام: فلاحی، فکوری، نامجو، کلاهدوز و جهان‌آرا',
      'روز آتش‌نشانی و ایمنی',
      'روز بزرگداشت شمس'
    ],
    8: ['روز بزرگداشت مولوی'],
    10: ['جشن مهرگان', 'روز نخبگان'],
    13: ['هجرت امام خمینی از عراق به پاریس', 'روز نیروی انتظامی'],
    14: ['روز دامپزشکی'],
    15: ['روز روستا و عشایر'],
    16: ['روز ملی کودک'],
    20: ['روز بزرگداشت حافظ'],
    23: ['شهادت آیت‌الله اشرفی اصفهانی'],
    24: [
      'روز ملی پارالمپیک',
      'روز پیوند اولیا و مربیان',
      'واقعه به‌آتش‌کشیدن مسجد جامع کرمان',
      'روز صنعت آسانسور و پله برقی'
    ],
    25: ['روز نسل‌کشی کودکان و زنان فلسطینی'],
    26: ['روز تربیت‌بدنی و ورزش'],
    29: ['روز صادرات']
  },
  8: {
    1: [
      'روز بزرگداشت ابوالفضل بیهقی',
      'شهادت آیت‌الله سید مصطفی خمینی',
      'روز آمار و برنامه‌ریزی',
      'روز صنعت ساختمان'
    ],
    4: ['اعتراض و افشاگری امام خمینی علیه کاپیتولاسیون'],
    5: ['روز زعفران'],
    7: ['روز انار'],
    8: [
      'شهادت محمدحسین فهمیده',
      'روز نوجوان و بسیج دانش‌آموزی',
      'روز پدافند غیرعامل',
      'روز محیط‌بان'
    ],
    10: ['شهادت آیت‌الله قاضی طباطبایی'],
    13: [
      'تسخیر لانه جاسوسی آمریکا',
      'روز ملی مبارزه با استکبار جهانی',
      'روز دانش‌آموز',
      'تبعید امام خمینی به ترکیه'
    ],
    14: ['روز فرهنگ عمومی', 'روز مازندران'],
    18: ['روز کیفیت'],
    21: ['روز هوافضا'],
    24: ['روز کتاب، کتاب‌خوانی و کتابدار', 'روز بزرگداشت علامه سیدمحمدحسین طباطبایی'],
    25: ['روز اصفهان', 'روز صنعت نوشت‌افزار'],
    26: ['سالروز آزادسازی سوسنگرد'],
    30: ['روز قهرمان ملی', 'روز بزرگداشت ابونصر فارابی و روز حکمت و فلسفه']
  },
  9: {
    1: ['روز صنعت سرب و روی'],
    4: ['روز زیتون'],
    5: ['روز بسیج مستضعفان', 'سالروز قیام مردم گرگان'],
    7: ['روز نیروی دریایی', 'روز نوآوری و فناوری ایران‌ساخت'],
    9: ['روز بزرگداشت شیخ مفید', 'روز جزایر سه‌گانه خلیج فارس'],
    10: ['شهادت آیت‌الله سیدحسن مدرس و روز مجلس'],
    11: ['شهادت میرزا کوچک‌خان جنگلی'],
    12: ['روز قانون اساسی جمهوری اسلامی ایران'],
    13: ['روز بیمه'],
    15: ['روز حسابدار'],
    16: ['روز دانشجو'],
    18: [
      'معرفی عراق به‌عنوان مسئول و آغازگر جنگ از سوی سازمان ملل',
      'روز سد و نیروگاه برق‌آبی'
    ],
    19: ['تشکیل شورای عالی انقلاب فرهنگی'],
    20: ['شهادت آیت‌الله دستغیب'],
    22: ['روز صنعت مس'],
    25: ['روز پژوهش'],
    26: ['روز حمل‌ونقل و رانندگان'],
    27: [
      'شهادت آیت‌الله دکتر محمد مفتح',
      'روز وحدت حوزه و دانشگاه',
      'روز جهان عاری از خشونت و افراطی‌گری'
    ],
    29: ['روز تجلیل از شهید تندگویان'],
    30: ['شب یلدا']
  },
  10: {
    1: ['روز آرایشگر'],
    3: ['روز ثبت احوال'],
    4: ['روز بزرگداشت رودکی'],
    5: ['روز ایمنی در برابر زلزله و کاهش اثرات بلایای طبیعی'],
    6: ['روز دفاتر اسناد رسمی'],
    7: ['سالروز تشکیل نهضت سوادآموزی', 'شهادت آیت‌الله حسین غفاری'],
    8: ['روز صنعت پتروشیمی', 'روز صنعت سیمان'],
    9: ['روز بصیرت و میثاق امت با ولایت'],
    12: ['روز بزرگداشت علامه مصباح یزدی', 'روز علوم انسانی اسلامی'],
    13: ['روز جهانی مقاومت و شهادت سردار قاسم سلیمانی', 'ابلاغ پیام امام خمینی به گورباچف'],
    16: ['روز شهدای دانشجو'],
    17: ['اجرای طرح حذف حجاب', 'روز بزرگداشت خواجوی کرمانی', 'روز کرمان'],
    19: ['قیام خونین مردم قم'],
    20: ['شهادت میرزا تقی‌خان امیرکبیر', 'روز قناد، صنعت شیرینی و شکلات'],
    22: ['تشکیل شورای انقلاب'],
    25: ['روز تاریخ‌نگاری انقلاب اسلامی'],
    26: ['فرار شاه'],
    27: ['شهادت شهیدان نواب صفوی، طهماسبی، برادران واحدی و ذوالقدر'],
    29: ['روز معاینه فنی خودرو']
  },
  11: {
    1: ['روز بزرگداشت خاقانی شروانی'],
    6: ['سالروز حماسه مردم آمل', 'روز آواها و نواهای ایرانی و بزرگداشت صفی‌الدین ارموی'],
    11: ['روز ویراستار'],
    12: ['سالروز بازگشت امام خمینی به ایران', 'آغاز دهه فجر'],
    14: ['روز فناوری فضایی'],
    19: ['روز نیروی هوایی'],
    20: ['روز چهارمحال و بختیاری'],
    21: ['شکسته‌شدن حکومت نظامی به فرمان امام خمینی'],
    22: ['پیروزی انقلاب اسلامی ایران'],
    25: ['صدور حکم ارتداد سلمان رشدی'],
    29: ['قیام مردم تبریز', 'روز اقتصاد مقاومتی و کارآفرینی']
  },
  12: {
    3: ['کودتای رضاخان'],
    5: ['روز بزرگداشت خواجه نصیرالدین طوسی', 'روز مهندسی', 'سپندارمذگان (اسفندگان)'],
    8: [
      'روز حمایت از بیماران نادر',
      'روز امور تربیتی و تربیت اسلامی',
      'روز بزرگداشت حکیم حاج ملاهادی سبزواری'
    ],
    9: ['روز حمایت از حقوق مصرف‌کنندگان'],
    10: ['روز بازاریاب و مدیر فروش'],
    14: ['روز احسان و نیکوکاری', 'روز ترویج فرهنگ قرض‌الحسنه'],
    15: ['روز درختکاری', 'روز آموزش همگانی حفظ محیط زیست'],
    16: ['روز کارشناس و متخصص تغذیه'],
    18: [
      'روز بزرگداشت سیدجمال‌الدین اسدآبادی',
      'سالروز تأسیس کانون‌های فرهنگی‌و‌هنری مساجد',
      'روز بوشهر'
    ],
    20: ['روز راهیان نور'],
    21: ['روز بزرگداشت نظامی گنجوی'],
    22: ['روز بزرگداشت شهدا'],
    23: ['روز صنعت طلا، جواهر، نقره و گوهرسنگ‌ها'],
    25: ['روز بزرگداشت پروین اعتصامی', 'بمباران شیمیایی حلبچه'],
    29: ['روز ملی شدن صنعت نفت ایران'],
    30: ['آخرین روز سال کبیسه']
  }
};

// Recent fixed occasions that only exist from a given Jalali year onward.
const RECENT_SOLAR_OCCASIONS: Record<string, { from: number; names: string[] }> = {
  '1-26': { from: 1403, names: ['سالروز عملیات وعده صادق ۱'] },
  '2-30': { from: 1403, names: ['سالروز شهادت شهیدان خدمت'] },
  '3-23': {
    from: 1404,
    names: ['سالروز آغاز عملیات وعده صادق ۳ و جنگ ۱۲ روزه', 'روز شهدای اقتدار و اتحاد ملی']
  },
  '7-6': { from: 1403, names: ['سالروز شهادت سید حسن نصرالله'] },
  '7-10': { from: 1403, names: ['سالروز عملیات وعده صادق ۲'] },
  '12-9': {
    from: 1404,
    names: ['شهادت آیت‌الله سیدعلی خامنه‌ای و دانش‌آموزان میناب', 'شروع جنگ رمضان']
  }
};

const SOLAR_HOLIDAYS = new Set([
  '1-1',
  '1-2',
  '1-3',
  '1-4',
  '1-12',
  '1-13',
  '3-14',
  '3-15',
  '11-22',
  '12-9',
  '12-29'
]);

// Lunar (Hijri) occasions, keyed month -> day -> names.
const LUNAR_OCCASIONS: Record<number, Record<number, string[]>> = {
  1: {
    1: ['آغاز سال هجری قمری', 'روز شعر و ادبیات آیینی و بزرگداشت محتشم کاشانی'],
    2: ['روز امر به معروف و نهی از منکر'],
    9: ['تاسوعای حسینی'],
    10: ['عاشورای حسینی'],
    11: ['روز تجلیل از اسرا و مفقودان'],
    12: ['شهادت امام زین‌العابدین'],
    25: ['شهادت امام زین‌العابدین (به روایتی)', 'یادروز قیام مردم سیستان']
  },
  2: {
    3: ['ولادت امام محمد باقر (به روایتی)'],
    7: ['شهادت امام حسن مجتبی (به روایتی)', 'روز بزرگداشت سلمان فارسی'],
    20: ['اربعین حسینی'],
    28: ['رحلت پیامبر اکرم', 'شهادت امام حسن مجتبی']
  },
  3: {
    1: ['هجرت پیامبر اکرم از مکه به مدینه'],
    8: ['شهادت امام حسن عسکری', 'آغاز امامت حضرت ولی‌عصر'],
    12: ['ولادت پیامبر اکرم (به روایت اهل سنت)', 'آغاز هفته وحدت'],
    14: ['روز سیستان و بلوچستان'],
    16: ['روز وقف'],
    17: ['ولادت پیامبر اکرم و روز اخلاق و مهرورزی', 'ولادت امام جعفر صادق']
  },
  4: {
    4: ['ولادت حضرت عبدالعظیم حسنی'],
    8: ['ولادت امام حسن عسکری'],
    10: ['وفات حضرت معصومه']
  },
  5: {
    5: ['ولادت حضرت زینب و روز پرستار'],
    13: ['شهادت حضرت فاطمه زهرا (به روایتی)']
  },
  6: {
    3: ['شهادت حضرت فاطمه زهرا'],
    13: ['وفات حضرت ام‌البنین', 'روز تکریم مادران و همسران شهدا'],
    20: ['ولادت حضرت فاطمه زهرا و روز زن', 'تولد امام خمینی', 'روز مادر']
  },
  7: {
    1: ['ولادت امام محمد باقر'],
    3: ['شهادت امام علی نقی (هادی)'],
    10: ['ولادت امام محمد تقی (جوادالائمه) و روز پسران'],
    13: ['ولادت امام علی', 'آغاز ایام البیض (اعتکاف)', 'روز پدر'],
    15: ['ارتحال حضرت زینب کبری', 'تغییر قبله مسلمانان'],
    25: ['شهادت امام موسی کاظم'],
    27: ['مبعث پیامبر اکرم']
  },
  8: {
    3: ['ولادت امام حسین و روز پاسدار'],
    4: ['ولادت حضرت ابوالفضل‌العباس و روز جانباز'],
    5: ['ولادت امام زین‌العابدین'],
    11: ['ولادت حضرت علی‌اکبر و روز جوان'],
    15: ['ولادت حضرت قائم و روز جهانی مستضعفان', 'روز سربازان گمنام امام زمان']
  },
  9: {
    10: ['وفات حضرت خدیجه'],
    15: ['ولادت امام حسن مجتبی'],
    18: ['شب قدر'],
    19: ['ضربت‌خوردن امام علی', 'روز نهج‌البلاغه'],
    20: ['شب قدر'],
    21: ['شهادت امام علی'],
    22: ['شب قدر']
  },
  10: {
    1: ['عید سعید فطر'],
    2: ['تعطیل به مناسبت عید سعید فطر'],
    17: ['روز فرهنگ پهلوانی و ورزش زورخانه‌ای'],
    21: ['فتح اندلس'],
    25: ['شهادت امام جعفر صادق']
  },
  11: {
    1: ['ولادت حضرت معصومه و روز دختران', 'آغاز دهه کرامت'],
    5: ['روز تجلیل از امام‌زادگان و بقاع متبرکه'],
    6: ['روز بزرگداشت حضرت احمد بن موسی شاهچراغ'],
    11: ['ولادت امام رضا']
  },
  12: {
    1: ['ازدواج امام علی و حضرت فاطمه', 'روز ازدواج'],
    6: ['شهادت زائران خانه خدا'],
    7: ['شهادت امام محمد باقر'],
    9: ['روز عرفه'],
    10: ['عید سعید قربان', 'آغاز دهه امامت و ولایت'],
    15: ['ولادت امام علی نقی (هادی)'],
    18: ['عید سعید غدیر خم'],
    20: ['ولادت امام موسی کاظم'],
    24: ['روز مباهله پیامبر اسلام'],
    25: ['روز خانواده و تکریم بازنشستگان']
  }
};

const LUNAR_HOLIDAYS = new Set([
  '1-9',
  '1-10',
  '2-20',
  '2-28',
  '3-8',
  '3-17',
  '6-3',
  '7-13',
  '7-27',
  '8-15',
  '9-21',
  '10-1',
  '10-2',
  '10-25',
  '12-10',
  '12-18'
]);

// Gregorian occasions in the Iranian official calendar, month -> day.
const GREGORIAN_OCCASIONS: Record<number, Record<number, string[]>> = {
  1: { 1: ['آغاز سال میلادی'], 26: ['روز جهانی گمرک'] },
  3: {
    20: ['روز جهانی شادی'],
    22: ['روز جهانی آب'],
    23: ['روز جهانی هواشناسی']
  },
  4: { 5: ['روز جهانی کودک فلسطینی'] },
  5: {
    1: ['روز جهانی کار و کارگر'],
    5: ['روز جهانی ماما'],
    8: ['روز جهانی صلیب سرخ و هلال احمر'],
    18: ['روز جهانی موزه و میراث فرهنگی'],
    31: ['روز جهانی بدون دخانیات']
  },
  6: {
    5: ['روز جهانی محیط زیست'],
    17: ['روز جهانی بیابان‌زدایی'],
    26: ['روز جهانی مبارزه با مواد مخدر']
  },
  8: { 1: ['روز جهانی شیر مادر'], 21: ['روز جهانی مسجد'] },
  9: {
    27: ['روز جهانی جهانگردی'],
    30: ['روز جهانی دریانوردی', 'روز جهانی ناشنوایان']
  },
  10: {
    1: ['روز جهانی سالمندان'],
    8: ['روز جهانی کودک'],
    9: ['روز جهانی پست'],
    14: ['روز جهانی استاندارد'],
    15: ['روز جهانی نابینایان (عصای سفید)'],
    16: ['روز جهانی غذا']
  },
  11: { 10: ['روز جهانی علم در خدمت صلح و توسعه'] },
  12: {
    1: ['روز جهانی مبارزه با ایدز'],
    3: ['روز جهانی معلولان'],
    7: ['روز جهانی هواپیمایی'],
    25: ['ولادت حضرت عیسی مسیح']
  }
};

// Iran's published Hijri month starts inside Jalali 1405, so that year's
// lunar occasions and official holidays sit on their official dates even
// where the computed lunar calendar is a day off.
const HIJRI_1405_MONTH_STARTS: { year: number; month: number; startKey: string }[] = [
  { year: 1447, month: 10, startKey: '2026-03-21' },
  { year: 1447, month: 11, startKey: '2026-04-19' },
  { year: 1447, month: 12, startKey: '2026-05-18' },
  { year: 1448, month: 1, startKey: '2026-06-16' },
  { year: 1448, month: 2, startKey: '2026-07-16' },
  { year: 1448, month: 3, startKey: '2026-08-14' },
  { year: 1448, month: 4, startKey: '2026-09-12' },
  { year: 1448, month: 5, startKey: '2026-10-12' },
  { year: 1448, month: 6, startKey: '2026-11-11' },
  { year: 1448, month: 7, startKey: '2026-12-11' },
  { year: 1448, month: 8, startKey: '2027-01-10' },
  { year: 1448, month: 9, startKey: '2027-02-08' },
  { year: 1448, month: 10, startKey: '2027-03-10' }
];

const persianFormatter = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric'
});
const hijriFormatter = (() => {
  try {
    return new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura-nu-latn', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    });
  } catch {
    return new Intl.DateTimeFormat('en-US-u-ca-islamic-nu-latn', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric'
    });
  }
})();

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseDateKey(key: string): Date {
  const [y = 1970, m = 1, d = 1] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);
}

function diffDays(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86400000);
}

function partsOf(formatter: Intl.DateTimeFormat, date: Date): DateParts {
  const out: DateParts = { year: 0, month: 0, day: 0 };
  for (const part of formatter.formatToParts(date)) {
    if (part.type === 'year') out.year = Number(part.value.replace(/\D/g, ''));
    if (part.type === 'month') out.month = Number(part.value);
    if (part.type === 'day') out.day = Number(part.value);
  }
  return out;
}

function jalaliParts(date: Date): DateParts {
  return partsOf(persianFormatter, date);
}

function hijriParts(date: Date): DateParts {
  const key = dateKey(date);
  if (key >= '2026-03-21' && key <= '2027-03-20') {
    let current = HIJRI_1405_MONTH_STARTS[0];
    for (const entry of HIJRI_1405_MONTH_STARTS) {
      if (entry.startKey <= key) current = entry;
    }
    if (current) {
      return {
        year: current.year,
        month: current.month,
        day: diffDays(parseDateKey(current.startKey), date) + 1
      };
    }
  }
  return partsOf(hijriFormatter, date);
}

const farvardinCache = new Map<number, Date>();

function farvardinFirst(jalaliYear: number): Date {
  const cached = farvardinCache.get(jalaliYear);
  if (cached) return cached;
  let found = new Date(jalaliYear + 621, 2, 21, 12);
  for (let day = 15; day <= 25; day++) {
    const candidate = new Date(jalaliYear + 621, 2, day, 12);
    const parts = jalaliParts(candidate);
    if (parts.year === jalaliYear && parts.month === 1 && parts.day === 1) {
      found = candidate;
      break;
    }
  }
  farvardinCache.set(jalaliYear, found);
  return found;
}

function jalaliMonthLength(year: number, month: number): number {
  if (month <= 6) return 31;
  if (month <= 11) return 30;
  // Esfand: whatever remains of the year after the first eleven months.
  return diffDays(farvardinFirst(year), farvardinFirst(year + 1)) - 336;
}

function jalaliToDate(year: number, month: number, day: number): Date {
  const clampedDay = Math.min(Math.max(day, 1), jalaliMonthLength(year, month));
  const offset =
    month <= 7 ? (month - 1) * 31 : 186 + (month - 7) * 30;
  return addDays(farvardinFirst(year), offset + clampedDay - 1);
}

function occasionsForDate(date: Date, jalali: DateParts): OccasionInfo {
  const names: string[] = [];
  let holiday = false;
  const push = (list?: string[]) => {
    if (list) names.push(...list);
  };

  push(SOLAR_OCCASIONS[jalali.month]?.[jalali.day]);
  const solarKey = `${jalali.month}-${jalali.day}`;
  const recent = RECENT_SOLAR_OCCASIONS[solarKey];
  if (recent && jalali.year >= recent.from) push(recent.names);
  if (SOLAR_HOLIDAYS.has(solarKey) && !(solarKey === '12-9' && jalali.year < 1404)) {
    holiday = true;
  }

  // Variable Jalali occasions.
  if (jalali.month === 7 && date.getDay() === 5 && jalali.day >= 8 && jalali.day <= 14) {
    names.push('آیین قالیشویان مشهد اردهال');
  }
  if (
    jalali.month === 12 &&
    date.getDay() === 2 &&
    jalali.day > jalaliMonthLength(jalali.year, 12) - 7
  ) {
    names.push('روز تکریم همسایگان و شب چهارشنبه‌سوری');
  }

  const hijri = hijriParts(date);
  push(LUNAR_OCCASIONS[hijri.month]?.[hijri.day]);
  if (LUNAR_HOLIDAYS.has(`${hijri.month}-${hijri.day}`)) holiday = true;
  // Last day of Safar / Dhu al-Qa'dah occasions.
  if (hijri.month === 2 || hijri.month === 11) {
    const tomorrow = hijriParts(addDays(date, 1));
    if (tomorrow.month !== hijri.month) {
      if (hijri.month === 2) {
        names.push('شهادت امام رضا');
        holiday = true;
      } else {
        names.push('شهادت امام محمد تقی (جوادالائمه)');
      }
    }
  }
  // Quds Day: last Friday of Ramadan.
  if (hijri.month === 9 && date.getDay() === 5) {
    const nextFriday = hijriParts(addDays(date, 7));
    if (nextFriday.month !== 9) names.push('روز قدس');
  }

  push(GREGORIAN_OCCASIONS[date.getMonth() + 1]?.[date.getDate()]);
  if (date.getMonth() + 1 === 10 && date.getDate() === 7 && date.getFullYear() >= 2023) {
    names.push('روز جهانی حماسه فلسطین (طوفان‌الاقصی)');
  }

  return { names: [...new Set(names)], holiday };
}

export type CalendarNote = { id: string; date: string; title: string };

export default function PersianCalendar({
  isEn = false,
  notes = [],
  onSelectedChange,
  onDeleteNote
}: {
  isEn?: boolean;
  // Notes pinned to days (e.g. added by the AI opened from the calendar):
  // a small amber dot marks the day and the selected day's notes list
  // under «مناسبت روز», each deletable.
  notes?: CalendarNote[];
  onSelectedChange?: (dateKey: string) => void;
  onDeleteNote?: (id: string) => void;
}) {
  const [todayKey, setTodayKey] = useState(() => dateKey(new Date()));
  const [selectedKey, setSelectedKey] = useState(() => dateKey(new Date()));
  const [view, setView] = useState(() => {
    const parts = jalaliParts(new Date());
    return { year: parts.year, month: parts.month };
  });
  const touchRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    onSelectedChange?.(selectedKey);
  }, [selectedKey, onSelectedChange]);

  const noteDates = useMemo(
    () => new Set(notes.map((n) => n.date)),
    [notes]
  );
  const selectedNotes = notes.filter((n) => n.date === selectedKey);

  // Keep "today" fresh across midnight; if the selected day was today,
  // follow it into the new day.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextToday = dateKey(new Date());
      if (nextToday !== todayKey) {
        if (selectedKey === todayKey) {
          const parts = jalaliParts(new Date());
          setSelectedKey(nextToday);
          setView({ year: parts.year, month: parts.month });
        }
        setTodayKey(nextToday);
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [selectedKey, todayKey]);

  const monthNames = isEn ? MONTH_NAMES_EN : MONTH_NAMES_FA;
  const weekdays = isEn ? WEEKDAYS_EN : WEEKDAYS_SHORT_FA;
  const formatNum = (n: number) =>
    isEn ? String(n) : n.toLocaleString('fa-IR', { useGrouping: false });

  const selectedDate = parseDateKey(selectedKey);
  const selectedJalali = jalaliParts(selectedDate);
  const selectedOccasions = occasionsForDate(selectedDate, selectedJalali);
  const selectedIsFriday = selectedDate.getDay() === 5;
  const selectedWeekdayIndex = (selectedDate.getDay() + 1) % 7;

  // Only the viewed month's own days are shown: the cells before the 1st
  // stay blank (to keep the weekday columns aligned) and no faint days
  // from the previous/next month appear — nothing after the month's
  // last day (e.g. after the 30th in Azar).
  const cells = useMemo(() => {
    const first = jalaliToDate(view.year, view.month, 1);
    const offset = (first.getDay() + 1) % 7;
    const monthLength = jalaliMonthLength(view.year, view.month);
    return Array.from({ length: offset + monthLength }, (_, i) => {
      if (i < offset) return null;
      const date = addDays(first, i - offset);
      const jalali = jalaliParts(date);
      return {
        key: dateKey(date),
        date,
        jalali,
        occasions: occasionsForDate(date, jalali),
        isFriday: date.getDay() === 5
      };
    });
  }, [view]);

  const selectDate = (date: Date) => {
    const parts = jalaliParts(date);
    setSelectedKey(dateKey(date));
    setView({ year: parts.year, month: parts.month });
  };

  const jumpTo = (year: number, month: number) => {
    const day = Math.min(selectedJalali.day, jalaliMonthLength(year, month));
    setView({ year, month });
    setSelectedKey(dateKey(jalaliToDate(year, month, day)));
  };

  const moveMonth = (delta: number) => {
    const total = view.year * 12 + (view.month - 1) + delta;
    jumpTo(Math.floor(total / 12), (total % 12) + 1);
  };

  const goToday = () => selectDate(new Date());

  const isTodaySelected = selectedKey === todayKey;
  const PrevIcon = isEn ? ChevronLeft : ChevronRight;
  const NextIcon = isEn ? ChevronRight : ChevronLeft;
  const yearOptions = Array.from({ length: 101 }, (_, i) => 1350 + i);

  // Gregorian month(s) the viewed Jalali month spans, e.g. Azar 1405 runs
  // from late November into December 2026.
  const gregorianMonths = isEn ? GREGORIAN_MONTHS_EN : GREGORIAN_MONTHS_FA;
  const viewFirstDate = jalaliToDate(view.year, view.month, 1);
  const viewLastDate = jalaliToDate(
    view.year,
    view.month,
    jalaliMonthLength(view.year, view.month)
  );
  const gregorianMonthLabel =
    viewFirstDate.getFullYear() === viewLastDate.getFullYear()
      ? viewFirstDate.getMonth() === viewLastDate.getMonth()
        ? `${gregorianMonths[viewFirstDate.getMonth()]} ${formatNum(viewFirstDate.getFullYear())}`
        : `${gregorianMonths[viewFirstDate.getMonth()]} – ${gregorianMonths[viewLastDate.getMonth()]} ${formatNum(viewFirstDate.getFullYear())}`
      : `${gregorianMonths[viewFirstDate.getMonth()]} ${formatNum(viewFirstDate.getFullYear())} – ${gregorianMonths[viewLastDate.getMonth()]} ${formatNum(viewLastDate.getFullYear())}`;

  const handleTouchStart = (e: TouchEvent) => {
    const touch = e.touches[0];
    if (touch) touchRef.current = { x: touch.clientX, y: touch.clientY };
  };
  const handleTouchEnd = (e: TouchEvent) => {
    const start = touchRef.current;
    touchRef.current = null;
    const touch = e.changedTouches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dy) > 40) return;
    const next = isEn ? dx < 0 : dx > 0;
    moveMonth(next ? 1 : -1);
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (['SELECT', 'INPUT', 'TEXTAREA'].includes(target.tagName)) return;
    if (e.key === 'ArrowLeft') selectDate(addDays(selectedDate, isEn ? -1 : 1));
    else if (e.key === 'ArrowRight') selectDate(addDays(selectedDate, isEn ? 1 : -1));
    else if (e.key === 'ArrowUp') selectDate(addDays(selectedDate, -7));
    else if (e.key === 'ArrowDown') selectDate(addDays(selectedDate, 7));
    else return;
    e.preventDefault();
  };

  const navButtonClass =
    'w-10 h-10 rounded-2xl bg-[#161B26] border border-white/[0.12] text-white/80 hover:text-white flex items-center justify-center shrink-0 active:scale-95 transition';
  const selectClass =
    'rounded-2xl px-3 py-2.5 text-sm font-black bg-[#161B26] border border-white/[0.12] text-white outline-none focus:border-[#3B82F6] transition';

  return (
    <div className="space-y-4">
    <section
      aria-label={isEn ? 'Jalali calendar' : 'تقویم شمسی'}
      onKeyDown={handleKeyDown}
      className="rounded-[30px] p-4 sm:p-5 bg-[#0E1118] border border-white/[0.09] shadow-[0_14px_34px_rgba(0,0,0,0.55)]"
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => moveMonth(-1)}
          aria-label={isEn ? 'Previous month' : 'ماه قبل'}
          className={navButtonClass}
        >
          <PrevIcon className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0 text-center">
          <h2 className="flex items-center justify-center gap-2 text-lg font-black text-white leading-tight">
            <CalendarDays className="w-5 h-5 text-[#60A5FA] shrink-0" />
            <span>
              {monthNames[view.month - 1]} {formatNum(view.year)}
            </span>
          </h2>
          <p
            style={GREGORIAN_TEXT_STYLE}
            className={`${GREGORIAN_TEXT_CLASS} text-white/45 mt-1`}
          >
            {gregorianMonthLabel}
          </p>
        </div>
        <button
          type="button"
          onClick={() => moveMonth(1)}
          aria-label={isEn ? 'Next month' : 'ماه بعد'}
          className={navButtonClass}
        >
          <NextIcon className="w-5 h-5" />
        </button>
      </div>

      <div className="flex items-center gap-2 mt-4">
        <select
          value={view.month}
          onChange={(e) => jumpTo(view.year, Number(e.target.value))}
          aria-label={isEn ? 'Month' : 'ماه'}
          className={`${selectClass} flex-1 min-w-0`}
        >
          {monthNames.map((name, i) => (
            <option key={name} value={i + 1}>
              {name}
            </option>
          ))}
        </select>
        <select
          value={view.year}
          onChange={(e) => jumpTo(Number(e.target.value), view.month)}
          aria-label={isEn ? 'Year' : 'سال'}
          className={`${selectClass} w-28 shrink-0`}
        >
          {yearOptions.map((year) => (
            <option key={year} value={year}>
              {formatNum(year)}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={goToday}
          disabled={isTodaySelected}
          aria-label={isEn ? 'Go to today' : 'رفتن به امروز'}
          className="px-4 py-2.5 rounded-2xl text-sm font-black shrink-0 bg-[#1D4ED8] hover:bg-[#2563EB] text-white shadow-lg shadow-[#1D4ED8]/30 transition disabled:opacity-40 disabled:shadow-none"
        >
          {isEn ? 'Today' : 'امروز'}
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1.5 mt-4" aria-hidden="true">
        {weekdays.map((day, i) => (
          <div
            key={day}
            className={`text-center text-[13px] font-black py-1 ${
              i === 6 ? 'text-red-400' : 'text-white/50'
            }`}
          >
            {day}
          </div>
        ))}
      </div>

      <div
        className="grid grid-cols-7 gap-1.5"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {cells.map((cell, index) => {
          if (!cell) {
            return (
              <div
                key={`blank-${index}`}
                aria-hidden="true"
                className="aspect-square min-h-11"
              />
            );
          }
          const isSelected = cell.key === selectedKey;
          const isToday = cell.key === todayKey;
          const isHoliday = cell.occasions.holiday || cell.isFriday;
          const weekdayName = isEn
            ? WEEKDAYS_FULL_EN[(cell.date.getDay() + 1) % 7]
            : WEEKDAYS_FA[(cell.date.getDay() + 1) % 7];
          const labelParts = [
            `${weekdayName} ${formatNum(cell.jalali.day)} ${monthNames[cell.jalali.month - 1]} ${formatNum(cell.jalali.year)}`
          ];
          if (cell.occasions.holiday) {
            labelParts.push(isEn ? 'official holiday' : 'تعطیل رسمی');
          }
          if (cell.occasions.names.length > 0) {
            labelParts.push(cell.occasions.names.join('، '));
          }
          if (noteDates.has(cell.key)) {
            labelParts.push(isEn ? 'has a note' : 'یادداشت دارد');
          }
          return (
            <button
              key={cell.key}
              type="button"
              onClick={() => selectDate(cell.date)}
              aria-label={labelParts.join(' — ')}
              aria-pressed={isSelected}
              aria-current={isToday ? 'date' : undefined}
              className={`relative aspect-square min-h-11 rounded-2xl flex flex-col items-center justify-center gap-1 text-[15px] font-black tabular-nums transition active:scale-95 ${
                isSelected
                  ? 'bg-[#1D4ED8] text-white shadow-lg shadow-[#1D4ED8]/35'
                  : isHoliday
                    ? 'text-red-400 hover:bg-white/[0.06]'
                    : 'text-white hover:bg-white/[0.06]'
              } ${
                isToday && !isSelected
                  ? 'ring-2 ring-inset ring-[#3B82F6] bg-[#1D4ED8]/15'
                  : ''
              }`}
            >
              {noteDates.has(cell.key) && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 start-1.5 w-1.5 h-1.5 rounded-full bg-amber-400"
                />
              )}
              <span className="leading-none">{formatNum(cell.jalali.day)}</span>
              <span
                aria-hidden="true"
                style={GREGORIAN_TEXT_STYLE}
                className={`${GREGORIAN_TEXT_CLASS} ${
                  isSelected ? 'text-white/70' : 'text-white/35'
                }`}
              >
                {isEn ? cell.date.getDate() : formatNum(cell.date.getDate())}
              </span>
            </button>
          );
        })}
      </div>

    </section>

    <section
      aria-label={isEn ? "Day's occasion" : 'مناسبت روز'}
      className="rounded-[30px] p-4 sm:p-5 bg-[#0E1118] border border-white/[0.09] shadow-[0_14px_34px_rgba(0,0,0,0.55)] flex items-start gap-3"
    >
        <span className="w-9 h-9 rounded-xl bg-[#1D4ED8]/20 border border-[#3B82F6]/40 flex items-center justify-center shrink-0">
          <Sparkles className="w-4.5 h-4.5 text-[#60A5FA]" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-black text-white/55">
            <span>
              {isEn ? "Day's occasion" : 'مناسبت روز'} •{' '}
              {isEn
                ? WEEKDAYS_FULL_EN[selectedWeekdayIndex]
                : WEEKDAYS_FA[selectedWeekdayIndex]}{' '}
              {formatNum(selectedJalali.day)} {monthNames[selectedJalali.month - 1]}
            </span>
            {(selectedOccasions.holiday || selectedIsFriday) && (
              <span className="px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-400 text-[10px] font-black">
                {selectedOccasions.holiday
                  ? isEn
                    ? 'Official holiday'
                    : 'تعطیل رسمی'
                  : isEn
                    ? 'Friday'
                    : 'تعطیل هفتگی'}
              </span>
            )}
          </p>
          {selectedOccasions.names.length > 0 ? (
            <ul className="mt-1.5 space-y-1">
              {selectedOccasions.names.map((name) => (
                <li
                  key={name}
                  dir="auto"
                  className="text-sm font-bold text-white leading-relaxed text-start"
                >
                  {name}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-sm font-bold text-white/70 leading-relaxed">
              {selectedIsFriday
                ? isEn
                  ? 'Friday'
                  : 'جمعه'
                : isEn
                  ? 'No occasion recorded for this day.'
                  : 'مناسبتی برای این روز ثبت نشده است.'}
            </p>
          )}
          {selectedNotes.length > 0 && (
            <ul className="mt-3 pt-3 border-t border-white/[0.08] space-y-1.5">
              {selectedNotes.map((note) => (
                <li
                  key={note.id}
                  className="flex items-center gap-2 rounded-2xl bg-amber-400/10 border border-amber-400/25 px-3 py-2"
                >
                  <NotebookPen
                    className="w-4 h-4 text-amber-300 shrink-0"
                    aria-hidden="true"
                  />
                  <span
                    dir="auto"
                    className="flex-1 min-w-0 text-sm font-bold text-white leading-relaxed break-words text-start"
                  >
                    {note.title}
                  </span>
                  {onDeleteNote && (
                    <button
                      type="button"
                      onClick={() => onDeleteNote(note.id)}
                      className="p-1.5 rounded-lg text-white/45 hover:text-red-400 shrink-0"
                      aria-label={
                        isEn
                          ? `Delete note ${note.title}`
                          : `حذف یادداشت ${note.title}`
                      }
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
    </section>
    </div>
  );
}
