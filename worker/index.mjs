// الخادم الوحيد الذي يصل إلى قاعدة البيانات (Cloudflare Worker + D1)
import "../js/config.js"; // المراحل من مكان واحد

const { stages, studyTypes } = globalThis.APP_CONFIG;
const STATUSES = ["new", "accepted", "rejected"];
const SESSION_HOURS = 8;
const LIMITS = { submit: 1000, login: 10, edit: 500 }; // لكل عنوان IP في الساعة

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

const clean = (v) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

// توحيد كتابة الاسم حتى لا يسجّل الطالب مرتين بهمزة أو مسافة مختلفة
const identity = (r) => r.full_name.normalize("NFKC").replace(/[\u064B-\u065F\u0670\u0640]/g, "")
  .replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, "") + "|" + r.birth_date;

// رمز التعديل بدون الحروف المتشابهة
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join("");

const departmentNames = async (db) =>
  (await db.prepare("SELECT name FROM departments ORDER BY rowid").all()).results.map((d) => d.name);

const PHONE = /^\+?[0-9]{7,14}$/;

function validate(data, departments) {
  const row = {
    full_name: clean(data.full_name), birth_date: clean(data.birth_date),
    department: clean(data.department), stage: clean(data.stage), study_type: clean(data.study_type),
    phone: clean(data.phone), phone2: clean(data.phone2) || null, guardian_phone: clean(data.guardian_phone),
  };
  const date = new Date(row.birth_date + "T00:00:00Z");
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(row.birth_date) && !isNaN(date) &&
    date.toISOString().startsWith(row.birth_date) && row.birth_date >= "1960-01-01" && date <= new Date();
  if (row.full_name.length < 6 || row.full_name.length > 80 || /[<>\p{Cc}]/u.test(row.full_name) || !validDate ||
      !departments.includes(row.department) || !stages.includes(row.stage) ||
      !studyTypes.includes(row.study_type) || !PHONE.test(row.phone) || !PHONE.test(row.guardian_phone) ||
      (row.phone2 && !PHONE.test(row.phone2))) {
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

  if (method === "GET" && pathname === "/api/options") {
    return [200, { departments: await departmentNames(db), stages, studyTypes }];
  }

  if (method === "POST" && pathname === "/api/requests") {
    await limit(env, request, "submit");
    const r = validate(await readJson(request), await departmentNames(db));
    const code = newCode();
    const done = await db.prepare(
      "INSERT OR IGNORE INTO requests (id, full_name, birth_date, department, stage, study_type, phone, phone2, guardian_phone, created_at, identity, edit_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(crypto.randomUUID(), r.full_name, r.birth_date, r.department, r.stage, r.study_type, r.phone, r.phone2, r.guardian_phone, new Date().toISOString(), identity(r), code).run();
    if (!done.meta.changes) throw new HttpError(409, "أنت مسجّل مسبقاً. للتعديل استعمل رمز التعديل أو راجع الإدارة.");
    return [201, { code }];
  }

  // الطالب يرى بياناته ويطلب تعديلها برمزه فقط
  if (method === "POST" && (pathname === "/api/edit/lookup" || pathname === "/api/edit")) {
    await limit(env, request, "edit");
    const data = await readJson(request);
    const code = clean(data.code).toUpperCase();
    const row = await db.prepare(
      "SELECT id, full_name, birth_date, department, stage, study_type, phone, phone2, guardian_phone, status, edit_state FROM requests WHERE edit_code = ?",
    ).bind(code).first();
    if (!row) throw new HttpError(404, "رمز التعديل غير صحيح");
    const { id, ...current } = row;
    if (pathname === "/api/edit/lookup") return [200, current];
    const next = validate(data, await departmentNames(db));
    await db.prepare("UPDATE requests SET pending_edit = ?, edit_state = 'pending' WHERE id = ?")
      .bind(JSON.stringify(next), id).run();
    return [200, { ok: true }];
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

  if (method === "GET" && pathname === "/api/me") return [200, { head: scope === null }];

  if (pathname === "/api/departments" && (method === "POST" || method === "DELETE")) {
    if (scope !== null) throw new HttpError(403, "الأقسام يعدّلها المدير العام فقط");
    const name = clean((await readJson(request)).name);
    if (name.length < 2 || name.length > 60 || /[<>\p{Cc}]/u.test(name)) throw new HttpError(400, "اسم القسم غير صالح");
    await db.prepare(method === "POST" ? "INSERT OR IGNORE INTO departments (name) VALUES (?)" : "DELETE FROM departments WHERE name = ?")
      .bind(name).run();
    return [200, { departments: await departmentNames(db) }];
  }

  const editId = pathname.match(/^\/api\/requests\/([0-9a-f-]{36})\/edit$/)?.[1];
  if (editId && method === "POST") {
    const { approve } = await readJson(request);
    const row = await db.prepare(
      "SELECT pending_edit FROM requests WHERE id = ?1 AND pending_edit IS NOT NULL AND (?2 IS NULL OR department = ?2)",
    ).bind(editId, scope).first();
    if (!row) throw new HttpError(404, "لا يوجد طلب تعديل");
    if (approve !== true) {
      await db.prepare("UPDATE requests SET pending_edit = NULL, edit_state = 'rejected' WHERE id = ?").bind(editId).run();
      return [200, { ok: true }];
    }
    const n = JSON.parse(row.pending_edit);
    try {
      await db.prepare(
        "UPDATE requests SET full_name = ?, birth_date = ?, department = ?, stage = ?, study_type = ?, phone = ?, phone2 = ?, guardian_phone = ?, identity = ?, pending_edit = NULL, edit_state = 'approved' WHERE id = ?",
      ).bind(n.full_name, n.birth_date, n.department, n.stage, n.study_type, n.phone, n.phone2, n.guardian_phone, identity(n), editId).run();
    } catch (err) {
      if (String(err.message).includes("UNIQUE")) throw new HttpError(409, "يوجد طالب آخر مسجّل بهذا الاسم والمواليد");
      throw err;
    }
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
