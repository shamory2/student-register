// الاتصال بالخادم (worker/)
(function () {
  const cfg = window.APP_CONFIG;
  const SESSION_KEY = "admin_token";
  const token = () => sessionStorage.getItem(SESSION_KEY);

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
  const post = (path, body, method = "POST") => api(path, { method, body });

  window.Store = {
    options: () => api("/api/options"),
    submit: (row) => post("/api/requests", row),
    lookup: (code) => post("/api/edit/lookup", { code }),
    requestEdit: (code, row) => post("/api/edit", { ...row, code }),

    loggedIn: () => !!token(),
    async login(name, code) {
      const data = await post("/api/login", { name, code });
      sessionStorage.setItem(SESSION_KEY, data.token);
    },
    logout() {
      if (token()) post("/api/logout").catch(() => {});
      sessionStorage.removeItem(SESSION_KEY);
    },

    me: () => api("/api/me"),
    async list() {
      const all = [];
      for (;;) {
        const page = await api("/api/requests?offset=" + all.length);
        all.push(...page);
        if (page.length < 500) return all;
      }
    },
    setStatus: (id, status) => post("/api/requests/" + id, { status }, "PATCH"),
    decideEdit: (id, approve) => post("/api/requests/" + id + "/edit", { approve }),
    remove: (id) => api("/api/requests/" + id, { method: "DELETE" }),
    addDepartment: (name) => post("/api/departments", { name }),
    removeDepartment: (name) => post("/api/departments", { name }, "DELETE"),
  };

  window.fillSelect = (select, items) => {
    // يبقي أول خيار (العنوان) ويستبدل الباقي
    const chosen = select.value;
    select.length = 1;
    for (const item of items) select.add(new Option(item, item));
    if (items.includes(chosen)) select.value = chosen;
  };
})();
