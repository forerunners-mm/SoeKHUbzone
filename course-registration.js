const { Pool } = require("pg");
const nodemailer = require("nodemailer");
const crypto = require("node:crypto");

const pool = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: true } : undefined
}) : null;
const COHORT = "Cohort 01";
const CAPACITY = 25;
const EARLY_BIRD_LIMIT = 5;
const FEES = { early_bird: 25000, standard: 35000, group: 30000, scholarship: 0 };
const TYPES = Object.keys(FEES);
const STATUSES = ["Pending Payment", "Paid", "Confirmed", "Waitlisted", "Cancelled", "Scholarship Review", "Scholarship Approved", "Scholarship Rejected"];
let schemaReady;

function esc(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, function(c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function db() {
  if (!pool) throw new Error("DATABASE_URL missing");
  if (!schemaReady) {
    schemaReady = (async function() {
      await pool.query("CREATE TABLE IF NOT EXISTS course_registrations (id BIGSERIAL PRIMARY KEY, registration_code VARCHAR(32) NOT NULL UNIQUE, cohort VARCHAR(40) NOT NULL DEFAULT 'Cohort 01', full_name VARCHAR(120) NOT NULL, email VARCHAR(200) NOT NULL, phone VARCHAR(50) NOT NULL, city VARCHAR(120) NOT NULL DEFAULT '', occupation VARCHAR(120) NOT NULL DEFAULT '', organization VARCHAR(160) NOT NULL DEFAULT '', ai_experience VARCHAR(40) NOT NULL, ai_tools VARCHAR(500) NOT NULL DEFAULT '', learning_goal VARCHAR(1200) NOT NULL, registration_type VARCHAR(30) NOT NULL, group_name VARCHAR(160) NOT NULL DEFAULT '', group_size INTEGER NOT NULL DEFAULT 1, fee_amount INTEGER NOT NULL, payment_status VARCHAR(30) NOT NULL DEFAULT 'Pending', registration_status VARCHAR(40) NOT NULL DEFAULT 'Pending Payment', consent_privacy BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
      await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS course_registrations_cohort_email_uq ON course_registrations (cohort, lower(email))");
      await pool.query("CREATE INDEX IF NOT EXISTS course_registrations_created_idx ON course_registrations (created_at DESC)");
    })().catch(function(error) { schemaReady = null; throw error; });
  }
  return schemaReady.then(function() { return pool; });
}
function limiter() {
  const counts = new Map();
  return function(req, res, next) {
    const now = Date.now(), key = String(req.ip || req.socket.remoteAddress || "unknown");
    const entry = counts.get(key) || { count: 0, until: now + 3600000 };
    if (now > entry.until) { entry.count = 0; entry.until = now + 3600000; }
    entry.count++; counts.set(key, entry);
    if (counts.size > 3000) counts.clear();
    if (entry.count > 8) return res.status(429).send("တောင်းဆိုမှုများလွန်းနေပါသည်။ ခဏစောင့်ပြီး ပြန်ကြိုးစားပါ။");
    next();
  };
}
function sameSecret(a, b) {
  return crypto.timingSafeEqual(
    crypto.createHash("sha256").update(String(a || "")).digest(),
    crypto.createHash("sha256").update(String(b || "")).digest()
  );
}
function adminAuth(req, res, next) {
  let username = "", password = "";
  try {
    const parts = Buffer.from((req.get("authorization") || "").replace(/^Basic /, ""), "base64").toString("utf8").split(":");
    username = parts.shift() || ""; password = parts.join(":");
  } catch {}
  const expectedPassword = process.env.ADMIN_PASSWORD || "";
  const expectedEmail = process.env.ADMIN_EMAIL || "soekhubzone@gmail.com";
  if (expectedPassword.length < 16 || !sameSecret(username, expectedEmail) || !sameSecret(password, expectedPassword)) {
    res.set("WWW-Authenticate", 'Basic realm="SoeK Hub Course Admin"');
    return res.status(401).send("Authentication required");
  }
  next();
}
const styles = '<style>:root{--g:#176b55;--ink:#24302a;--muted:#66736e;--line:#e1ebe4;--paper:#f5f9f6}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif}a{color:var(--g);font-weight:700;text-decoration:none}.wrap{width:min(920px,calc(100% - 28px));margin:28px auto 60px}.brand{display:inline-flex;align-items:center;gap:10px;color:var(--ink);font-weight:850;font-size:19px}.mark{width:42px;height:42px;border-radius:14px;background:#e4f2e9;display:grid;place-items:center;color:var(--g);font-size:23px}.panel{background:#fff;border:1px solid var(--line);border-radius:22px;padding:clamp(20px,4vw,36px);box-shadow:0 12px 35px #153d2a0a;margin-top:22px}.eyebrow{color:var(--g);font-size:12px;font-weight:850;letter-spacing:1.2px;text-transform:uppercase}h1{font-size:clamp(29px,5vw,43px);line-height:1.2;letter-spacing:-1.3px;margin:10px 0}h2{font-size:23px;line-height:1.3;margin:20px 0 8px}p{color:var(--muted)}.lead{font-size:18px;max-width:760px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:15px}.field{margin:14px 0}.field.full{grid-column:1/-1}label{display:block;font-weight:700;margin-bottom:6px}input,select,textarea{width:100%;border:1px solid #c8d8ce;border-radius:11px;padding:12px 13px;font:inherit;background:#fff;color:var(--ink)}textarea{min-height:100px;resize:vertical}.hint,.small{font-size:12px;color:var(--muted)}.choices{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.choice{border:1px solid var(--line);border-radius:13px;padding:13px}.choice label{display:flex;align-items:flex-start;gap:8px;font-weight:600;margin:0}.choice input{width:auto;margin-top:6px}.btn{display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:12px;padding:13px 20px;background:var(--g);color:white;font-weight:800;cursor:pointer}button.btn{width:100%;margin-top:15px}.notice{padding:13px 15px;border-radius:12px;background:#edf6f0;color:#24563f;font-size:14px}.price{font-size:30px;font-weight:900;color:var(--g)}.meta{display:flex;flex-wrap:wrap;gap:9px;margin:17px 0}.pill{background:#edf5ef;border-radius:999px;padding:6px 11px;color:#24563f;font-size:12px;font-weight:750}ul{padding-left:22px}li{margin:7px 0}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:10px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}th{background:#f1f6f2}.admin-form{display:flex;gap:7px;align-items:center}.admin-form select{min-width:145px;padding:7px}.admin-form button{padding:8px 11px}.honeypot{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}@media(max-width:620px){.grid,.choices{grid-template-columns:1fr}.wrap{margin-top:18px}.panel{border-radius:16px}.admin-form{align-items:stretch;flex-direction:column}}</style>';
function page(title, body) {
  return '<!doctype html><html lang="my"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + ' | SoeK Hub</title>' + styles + '</head><body><main class="wrap"><a class="brand" href="/"><span class="mark">✳</span><span>SoeK Hub <small style="display:block;color:#718078;font-size:9px;letter-spacing:1.5px">AI • BUSINESS • DIGITAL</small></span></a>' + body + '</main></body></html>';
}
function coursePage() {
  let body = '<section class="panel"><span class="eyebrow">SoeK Hub · Online Learning · Cohort 01</span><h1>AI & Digital Safety and Security</h1><p class="lead">AI ကို နားလည်ရုံသာမက AI ခေတ်မှာ မိမိကိုယ်တိုင်၊ ကိုယ်ရေးအချက်အလက်နဲ့ Digital Accounts တွေကို ဘေးကင်းလုံခြုံစွာ ကာကွယ်အသုံးပြုနိုင်ဖို့ လက်တွေ့လေ့လာမယ့် Online Live Course ဖြစ်ပါတယ်။</p><div class="meta"><span class="pill">6 Sessions</span><span class="pill">12 Training Hours</span><span class="pill">2 Weeks</span><span class="pill">Zoom Live Only</span><span class="pill">Maximum 25</span></div><h2>သင်တန်းအချိန်ဇယား</h2><p>17, 19, 21, 24, 26, 28 January 2027 · ည 7:00–9:00 (Myanmar Time)</p><h2>သင်ယူမယ့်အကြောင်းအရာများ</h2><ol><li>Understanding AI & Digital World</li><li>Understanding Digital Risks & Threats</li><li>Digital Safety & Online Well-being</li><li>Digital Security & Data Protection</li><li>Responsible AI Use, Ethics & Privacy</li><li>Practical Digital Safety & Security Action Plan</li></ol><h2>သင်တန်းကြေး</h2><div class="grid"><div><p class="small">Early Bird · ပထမ ၅ ဦး</p><div class="price">25,000 MMK</div></div><div><p class="small">Standard Fee</p><div class="price">35,000 MMK</div></div><div><p class="small">Group · ၅ ဦးနှင့်အထက်</p><div class="price">30,000 MMK</div></div><div><p class="small">Youth Scholarship</p><div class="price">2 Seats · Free</div></div></div><div class="notice">သင်တန်းကို Zoom Live ဖြင့်သာ သင်ကြားပြီး Recording ပေးအပ်မည်မဟုတ်ပါ။ စာရင်းပေးသွင်းပြီးနောက် SoeK Hub မှ ငွေပေးချေမှုနှင့် အတည်ပြုချက်အတွက် ဆက်သွယ်ပေးပါမည်။</div><p style="margin-top:22px"><a class="btn" href="/register/ai-digital-safety">သင်တန်းစာရင်းပေးသွင်းရန် →</a></p></section>';
  return page("AI & Digital Safety and Security", body);
}
function registrationPage(error) {
  let body = '<section class="panel"><span class="eyebrow">SoeK Hub · Cohort 01</span><h1>သင်တန်းစာရင်းပေးသွင်းရန်</h1><p>အောက်ပါအချက်အလက်များကို ဖြည့်သွင်းပါ။ စာရင်းပေးသွင်းပြီးနောက် Registration ID နှင့် ငွေပေးချေမှုအတည်ပြုချက်အတွက် ဆက်သွယ်ပေးပါမည်။</p>' +
    (error ? '<div class="notice" role="alert">' + esc(error) + '</div>' : '') +
    '<form method="post" action="/register/ai-digital-safety" accept-charset="UTF-8"><div class="honeypot" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div><div class="grid">' +
    '<div class="field"><label for="full_name">အမည်အပြည့်အစုံ *</label><input id="full_name" name="full_name" required maxlength="120" autocomplete="name"></div>' +
    '<div class="field"><label for="email">Email Address *</label><input id="email" name="email" type="email" required maxlength="200" autocomplete="email"></div>' +
    '<div class="field"><label for="phone">ဖုန်းနံပါတ် / Viber *</label><input id="phone" name="phone" required maxlength="50" autocomplete="tel"></div>' +
    '<div class="field"><label for="city">မြို့ / မြို့နယ်</label><input id="city" name="city" maxlength="120"></div>' +
    '<div class="field"><label for="occupation">အလုပ်အကိုင်</label><input id="occupation" name="occupation" maxlength="120"></div>' +
    '<div class="field"><label for="organization">အဖွဲ့အစည်း (ရှိပါက)</label><input id="organization" name="organization" maxlength="160"></div>' +
    '<div class="field"><label for="ai_experience">AI အသုံးပြုမှု အတွေ့အကြုံ *</label><select id="ai_experience" name="ai_experience" required><option value="">ရွေးချယ်ပါ</option><option value="Beginner">မသုံးဖူးသေးပါ</option><option value="Basic">အခြေခံအသုံးပြုဖူးပါသည်</option><option value="Regular">ပုံမှန်အသုံးပြုပါသည်</option><option value="Advanced">အဆင့်မြင့်အသုံးပြုပါသည်</option></select></div>' +
    '<div class="field"><label for="ai_tools">အသုံးပြုဖူးသည့် AI Tools (ရှိပါက)</label><input id="ai_tools" name="ai_tools" maxlength="500" placeholder="ဥပမာ - ChatGPT, Gemini, Copilot"></div>' +
    '<div class="field full"><label for="learning_goal">ဒီသင်တန်းမှ ဘာတွေသင်ယူလိုပါသလဲ။ *</label><textarea id="learning_goal" name="learning_goal" required maxlength="1200"></textarea></div>' +
    '<div class="field full"><label>စာရင်းပေးသွင်းမှု အမျိုးအစား *</label><div class="choices"><div class="choice"><label><input type="radio" name="registration_type" value="early_bird" required> Early Bird — 25,000 MMK</label></div><div class="choice"><label><input type="radio" name="registration_type" value="standard"> Standard — 35,000 MMK</label></div><div class="choice"><label><input type="radio" name="registration_type" value="group"> Group (5+) — 30,000 MMK / person</label></div><div class="choice"><label><input type="radio" name="registration_type" value="scholarship"> Youth Scholarship — Free (လျှောက်ထားရန်)</label></div></div><p class="hint">Group Registration အတွက် အဖွဲ့အမည်နှင့် အဖွဲ့ဝင်ဦးရေကို ဖြည့်ပါ။ Group အတွက် ကိုယ်စားလှယ်တစ်ဦးက Form တစ်စောင်သာ ပေးပို့ပါ။ အဖွဲ့ဝင်စာရင်းကို SoeK Hub မှ နောက်ပိုင်းတွင် တောင်းခံပါမည်။ Scholarship သည် လျှောက်ထားခြင်းသာဖြစ်ပြီး အတည်ပြုချက်ကို သီးခြားပေးပါမည်။</p></div>' +
    '<div class="field"><label for="group_name">Group အမည် (Group Registration အတွက်)</label><input id="group_name" name="group_name" maxlength="160"></div><div class="field"><label for="group_size">Group အဖွဲ့ဝင်ဦးရေ</label><input id="group_size" name="group_size" type="number" min="5" max="25" value="5"></div>' +
    '<div class="field full"><label style="display:flex;gap:10px;align-items:flex-start;font-weight:500"><input type="checkbox" name="consent_privacy" value="yes" required style="width:auto;margin-top:6px"> ကျွန်ုပ်၏ အချက်အလက်များကို သင်တန်းစာရင်း၊ ဆက်သွယ်ရေးနှင့် သင်တန်းစီမံခန့်ခွဲမှုအတွက်သာ အသုံးပြုရန် သဘောတူပါသည်။ *</label></div></div>' +
    '<div class="notice">Password၊ ဘဏ်အကောင့်အချက်အလက်၊ မှတ်ပုံတင်နံပါတ် သို့မဟုတ် အခြားအရေးကြီးသော ကိုယ်ရေးအချက်အလက်များကို ဤ Form တွင် မထည့်ပါနှင့်။</div><button class="btn" type="submit">Registration Submit လုပ်မည်</button></form></section>';
  return page("Course Registration", body);
}
function successPage(code, type, fee) {
  const message = type === "scholarship"
    ? "Scholarship လျှောက်လွှာကို စိစစ်ပြီး ပြန်လည်ဆက်သွယ်ပေးပါမည်။"
    : "မှတ်တမ်းတင်ထားသော သင်တန်းကြေး — " + fee.toLocaleString("en-US") + " MMK။ ငွေပေးချေမှု လမ်းညွှန်ချက်နှင့် အတည်ပြုချက်အတွက် SoeK Hub မှ ဆက်သွယ်ပေးပါမည်။";
  return page("Registration Received", '<section class="panel"><span class="eyebrow">Registration Received</span><h1>စာရင်းပေးသွင်းမှု လက်ခံရရှိပါပြီ။</h1><p>ကျေးဇူးတင်ပါတယ်။ SoeK Hub Cohort 01 အတွက် သင့်စာရင်းကို လက်ခံရရှိထားပါတယ်။</p><div class="notice"><strong>Registration ID: ' + esc(code) + '</strong><br>' + message + '</div><p>သင်တန်းရက်များ: 17, 19, 21, 24, 26, 28 January 2027<br>အချိန်: ည 7:00–9:00 (Myanmar Time)<br>Zoom Live Only · Recording မပေးပါ</p><p><a href="/courses/ai-digital-safety">Course Information သို့ ပြန်သွားရန်</a></p></section>');
}
function adminPage(rows) {
  const body = '<section class="panel"><span class="eyebrow">Private Admin</span><h1>Course Registration Management</h1><p>နောက်ဆုံးစာရင်းပေးသွင်းမှုများ။ ဤစာမျက်နှာကို Admin အတွက်သာ အသုံးပြုပါ။</p><div class="table-wrap"><table><thead><tr><th>ID</th><th>Name</th><th>Phone</th><th>Email</th><th>Type</th><th>Group</th><th>Size</th><th>Occupation</th><th>Organization</th><th>AI Level</th><th>Learning Goal</th><th>Fee</th><th>Payment</th><th>Status</th><th>Update</th></tr></thead><tbody>' +
    rows.map(function(r) {
      return '<tr><td>' + esc(r.registration_code) + '</td><td>' + esc(r.full_name) + '</td><td>' + esc(r.phone) + '</td><td>' + esc(r.email) + '</td><td>' + esc(r.registration_type) + '</td><td>' + esc(r.group_name) + '</td><td>' + Number(r.group_size) + '</td><td>' + esc(r.occupation) + '</td><td>' + esc(r.organization) + '</td><td>' + esc(r.ai_experience) + '</td><td>' + esc(r.learning_goal) + '</td><td>' + Number(r.fee_amount).toLocaleString("en-US") + '</td><td>' + esc(r.payment_status) + '</td><td>' + esc(r.registration_status) + '</td><td><form class="admin-form" method="post" action="/course-admin/status"><input type="hidden" name="id" value="' + Number(r.id) + '"><select name="status">' + STATUSES.map(function(s) { return '<option value="' + esc(s) + '"' + (s === r.registration_status ? " selected" : "") + '>' + esc(s) + '</option>'; }).join("") + '</select><button class="btn" type="submit">Save</button></form></td></tr>';
    }).join("") + '</tbody></table></div><p class="small">စုစုပေါင်းပြသထားသော စာရင်း: ' + rows.length + '</p></section>';
  return page("Course Admin", body);
}

function installCourseRegistrationRoutes(app) {
  const limit = limiter();
  app.get("/courses/ai-digital-safety", function(req, res) {
    res.set("Cache-Control", "no-store").type("html").send(coursePage());
  });
  app.get("/register/ai-digital-safety", function(req, res) {
    res.set("Cache-Control", "no-store").set("X-Robots-Tag", "noindex, nofollow").type("html").send(registrationPage(""));
  });
  app.post("/register/ai-digital-safety", limit, async function(req, res) {
    const b = req.body || {};
    if (b.website) return res.status(400).type("html").send(registrationPage("Form ကို ပြန်လည်စစ်ဆေးပြီး ပေးပို့ပါ။"));
    const name = typeof b.full_name === "string" ? b.full_name.trim() : "";
    const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    const phone = typeof b.phone === "string" ? b.phone.trim() : "";
    const city = typeof b.city === "string" ? b.city.trim() : "";
    const occupation = typeof b.occupation === "string" ? b.occupation.trim() : "";
    const organization = typeof b.organization === "string" ? b.organization.trim() : "";
    const experience = typeof b.ai_experience === "string" ? b.ai_experience : "";
    const aiTools = typeof b.ai_tools === "string" ? b.ai_tools.trim() : "";
    const goal = typeof b.learning_goal === "string" ? b.learning_goal.trim() : "";
    const type = typeof b.registration_type === "string" ? b.registration_type : "";
    const groupName = typeof b.group_name === "string" ? b.group_name.trim() : "";
    const groupSize = Number.parseInt(b.group_size, 10) || 1;
    const valid = name.length >= 2 && name.length <= 120 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200 &&
      phone.length >= 5 && phone.length <= 50 &&
      city.length <= 120 && occupation.length <= 120 && organization.length <= 160 &&
      ["Beginner", "Basic", "Regular", "Advanced"].includes(experience) &&
      aiTools.length <= 500 && goal.length >= 5 && goal.length <= 1200 &&
      TYPES.includes(type) && b.consent_privacy === "yes" &&
      (type !== "group" || (groupName.length >= 2 && groupSize >= 5 && groupSize <= 25));
    if (!valid) return res.status(400).type("html").send(registrationPage("ဖြည့်သွင်းထားသော အချက်အလက်များကို ပြန်လည်စစ်ဆေးပါ။"));
    let client;
    try {
      const p = await db();
      client = await p.connect();
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock($1)", [20270117]);
      const duplicate = await client.query("SELECT 1 FROM course_registrations WHERE cohort=$1 AND lower(email)=lower($2)", [COHORT, email]);
      if (duplicate.rowCount) {
        await client.query("ROLLBACK");
        return res.status(409).type("html").send(registrationPage("ဤ Email ဖြင့် စာရင်းပေးသွင်းထားပြီးဖြစ်ပါသည်။ အကူအညီလိုပါက SoeK Hub ကို ဆက်သွယ်ပါ။"));
      }
      const count = await client.query("SELECT COALESCE(SUM(CASE WHEN registration_type='group' THEN group_size ELSE 1 END),0)::int AS n FROM course_registrations WHERE cohort=$1 AND registration_status NOT IN ('Cancelled','Scholarship Rejected')", [COHORT]);
      if (count.rows[0].n + (type === "group" ? groupSize : 1) > CAPACITY) {
        await client.query("ROLLBACK");
        return res.status(409).type("html").send(registrationPage("သင်တန်းသား ၂၅ ဦး ပြည့်သွားပါပြီ။ Waiting List အတွက် SoeK Hub ကို ဆက်သွယ်ပါ။"));
      }
      if (type === "scholarship") {
        const scholarship = await client.query("SELECT COUNT(*)::int AS n FROM course_registrations WHERE cohort=$1 AND registration_type='scholarship' AND registration_status NOT IN ('Cancelled','Scholarship Rejected')", [COHORT]);
        if (scholarship.rows[0].n >= 2) {
          await client.query("ROLLBACK");
          return res.status(409).type("html").send(registrationPage("Scholarship လျှောက်ထားမှု ၂ နေရာ ပြည့်သွားပါပြီ။"));
        }
      }
      const fee = type === "group" ? FEES.group * groupSize : FEES[type];
      if (type === "early_bird") {
        const early = await client.query("SELECT COUNT(*)::int AS n FROM course_registrations WHERE cohort=$1 AND registration_type='early_bird' AND registration_status <> 'Cancelled'", [COHORT]);
        if (early.rows[0].n >= EARLY_BIRD_LIMIT) {
          await client.query("ROLLBACK");
          return res.status(409).type("html").send(registrationPage("Early Bird နေရာ ၅ နေရာ ပြည့်သွားပါပြီ။ Standard Fee ကို ရွေးချယ်ပါ။"));
        }
      }
      const code = "SKH-C01-" + crypto.randomBytes(3).toString("hex").toUpperCase();
      const status = type === "scholarship" ? "Scholarship Review" : "Pending Payment";
      const payment = type === "scholarship" ? "Not Applicable" : "Pending";
      await client.query("INSERT INTO course_registrations (registration_code,cohort,full_name,email,phone,city,occupation,organization,ai_experience,ai_tools,learning_goal,registration_type,group_name,group_size,fee_amount,payment_status,registration_status,consent_privacy) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,TRUE)",
        [code, COHORT, name, email, phone, city, occupation, organization, experience, aiTools, goal, type, groupName, type === "group" ? groupSize : 1, fee, payment, status]);
      await client.query("COMMIT");
      if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD) {
        const smtp = nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: Number(process.env.SMTP_PORT || 587) === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } });
        smtp.sendMail({ from: process.env.SMTP_USER, to: process.env.ADMIN_EMAIL || "soekhubzone@gmail.com", subject: "SoeK Hub Cohort 01 registration: " + code,
          text: "New course registration\nID: " + code + "\nName: " + name + "\nEmail: " + email + "\nPhone: " + phone + "\nType: " + type + "\nFee: " + fee + " MMK\nStatus: " + status
        }).catch(function() { console.error("Course registration notification failed"); });
      }
      return res.status(201).type("html").send(successPage(code, type, fee));
    } catch (error) {
      if (client) await client.query("ROLLBACK").catch(function() {});
      console.error("Course registration failed:", error.code || error.name || "DatabaseError");
      return res.status(503).type("html").send(registrationPage("ယခုအချိန်တွင် စာရင်းပေးသွင်းမှုကို မဆောင်ရွက်နိုင်သေးပါ။ ခဏနောက် ပြန်ကြိုးစားပါ။"));
    } finally {
      if (client) client.release();
    }
  });
  app.get("/course-admin", adminAuth, async function(req, res) {
    try {
      const p = await db();
      const result = await p.query("SELECT id,registration_code,full_name,email,phone,registration_type,group_name,group_size,occupation,organization,ai_experience,learning_goal,fee_amount,payment_status,registration_status FROM course_registrations WHERE cohort=$1 ORDER BY created_at DESC LIMIT 200", [COHORT]);
      return res.set("Cache-Control", "no-store").set("X-Robots-Tag", "noindex, nofollow").type("html").send(adminPage(result.rows));
    } catch (error) {
      console.error("Course admin load failed:", error.code || error.name);
      return res.status(503).send("Database unavailable");
    }
  });
  app.post("/course-admin/status", adminAuth, async function(req, res) {
    const origin = req.get("origin");
    if (origin && origin !== "https://" + req.get("host") && origin !== "http://" + req.get("host")) return res.status(403).send("Invalid origin");
    const id = Number(req.body && req.body.id);
    const status = req.body && req.body.status;
    if (!Number.isSafeInteger(id) || id <= 0 || !STATUSES.includes(status)) return res.status(400).send("Invalid input");
    try {
      const p = await db();
      const payment = status === "Paid" || status === "Confirmed" ? "Paid" : status === "Scholarship Approved" ? "Not Applicable" : status === "Scholarship Rejected" ? "Not Paid" : null;
      if (payment) await p.query("UPDATE course_registrations SET registration_status=$1,payment_status=$2,updated_at=NOW() WHERE id=$3 AND cohort=$4", [status, payment, id, COHORT]);
      else await p.query("UPDATE course_registrations SET registration_status=$1,updated_at=NOW() WHERE id=$2 AND cohort=$3", [status, id, COHORT]);
      return res.redirect(303, "/course-admin");
    } catch (error) {
      console.error("Course status update failed:", error.code || error.name);
      return res.status(503).send("Update failed");
    }
  });
}
module.exports = { installCourseRegistrationRoutes };