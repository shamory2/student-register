// الإعدادات — هذا الملف الوحيد الذي تحتاج إلى تعديله
globalThis.APP_CONFIG = {
  title: "تسجيل الطلبة",
  subtitle: "املأ الاستمارة وسيصل طلبك إلى الإدارة مباشرة",

  // رابط الـ Worker بعد نشره، مثل https://student-register.NAME.workers.dev
  // اتركه فارغاً للوضع التجريبي.
  apiUrl: "https://student-register.alshammareymoha.workers.dev",

  // الأقسام والمراحل (بعد تعديلها أعد نشر الـ Worker)
  departments: ["الحاسوب", "الكهرباء", "الإلكترونيك", "الميكانيك", "التبريد والتكييف"],
  stages: ["الأولى", "الثانية", "الثالثة"],
};
