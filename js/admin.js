(function () {
  const cfg = window.APP_CONFIG;
  const $ = (id) => document.getElementById(id);
  const STATUS = { new: "جديد", accepted: "مقبول", rejected: "مرفوض" };
  let rows = [];

  $("demo").hidden = !Store.demo;
  $("credentials").hidden = Store.demo;
  fillSelect($("department"), cfg.departments);
  fillSelect($("stage"), cfg.stages);
  if (!Store.demo) {
    $("login").username.required = true;
    $("login").password.required = true;
  }

  function show(id, message) {
    $(id).textContent = message;
    $(id).hidden = !message;
  }

  function filtered() {
    const q = $("search").value.trim();
    return rows.filter((r) =>
      (!q || r.full_name.includes(q) || (r.phone || "").includes(q)) &&
      ["department", "stage", "status"].every((k) => !$(k).value || r[k] === $(k).value));
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function render() {
    const stats = [["الكل", rows.length], ...Object.entries(STATUS).map(([k, label]) =>
      [label, rows.filter((r) => r.status === k).length])];
    $("stats").replaceChildren(...stats.map(([label, n]) => {
      const box = element("div", undefined, "stat");
      box.append(element("strong", n), element("span", label));
      return box;
    }));

    const list = filtered();
    $("empty").hidden = list.length > 0;
    $("rows").replaceChildren(...list.map((r) => {
      const tr = element("tr");
      for (const value of [r.full_name, r.birth_date, r.department, r.stage, r.phone || "—",
        new Date(r.created_at).toLocaleDateString("en-CA")]) tr.append(element("td", value));

      const select = element("select", undefined, "pill " + r.status);
      select.setAttribute("aria-label", "حالة " + r.full_name);
      for (const [value, label] of Object.entries(STATUS)) select.add(new Option(label, value));
      select.value = r.status;
      select.addEventListener("change", () => act(() => Store.setStatus(r.id, select.value)));

      const del = element("button", "حذف", "danger");
      del.type = "button";
      del.addEventListener("click", () => {
        if (confirm("حذف طلب " + r.full_name + " نهائياً؟")) act(() => Store.remove(r.id));
      });

      const a = element("td"), b = element("td");
      a.append(select);
      b.append(del);
      tr.append(a, b);
      return tr;
    }));
  }

  function view() {
    const inside = Store.loggedIn();
    $("login").hidden = inside;
    $("panel").hidden = !inside;
  }

  async function load() {
    try {
      rows = await Store.list();
      render();
    } catch (err) {
      if (err.status === 401) {
        Store.logout();
        view();
        show("loginError", "انتهت الجلسة، سجّل الدخول مجدداً.");
      } else show("message", "تعذّر تحميل الطلبات: " + err.message);
    }
  }

  async function act(change) {
    show("message", "");
    try { await change(); } catch (err) { show("message", err.message); }
    await load();
  }

  // منع تنفيذ الصيغ عند فتح الملف في Excel
  const cell = (v) => {
    const s = String(v ?? "");
    return '"' + (/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"';
  };

  $("export").addEventListener("click", () => {
    const head = ["الاسم", "المواليد", "القسم", "المرحلة", "الهاتف", "الحالة", "تاريخ الإرسال"];
    const lines = [head, ...filtered().map((r) =>
      [r.full_name, r.birth_date, r.department, r.stage, r.phone, STATUS[r.status], r.created_at.slice(0, 10)])];
    const blob = new Blob(["﻿" + lines.map((l) => l.map(cell).join(",")).join("\r\n")], { type: "text/csv" });
    const link = element("a");
    link.href = URL.createObjectURL(blob);
    link.download = "students.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  });

  $("login").addEventListener("submit", async (e) => {
    e.preventDefault();
    show("loginError", "");
    const form = e.target;
    try {
      await Store.login(form.username.value, form.password.value);
      form.reset();
      view();
      await load();
    } catch (err) {
      show("loginError", err.status ? err.message : "تعذّر الاتصال بالخادم.");
    }
  });

  $("logout").addEventListener("click", () => {
    Store.logout();
    rows = [];
    $("rows").replaceChildren();
    view();
  });
  $("refresh").addEventListener("click", () => act(async () => {}));
  for (const id of ["search", "department", "stage", "status"]) $(id).addEventListener("input", render);

  view();
  if (Store.loggedIn()) load();
})();
