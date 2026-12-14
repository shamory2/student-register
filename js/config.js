// الإعدادات — هذا الملف الوحيد الذي تحتاج إلى تعديله
globalThis.APP_CONFIG = {
  title: "تسجيل الطلبة",
  subtitle: "املأ الاستمارة وسيصل طلبك إلى الإدارة مباشرة",

  // رابط الـ Worker
  apiUrl: "https://student-register.alshammareymoha.workers.dev",

  // المراحل (بعد تعديلها أعد نشر الـ Worker). الأقسام يضيفها المدير من لوحة الإدارة.
  stages: ["الأولى", "الثانية", "الثالثة"],
  studyTypes: ["طالب", "انتساب", "خارجي"],
};
