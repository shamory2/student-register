// الاستعمال: node tools/add-admin.mjs <الاسم> [القسم]
// يضيف المدير إلى القاعدة ويطبع رمز دخول عشوائياً مرة واحدة. لا يُحفظ الرمز في أي ملف.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";

const [name, department] = process.argv.slice(2);
if (!name) {
  console.error("الاستعمال: node tools/add-admin.mjs <الاسم> [القسم]");
  process.exit(1);
}
const code = randomBytes(18).toString("base64url");
const hash = createHash("sha256").update(code).digest("hex");
const sql = (v) => (v ? `'${v.replace(/'/g, "''")}'` : "NULL");

const insert = `INSERT INTO admins (name, code_hash, department) VALUES (${sql(name)}, '${hash}', ${sql(department)})`;
const run = spawnSync("npx", ["--yes", "wrangler", "d1", "execute", "students", "--remote", "--yes", "--command", insert], {
  cwd: fileURLToPath(new URL("../worker", import.meta.url)),
  encoding: "utf8",
});
if (run.status !== 0) {
  console.error("تعذّرت إضافة المدير:\n" + run.stdout + run.stderr);
  process.exit(1);
}
console.log(`\nتمت الإضافة.\nالاسم: ${name}\nرمز الدخول (احفظه الآن، لن يظهر مجدداً): ${code}\n`);
