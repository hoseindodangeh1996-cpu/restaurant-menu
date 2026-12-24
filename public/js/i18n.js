'use strict';

// UI strings. Menu item names come from data/menu.json, not from here.
// Add a language: add a block here, then add it to settings.json "languages".
const I18N = {
  en: {
    serviceOnce: 'Service is added once, on your final bill.',
    navMenu: 'Menu', navBill: 'Bill',
    table: 'Table', add: 'Add', added: 'Added to your order', outOfStock: 'Out of stock',
    chooseSize: 'Choose a size', size: 'Size', khorak: 'Khorak', note: 'Note (e.g. no onions)',
    yourOrder: 'Your order', cartEmpty: 'Your cart is empty', subtotal: 'Subtotal',
    service: 'Service', total: 'Total', submit: 'Submit order', submitting: 'Sending…',
    sent: 'Order sent. Our team has been notified.', viewBill: 'View bill', bill: 'Your bill',
    noBill: 'No orders yet', payCard: 'Pay by Card: Bring POS Terminal',
    payCash: 'Pay by Cash: Bring Receipt & Invoice', payCardHint: 'Our staff will bring the POS terminal to your table.',
    payCashHint: 'Our staff will bring the receipt and invoice to your table.',
    requested: 'Payment request sent. Our staff is on the way.', remove: 'Remove', close: 'Close',
    ageNotice: '18+ only', halal: 'Halal', loadError: 'Could not load the menu. Please check your connection.',
    invalidLink: 'This table link is not valid. Please scan the QR code on your table.',
    sendError: 'Could not send. Please try again.', back: 'Back to menu', items: 'items',
    serviceNote: 'Final amounts are confirmed by the restaurant.', lang: 'Language'
  },
  fa: {
    serviceOnce: 'سرویس یک‌بار و در صورتحساب نهایی اضافه می‌شود.',
    navMenu: 'منو', navBill: 'صورتحساب',
    table: 'میز', add: 'افزودن', added: 'به سفارش شما اضافه شد', outOfStock: 'موجود نیست',
    chooseSize: 'اندازه را انتخاب کنید', size: 'اندازه', khorak: 'خوراک', note: 'یادداشت (مثلاً بدون پیاز)',
    yourOrder: 'سفارش شما', cartEmpty: 'سبد خرید شما خالی است', subtotal: 'جمع جزء',
    service: 'سرویس', total: 'جمع کل', submit: 'ثبت سفارش', submitting: 'در حال ارسال…',
    sent: 'سفارش ثبت شد. به تیم اطلاع داده شد.', viewBill: 'مشاهده صورتحساب', bill: 'صورتحساب شما',
    noBill: 'هنوز سفارشی ثبت نشده', payCard: 'پرداخت با کارت: دستگاه POS بیاورید',
    payCash: 'پرداخت نقدی: رسید و فاکتور بیاورید', payCardHint: 'کارکنان دستگاه POS را به میز شما می‌آورند.',
    payCashHint: 'کارکنان رسید و فاکتور را به میز شما می‌آورند.',
    requested: 'درخواست پرداخت ارسال شد. کارکنان در راه هستند.', remove: 'حذف', close: 'بستن',
    ageNotice: 'ویژه ۱۸ سال به بالا', halal: 'حلال', loadError: 'منو بارگذاری نشد. اتصال اینترنت را بررسی کنید.',
    invalidLink: 'لینک این میز معتبر نیست. لطفاً QR کد روی میز را اسکن کنید.',
    sendError: 'ارسال نشد. دوباره تلاش کنید.', back: 'بازگشت به منو', items: 'مورد',
    serviceNote: 'مبلغ نهایی توسط رستوران تأیید می‌شود.', lang: 'زبان'
  },
  hy: {
    serviceOnce: 'Սպասարկումը ավելացվում է մեկ անգամ, վերջնական հաշվում։',
    navMenu: 'Մենյու', navBill: 'Հաշիվ',
    table: 'Սեղան', add: 'Ավելացնել', added: 'Ավելացվել է ձեր պատվերին', outOfStock: 'Սպառված է',
    chooseSize: 'Ընտրեք չափը', size: 'Չափ', khorak: 'Խորակ', note: 'Նշում (օր.՝ առանց սոխի)',
    yourOrder: 'Ձեր պատվերը', cartEmpty: 'Զամբյուղը դատարկ է', subtotal: 'Ենթագումար',
    service: 'Սպասարկում', total: 'Ընդամենը', submit: 'Ուղարկել պատվերը', submitting: 'Ուղարկվում է…',
    sent: 'Պատվերը ուղարկվել է։ Թիմը ծանուցվել է։', viewBill: 'Դիտել հաշիվը', bill: 'Ձեր հաշիվը',
    noBill: 'Պատվերներ դեռ չկան', payCard: 'Վճարել քարտով. բերեք POS տերմինալ',
    payCash: 'Վճարել կանխիկ. բերեք անդորրագիր և հաշիվ', payCardHint: 'Մեր աշխատակիցը POS տերմինալը կբերի ձեր սեղան։',
    payCashHint: 'Մեր աշխատակիցը անդորրագիրը և հաշիվը կբերի ձեր սեղան։',
    requested: 'Վճարման հայտը ուղարկվել է։ Աշխատակիցը ճանապարհին է։', remove: 'Հեռացնել', close: 'Փակել',
    ageNotice: 'Միայն 18+', halal: 'Հալալ', loadError: 'Մենյուն չբեռնվեց։ Ստուգեք ինտերնետը։',
    invalidLink: 'Այս սեղանի հղումը վավեր չէ։ Սկանավորեք սեղանի QR կոդը։',
    sendError: 'Չհաջողվեց ուղարկել։ Փորձեք կրկին։', back: 'Վերադառնալ մենյու', items: 'տեսակ',
    serviceNote: 'Վերջնական գումարը հաստատում է ռեստորանը։', lang: 'Լեզու'
  },
  ar: {
    serviceOnce: 'تُضاف الخدمة مرة واحدة في الفاتورة النهائية.',
    navMenu: 'القائمة', navBill: 'الفاتورة',
    table: 'طاولة', add: 'إضافة', added: 'تمت الإضافة إلى طلبك', outOfStock: 'غير متوفر',
    chooseSize: 'اختر الحجم', size: 'الحجم', khorak: 'خوراك', note: 'ملاحظة (مثلاً بدون بصل)',
    yourOrder: 'طلبك', cartEmpty: 'سلة الطلبات فارغة', subtotal: 'المجموع الفرعي',
    service: 'الخدمة', total: 'الإجمالي', submit: 'إرسال الطلب', submitting: 'جارٍ الإرسال…',
    sent: 'تم إرسال الطلب. تم إبلاغ الفريق.', viewBill: 'عرض الفاتورة', bill: 'فاتورتك',
    noBill: 'لا توجد طلبات بعد', payCard: 'الدفع بالبطاقة: أحضروا جهاز POS',
    payCash: 'الدفع نقداً: أحضروا الإيصال والفاتورة', payCardHint: 'سيحضر الموظف جهاز POS إلى طاولتك.',
    payCashHint: 'سيحضر الموظف الإيصال والفاتورة إلى طاولتك.',
    requested: 'تم إرسال طلب الدفع. الموظف في الطريق.', remove: 'حذف', close: 'إغلاق',
    ageNotice: 'للبالغين 18+ فقط', halal: 'حلال', loadError: 'تعذّر تحميل القائمة. تحقق من الاتصال.',
    invalidLink: 'رابط هذه الطاولة غير صالح. يرجى مسح رمز QR الموجود على الطاولة.',
    sendError: 'تعذّر الإرسال. حاول مرة أخرى.', back: 'العودة إلى القائمة', items: 'عنصر',
    serviceNote: 'المبالغ النهائية يؤكدها المطعم.', lang: 'اللغة'
  },
  ru: {
    serviceOnce: 'Обслуживание добавляется один раз, в итоговом счёте.',
    navMenu: 'Меню', navBill: 'Счёт',
    table: 'Стол', add: 'Добавить', added: 'Добавлено в заказ', outOfStock: 'Нет в наличии',
    chooseSize: 'Выберите размер', size: 'Размер', khorak: 'Хорак', note: 'Примечание (например, без лука)',
    yourOrder: 'Ваш заказ', cartEmpty: 'Корзина пуста', subtotal: 'Промежуточный итог',
    service: 'Обслуживание', total: 'Итого', submit: 'Отправить заказ', submitting: 'Отправка…',
    sent: 'Заказ отправлен. Персонал уведомлён.', viewBill: 'Посмотреть счёт', bill: 'Ваш счёт',
    noBill: 'Заказов пока нет', payCard: 'Оплата картой: принесите POS-терминал',
    payCash: 'Оплата наличными: принесите чек и накладную', payCardHint: 'Сотрудник принесёт POS-терминал к вашему столу.',
    payCashHint: 'Сотрудник принесёт чек и накладную к вашему столу.',
    requested: 'Запрос на оплату отправлен. Сотрудник уже идёт.', remove: 'Удалить', close: 'Закрыть',
    ageNotice: 'Только 18+', halal: 'Халяль', loadError: 'Не удалось загрузить меню. Проверьте интернет.',
    invalidLink: 'Ссылка на этот стол недействительна. Отсканируйте QR-код на столе.',
    sendError: 'Не удалось отправить. Попробуйте ещё раз.', back: 'Назад в меню', items: 'поз.',
    serviceNote: 'Окончательные суммы подтверждает ресторан.', lang: 'Язык'
  }
};

function tr(lang, key) {
  return (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
}
