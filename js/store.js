// طبقة البيانات: الخادم (worker/)، أو تخزين المتصفح في الوضع التجريبي
(function () {
  const cfg = window.APP_CONFIG;
  const demo = !cfg.apiUrl;
  const DEMO_KEY = "demo_requests";
  const SESSION_KEY = "admin_token";

  async function api(path, { method = "GET", body } = {}) {
    const res = await fetch(cfg.apiUrl.replace(/\/$/, "") + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token() ? { Authorization: "Bearer " + token() } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.message || "HTTP " + res.status), { status: res.status });
    return data;
  }

  const demoRead = () => JSON.parse(localStorage.getItem(DEMO_KEY) || "[]");
  const demoWrite = (rows) => localStorage.setItem(DEMO_KEY, JSON.stringify(rows));
  const token = () => sessionStorage.getItem(SESSION_KEY);

  window.Store = {
    demo,

    async submit(row) {
      if (!demo) {
        return api("/api/requests", { method: "POST", body: row });
      }
      const rows = demoRead();
      const same = (r) => ["full_name", "birth_date", "department", "stage"].every((k) => r[k] === row[k]);
      if (rows.some(same)) throw Object.assign(new Error("duplicate"), { code: "23505" });
      rows.push({ ...row, id: crypto.randomUUID(), status: "new", created_at: new Date().toISOString() });
      demoWrite(rows);
    },

    loggedIn: () => !!token(),

    async login(name, code) {
      if (demo) return sessionStorage.setItem(SESSION_KEY, "demo");
      const data = await api("/api/login", { method: "POST", body: { name, code } });
      sessionStorage.setItem(SESSION_KEY, data.token);
    },

    logout() {
      if (!demo && token()) api("/api/logout", { method: "POST" }).catch(() => {});
      sessionStorage.removeItem(SESSION_KEY);
    },

    async list() {
      if (demo) return demoRead().reverse();
      const all = [];
      for (;;) {
        const page = await api("/api/requests?offset=" + all.length);
        all.push(...page);
        if (page.length < 500) return all;
      }
    },

    async setStatus(id, status) {
      if (demo) return demoWrite(demoRead().map((r) => (r.id === id ? { ...r, status } : r)));
      await api("/api/requests/" + id, { method: "PATCH", body: { status } });
    },

    async remove(id) {
      if (demo) return demoWrite(demoRead().filter((r) => r.id !== id));
      await api("/api/requests/" + id, { method: "DELETE" });
    },
  };

  window.fillSelect = (select, items) => {
    for (const item of items) select.add(new Option(item, item));
  };
})();
