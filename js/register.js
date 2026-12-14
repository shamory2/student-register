(function () {
  const cfg = window.APP_CONFIG;
  const $ = (id) => document.getElementById(id);
  const form = $("form");
  const button = form.querySelector("button");

  $("title").textContent = cfg.title;
  $("subtitle").textContent = cfg.subtitle;
  $("demo").hidden = !Store.demo;
  fillSelect(form.department, cfg.departments);
  fillSelect(form.stage, cfg.stages);
  form.birth_date.max = new Date().toISOString().slice(0, 10);

  // تحويل الأرقام العربية إلى لاتينية في رقم الهاتف
  form.phone.addEventListener("input", () => {
    form.phone.value = form.phone.value
      .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
      .replace(/[^\d+]/g, "");
  });

  function showError(message) {
    $("error").textContent = message;
    $("error").hidden = !message;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    showError("");
    const data = Object.fromEntries(new FormData(form));
    if (data.website) return; // فخ للبرامج الآلية
    delete data.website;
    data.full_name = data.full_name.trim().replace(/\s+/g, " ");
    data.phone = data.phone || null;
    if (data.full_name.length < 6) return showError("اكتب الاسم الكامل.");

    button.disabled = true;
    button.textContent = "جارٍ الإرسال…";
    try {
      await Store.submit(data);
      form.hidden = true;
      $("done").hidden = false;
    } catch (err) {
      showError(err.code === "23505" ? "هذا الطلب مُرسل مسبقاً."
        : err.status ? err.message
        : "تعذّر الإرسال. تأكد من الإنترنت وحاول مرة أخرى.");
    } finally {
      button.disabled = false;
      button.textContent = "إرسال الطلب";
    }
  });

  $("again").addEventListener("click", () => {
    form.reset();
    form.hidden = false;
    $("done").hidden = true;
  });
})();
