(function () {
  const cfg = window.APP_CONFIG;
  const $ = (id) => document.getElementById(id);
  const form = $("form");
  const send = $("send");
  const SAVED = "my_edit_code";
  const STATES = {
    pending: "طلب التعديل السابق ينتظر موافقة المدير. إرسال طلب جديد يحل محله.",
    approved: "وافق المدير على آخر تعديل.",
    rejected: "رفض المدير آخر طلب تعديل.",
  };
  let editCode = null; // عند التعديل

  $("title").textContent = cfg.title;
  $("subtitle").textContent = cfg.subtitle;
  fillSelect(form.stage, cfg.stages);
  fillSelect(form.study_type, cfg.studyTypes);
  form.birth_date.max = new Date().toISOString().slice(0, 10);

  // تحويل الأرقام العربية إلى لاتينية في رقم الهاتف
  for (const input of form.querySelectorAll('input[type="tel"]')) {
    input.addEventListener("input", () => {
      input.value = input.value
        .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
        .replace(/[^\d+]/g, "");
    });
  }

  function show(id, message) {
    $(id).textContent = message;
    $(id).hidden = !message;
  }
  const failure = (err) => (err.status ? err.message : "تعذّر الاتصال. تأكد من الإنترنت وحاول مرة أخرى.");

  function screen(name) {
    for (const id of ["form", "lookup", "done"]) $(id).hidden = id !== name;
    $("toEdit").hidden = name === "lookup" || !!editCode;
    $("toNew").hidden = name === "form" && !editCode;
  }

  function done(title, text, code) {
    $("doneTitle").textContent = title;
    $("doneText").textContent = text;
    $("code").textContent = code || "";
    $("codeBox").hidden = !code;
    editCode = null;
    screen("done");
  }

  function newForm() {
    editCode = null;
    form.reset();
    show("error", "");
    show("editState", "");
    send.textContent = "إرسال الطلب";
    screen("form");
  }

  async function loadDepartments() {
    try {
      const { departments } = await Store.options();
      fillSelect(form.department, departments);
      send.disabled = !departments.length;
      if (!departments.length) show("error", "التسجيل لم يُفتح بعد.");
    } catch (err) {
      show("error", failure(err));
    }
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    show("error", "");
    const data = Object.fromEntries(new FormData(form));
    if (data.website) return; // فخ للبرامج الآلية
    delete data.website;
    data.full_name = data.full_name.trim().replace(/\s+/g, " ");
    if (data.full_name.length < 6) return show("error", "اكتب الاسم الكامل.");

    const label = send.textContent;
    send.disabled = true;
    send.textContent = "جارٍ الإرسال…";
    try {
      if (editCode) {
        await Store.requestEdit(editCode, data);
        done("أُرسل طلب التعديل", "لن تتغير بياناتك إلا بعد موافقة المدير.");
      } else {
        const { code } = await Store.submit(data);
        localStorage.setItem(SAVED, code);
        done("تم استلام طلبك", "ستراجع الإدارة بياناتك.", code);
      }
    } catch (err) {
      show("error", failure(err));
    } finally {
      send.disabled = false;
      send.textContent = label;
    }
  });

  $("lookup").addEventListener("submit", async (e) => {
    e.preventDefault();
    show("lookupError", "");
    const code = e.target.code.value.trim().toUpperCase();
    try {
      const current = await Store.lookup(code);
      newForm();
      editCode = code;
      // القسم المحذوف لا يظهر في القائمة، فيختار الطالب غيره
      for (const key of ["full_name", "birth_date", "department", "stage", "study_type", "phone", "phone2", "guardian_phone"]) form[key].value = current[key] || "";
      show("editState", STATES[current.edit_state] || "");
      send.textContent = "إرسال طلب التعديل";
      screen("form");
    } catch (err) {
      show("lookupError", failure(err));
    }
  });

  $("toEdit").addEventListener("click", () => {
    $("lookup").code.value = localStorage.getItem(SAVED) || "";
    screen("lookup");
  });
  $("toNew").addEventListener("click", newForm);

  // من سجّل من هذا الجهاز يرى رمزه بدل استمارة فارغة
  const saved = localStorage.getItem(SAVED);
  if (saved) done("أنت سجّلت من هذا الجهاز", "التسجيل لمرة واحدة. للتغيير اضغط «تعديل بياناتي».", saved);
  else screen("form");
  loadDepartments();
})();
