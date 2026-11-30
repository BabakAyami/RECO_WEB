// Demo metadata only. No uploads, CSV parsing, or dashboard loading happens here.
export const INPUT_SOURCES = Object.freeze({
  accounting: Object.freeze({
    id: "accounting",
    displayName: "خروجی نرم‌افزار حسابداری",
    schema: Object.freeze({
      // The configured Accounting schema contains exactly twenty mandatory
      // columns observed at the start of the supplied Accounting export.
      expectedHeaders: Object.freeze([
        "row_uid",
        "Invoiceid",
        "نوع صورتحساب",
        "الگوی صورتحساب",
        "موضوع صورتحساب",
        "(نقش مودی(نقش فروشنده",
        "شماره مالیاتی صورتحساب",
        "مجموع صورتحساب",
        "مجموع مالیات بر ارزش افزوده",
        "وضعیت صورتحساب",
        "تاریخ صدور صورتحساب",
        "تاریخ درج در کارپوشه",
        "شناسه هویتی خریدار/ حق‌العمل‌کار",
        "شماره اقتصادی خریدار/حق‌العمل‌کار",
        "شعبه فروشنده",
        "نام خریدار/حق‌العمل‌کار",
        "نام تجاری خریدار/حق‌العمل‌کار",
        "نوع شخص خریدار/حق‌العمل‌کار",
        "شماره قرارداد حق‌العمل‌کاری فروشنده",
        "شماره اشتراک /شناسه قبض"
      ]),
      additionalColumns: "ignore"
    })
  }),
  provider: Object.freeze({
    id: "provider",
    displayName: "خروجی سازمان معتمد مالیاتی",
    // Observed reference headers, not a claim about every provider export.
    schema: Object.freeze({
      expectedHeaders: Object.freeze([
        "Invoiceid",
        "نوع صورتحساب",
        "الگوی صورتحساب",
        "موضوع صورتحساب",
        "(نقش مودی(نقش فروشنده",
        "شماره مالیاتی صورتحساب",
        "مجموع صورتحساب",
        "مجموع مالیات بر ارزش افزوده",
        "وضعیت صورتحساب",
        "تاریخ صدور صورتحساب",
        "تاریخ درج در کارپوشه",
        "شناسه هویتی خریدار/ حق‌العمل‌کار",
        "شماره اقتصادی خریدار/حق‌العمل‌کار",
        "شعبه فروشنده",
        "نام خریدار/حق‌العمل‌کار",
        "نام تجاری خریدار/حق‌العمل‌کار",
        "نوع شخص خریدار/حق‌العمل‌کار",
        "شماره قرارداد حق‌العمل‌کاری فروشنده",
        "شماره اشتراک /شناسه قبض",
        "نوع پرواز",
        "شماره قرارداد پیمانکاری",
        "روش تسویه",
        "سال و دوره",
        "زمان باقیمانده جهت واکنش خریدار",
        "زمان باقیمانده جهت واکنش امر",
        "وضعیت حد مجاز",
        "وضعیت احتساب",
        "تاریخ صدور صورتحساب ارجاعی ابطال کننده",
        "تاریخ تنظیم وضعیت عدم احتساب",
        "شماره مالیاتی صورتحساب مرجع",
        "تاریخ و زمان واکنش به صورتحساب",
        "مانده تسویه صورتحساب",
        "(مجموع بهای کالا و خدمات صورتحساب بدون مالیات‌ها و عوارض (ریال"
      ]),
      additionalColumns: "warn"
    })
  }),
  taxpayer: Object.freeze({
    id: "taxpayer",
    displayName: "خروجی سامانه مؤدیان",
    schema: Object.freeze({
      expectedHeaders: Object.freeze([
        "عنوان ردیف اظهارنامه",
        "شماره مالیاتی صورتحساب",
        "مقدار موثر در اظهارنامه"
      ]),
      additionalColumns: "warn"
    })
  })
});

export const RECONCILIATIONS = Object.freeze([
  Object.freeze({
    id: "provider-taxpayer",
    displayName: "سازمان معتمد مالیاتی ↔ سامانه مؤدیان",
    requiredSources: Object.freeze(["provider", "taxpayer"]),
    implemented: true,
    // Relative to the website entry page, not this module. Embedded sample data only.
    dashboardPath: "reference_files/provider_taxpayer_dashboard.html"
  }),
  Object.freeze({
    id: "provider-accounting",
    displayName: "سازمان معتمد مالیاتی ↔ نرم‌افزار حسابداری",
    requiredSources: Object.freeze(["provider", "accounting"]),
    implemented: true,
    dashboardPath: "reference_files/provider_accounting_dashboard.html"
  }),
  Object.freeze({
    id: "accounting-taxpayer",
    displayName: "نرم‌افزار حسابداری ↔ سامانه مؤدیان",
    requiredSources: Object.freeze(["accounting", "taxpayer"]),
    implemented: true,
    dashboardPath: "reference_files/accounting_taxpayer_dashboard.html"
  })
]);
