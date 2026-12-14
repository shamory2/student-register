CREATE TABLE IF NOT EXISTS requests (
  id           TEXT PRIMARY KEY,
  full_name    TEXT NOT NULL,
  birth_date   TEXT NOT NULL,
  department   TEXT NOT NULL,
  stage        TEXT NOT NULL,
  phone          TEXT,
  phone2         TEXT,
  guardian_phone TEXT,
  study_type     TEXT,
  status       TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'accepted', 'rejected')),
  created_at   TEXT NOT NULL,
  identity     TEXT NOT NULL UNIQUE, -- الاسم الموحّد + المواليد: تسجيل واحد لكل طالب
  edit_code    TEXT NOT NULL UNIQUE,
  pending_edit TEXT,                 -- تعديل ينتظر موافقة المدير (JSON)
  edit_state   TEXT CHECK (edit_state IN ('pending', 'approved', 'rejected'))
);

CREATE TABLE IF NOT EXISTS departments (
  name TEXT PRIMARY KEY
);

-- department فارغ = مدير عام يرى كل الأقسام
CREATE TABLE IF NOT EXISTS admins (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  code_hash  TEXT NOT NULL,
  department TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id   INTEGER NOT NULL REFERENCES admins (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

-- عدّاد الحد من المحاولات
CREATE TABLE IF NOT EXISTS hits (
  key        TEXT PRIMARY KEY,
  count      INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
