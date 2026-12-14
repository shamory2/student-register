// الخادم الوحيد الذي يصل إلى قاعدة البيانات (Cloudflare Worker + D1)
import "../js/config.js"; // الأقسام والمراحل من مكان واحد

const { departments, stages } = globalThis.APP_CONFIG;
const STATUSES = ["new", "accepted", "rejected"];
const SESSION_HOURS = 8;
const LIMITS = { submit: 1000, login: 10 }; // لكل عنوان IP في الساعة

const now = () => Math.floor(Date.now() / 1000);
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (text) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function limit(env, request, action) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const hour = Math.floor(now() / 3600);
  const key = await sha256(`${action}:${hour}:${ip}`);
  const row = await env.DB.prepare(
    "INSERT INTO hits (key, count, expires_at) VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET count = count + 1 RETURNING count",
  ).bind(key, (hour + 1) * 3600).first();
  if (row.count > LIMITS[action]) throw new HttpError(429, "محاولات كثيرة، حاول بعد ساعة.");
}

async function readJson(request) {
  if (!(request.headers.get("Content-Type") || "").startsWith("application/json")) throw new HttpError(415, "طلب غير صالح");
  const text = await request.text();
  if (text.length > 2000) throw new HttpError(413, "الطلب كبير");
  try {
    const data = JSON.parse(text);
    if (data && typeof data === "object") return data;
  } catch {}
  throw new HttpError(400, "طلب غير صالح");
}

function validate(data) {
  const text = (v) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
  const row = {
    full_name: text(data.full_name), birth_date: text(data.birth_date),
    department: text(data.department), stage: text(data.stage), phone: text(data.phone) || null,
  };
  const date = new Date(row.birth_date + "T00:00:00Z");
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(row.birth_date) && !isNaN(date) &&
    date.toISOString().startsWith(row.birth_date) && row.birth_date >= "1960-01-01" && date <= new Date();
  if (row.full_name.length < 6 || row.full_name.length > 80 || /[<>\p{Cc}]/u.test(row.full_name) || !validDate ||
      !departments.includes(row.department) || !stages.includes(row.stage) ||
      (row.phone && !/^\+?[0-9]{7,14}$/.test(row.phone))) {
    throw new HttpError(400, "تأكد من البيانات المدخلة.");
  }
  return row;
}

async function requireAdmin(env, request) {
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
  if (token) {
    const admin = await env.DB.prepare(
      "SELECT a.id, a.department, s.token_hash FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.expires_at > ?",
    ).bind(await sha256(token), now()).first();
    if (admin) return admin;
  }
  throw new HttpError(401, "سجّل الدخول مجدداً");
}

async function route(request, env) {
  const { pathname, searchParams } = new URL(request.url);
  const method = request.method;
  const db = env.DB;

  if (method === "POST" && pathname === "/api/requests") {
    await limit(env, request, "submit");
    const r = validate(await readJson(request));
    // التكرار يُتجاهل بصمت حتى لا يُعرف إن كان شخص ما مسجلاً
    await db.prepare(
      "INSERT OR IGNORE INTO requests (id, full_name, birth_date, department, stage, phone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(crypto.randomUUID(), r.full_name, r.birth_date, r.department, r.stage, r.phone, new Date().toISOString()).run();
    return [201, { ok: true }];
  }

  if (method === "POST" && pathname === "/api/login") {
    await limit(env, request, "login");
    const { name, code } = await readJson(request);
    if (typeof name !== "string" || typeof code !== "string") throw new HttpError(400, "طلب غير صالح");
    // الرمز عشوائي طويل (tools/add-admin.mjs) لذلك تكفي بصمة SHA-256
    const admin = await db.prepare("SELECT id FROM admins WHERE name = ? AND code_hash = ?")
      .bind(name.trim(), await sha256(code.trim())).first();
    if (!admin) throw new HttpError(401, "الاسم أو الرمز غير صحيح");
    const token = hex(crypto.getRandomValues(new Uint8Array(32)));
    await db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now()).run();
    await db.prepare("DELETE FROM hits WHERE expires_at <= ?").bind(now()).run();
    await db.prepare("INSERT INTO sessions (token_hash, admin_id, expires_at) VALUES (?, ?, ?)")
      .bind(await sha256(token), admin.id, now() + SESSION_HOURS * 3600).run();
    return [200, { token }];
  }

  // كل ما يلي للإدارة فقط
  const admin = await requireAdmin(env, request);
  const scope = admin.department; // مشرف القسم مقيّد بقسمه

  if (method === "POST" && pathname === "/api/logout") {
    await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(admin.token_hash).run();
    return [200, { ok: true }];
  }

  if (method === "GET" && pathname === "/api/requests") {
    const offset = Math.max(0, parseInt(searchParams.get("offset"), 10) || 0);
    const { results } = await db.prepare(
      "SELECT * FROM requests WHERE (?1 IS NULL OR department = ?1) ORDER BY created_at DESC, id LIMIT 500 OFFSET ?2",
    ).bind(scope, offset).all();
    return [200, results];
  }

  const id = pathname.match(/^\/api\/requests\/([0-9a-f-]{36})$/)?.[1];
  if (id && method === "PATCH") {
    const { status } = await readJson(request);
    if (!STATUSES.includes(status)) throw new HttpError(400, "حالة غير صالحة");
    const done = await db.prepare("UPDATE requests SET status = ?1 WHERE id = ?2 AND (?3 IS NULL OR department = ?3)")
      .bind(status, id, scope).run();
    if (!done.meta.changes) throw new HttpError(403, "لا تملك صلاحية تعديل هذا الطلب");
    return [200, { ok: true }];
  }
  if (id && method === "DELETE") {
    if (scope !== null) throw new HttpError(403, "الحذف للمدير العام فقط");
    await db.prepare("DELETE FROM requests WHERE id = ?").bind(id).run();
    return [200, { ok: true }];
  }

  throw new HttpError(404, "غير موجود");
}

export default {
  async fetch(request, env) {
    const headers = {
      "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

    let status, body;
    try {
      const origin = request.headers.get("Origin");
      if (origin && origin !== env.ALLOWED_ORIGIN) throw new HttpError(403, "مصدر غير مسموح");
      [status, body] = await route(request, env);
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(err);
      status = err instanceof HttpError ? err.status : 500;
      body = { message: err instanceof HttpError ? err.message : "خطأ في الخادم" };
    }
    return Response.json(body, { status, headers });
  },
};
