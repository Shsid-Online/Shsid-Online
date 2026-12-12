const http = require("node:http");
const crypto = require("node:crypto");
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");
const tls = require("node:tls");
const instagramModules = Promise.all([import("./instagram-queue.mjs"), import("./instagram-auth.mjs")]);
const instagramStates = new Map();
const submissionVerification = import('../worker/submission-verification.mjs');

function instagramCredentials() {
  if (process.env.INSTAGRAM_ACCESS_TOKEN && process.env.INSTAGRAM_USER_ID) return { token: process.env.INSTAGRAM_ACCESS_TOKEN, userId: process.env.INSTAGRAM_USER_ID };
  const connection = store.data.instagramConnection;
  return connection?.expiresAt > Date.now() ? connection : null;
}

loadEnvFile(path.resolve(__dirname, "..", ".env"));

const { Store, hashPassword, verifyPassword, publicUser, id, now, tokenDigest } = require("./store");
const { privateBoardItem, uploadExtension } = require('./board-privacy.cjs');
const { blockedPostReason } = require('./post-spam.cjs');
const { canHidePosts, canReadPost, moderatorRouteAllowed } = require('./moderation.cjs');

const PORT = Number(process.env.PORT || 4174);
const HOST = process.env.HOST || "127.0.0.1";
const DATA_FILE = process.env.DATA_FILE || "./data/dev-db.json";
const SESSION_TTL_HOURS = Number(process.env.SESSION_TTL_HOURS || 168);
const EMAIL_VERIFICATION_TTL_MINUTES = Number(process.env.EMAIL_VERIFICATION_TTL_MINUTES || 15);
const EMAIL_VERIFICATION_MAX_ATTEMPTS = Number(process.env.EMAIL_VERIFICATION_MAX_ATTEMPTS || 5);
const EMAIL_TRANSPORT = process.env.EMAIL_TRANSPORT || (process.env.RESEND_API_KEY ? "resend" : (process.env.SMTP_HOST ? "smtp" : "log"));
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const EMAIL_FROM = process.env.EMAIL_FROM || "";
const EMAIL_REPLY_TO = process.env.EMAIL_REPLY_TO || "";
const SMTP_HOST = process.env.SMTP_HOST || "";
const SMTP_PORT = Number(process.env.SMTP_PORT || (process.env.SMTP_SECURE === "true" ? 465 : 587));
const SMTP_SECURE = process.env.SMTP_SECURE === "true" || SMTP_PORT === 465;
const SMTP_STARTTLS = process.env.SMTP_STARTTLS !== "false";
const SMTP_ALLOW_SELF_SIGNED = process.env.SMTP_ALLOW_SELF_SIGNED === "true";
const SMTP_USER = process.env.SMTP_USER || "";
const SMTP_PASS = process.env.SMTP_PASS || "";
const SMTP_FROM = process.env.SMTP_FROM || SMTP_USER || "no-reply@example.com";
const SMTP_FROM_NAME = process.env.SMTP_FROM_NAME || "SHSID Social";
const FACEBOOK_APP_ID = String(process.env.FACEBOOK_APP_ID || "").trim();
const FACEBOOK_APP_SECRET = String(process.env.FACEBOOK_APP_SECRET || "").trim();
const FACEBOOK_CONFIG_ID = String(process.env.FACEBOOK_CONFIG_ID || "").trim();
const FACEBOOK_REDIRECT_URI = String(process.env.FACEBOOK_REDIRECT_URI || "https://shsid.online/auth/facebook/callback").trim();
const MAX_JSON_BODY_BYTES = 1_000_000;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const UPLOAD_TTL_SECONDS = 10 * 60;
const ROOT = path.resolve(__dirname, "..");
const STATIC_ROOT = path.resolve(ROOT, "public");
const LOCAL_UPLOAD_ROOT = path.resolve(ROOT, "data", "uploads");
const UPLOAD_SIGNING_SECRET = String(process.env.UPLOAD_SIGNING_SECRET || "dev-local-upload-secret").trim();
const store = new Store(DATA_FILE);
store.load();

const RATE_LIMIT = { windowMs: 15 * 60 * 1000, maxAuthRequests: 20, maxOtpAttempts: 5 };
const rateLimitMap = new Map();
const DEFAULT_REPORT_MODERATOR_EMAILS = ["admin-2@shsid.online"];
const authStartEmailRateMap = new Map();
const loginFailureMap = new Map();
const AUTH_START_EMAIL_WINDOW_MS = 60 * 1000;
const AUTH_START_EMAIL_MAX = Number(process.env.AUTH_START_EMAIL_MAX || 4);
const LOGIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_FAIL_MAX = Number(process.env.LOGIN_FAIL_MAX || 6);
const LOGIN_FAIL_LOCK_MS = 20 * 60 * 1000;
const OTP_LENGTH = 6;
const MAX_TEXT_LEN = 10000;
const MAX_NAME_LEN = 100;
const MAX_TITLE_LEN = 200;
const MAX_REASON_LEN = 1000;
const MAX_CATEGORY_LEN = 50;
const AD_SLOTS = new Set(["top_banner", "feed_inline", "students_inline", "popup"]);
const REPORT_TARGET_TYPES = new Set(["post", "conversation", "comment", "user"]);
const REPORT_STATUSES = new Set(["pending", "dismissed", "actioned", "resolved"]);
const VERIFICATION_DECISIONS = new Set(["approve", "reject"]);
const PUBLIC_BOARD_USER_EMAIL = "board-guest@system.local";
const AUTPOST_JOB_ID = "board-synthetic-seed-v1";
const AUTPOST_MIN_DELAY_MINUTES = 60;
const AUTPOST_MAX_DELAY_MINUTES = 360;
const AUTPOST_CATEGORY = "school";
const AUTPOST_SEOUL_OFFSET_MINUTES = 9 * 60;
const AUTPOST_QUIET_START_HOUR = 3;
const AUTPOST_QUIET_END_HOUR = 8;
const AUTPOST_QUEUE = [
  "i want a bf so bad",
  "why is everyone getting into talking stages except me",
  "i think i still like my ex and its actually disgusting",
  "there r no cute guys in our grade be honest",
  "can ppl stop spreading rumors when they literally know nothing",
  "i hate when ppl purposely leave others out and act like they didnt do anything",
  "why do they text like they like u and then act blind in school",
  "some ppl here are weirdly proud of being mean",
  "i cant tell if they like me or if theyre just nice to everybody",
  "stop vagueposting abt ppl only u know",
  "i need new friends so bad",
  "some of yall need to learn how to shut up about other ppl",
  "who is dating who rn",
  "i used to think i was over it but every time i see them at school i start thinking abt everything again and its so stupid bc nothing even happened between us like actually nothing. we were never together never had a real thing never even talked that much but somehow i still care and i hate that my mood can still get ruined just by seeing them",
  "why do they text like they like u and then act blind in school",
  "i want a gf so bad",
  "some ppl here are too comfortable being nasty",
  "stop posting abt ppl only ur friend group knows",
  "i seriously need better friends",
  "i want someone to like me back immediately",
  "i think i still miss my ex which is humiliating",
  "i hate when ppl make someone feel left out on purpose",
  "why do they flirt in text and ignore u in person",
  "some ppl here act mean like its a flex",
  "i cant tell if theyre interested or just bored",
  "i need a new friend group so bad",
  "some of yall need to mind ur own business",
  "i want a relationship so bad",
  "i still think abt my ex and its annoying",
  "there r no cute ppl left im sorry",
  "why do they give mixed signals for no reason",
  "some ppl here love being mean too much",
  "stop vagueposting like just say it",
  "i need friends that are actually my friends",
  "whos secretly dating rn",
  "i want someone to obsess over me a little",
  "can people stop repeating things they heard once",
  "i hate when ppl exclude u in tiny ways and act like it doesnt count",
  "why do they text first and then act uninterested later",
  "some ppl here are mean and proud of it",
  "i cant tell if they smile at everyone like that",
  "i need to meet completely new ppl",
  "some of yall really dont know when to stop talking",
  "whos in a talking stage rn",
  "why is everyone either heartbroken or in love",
  "there r no ppl worth liking here",
  "who is everyones school crush rn",
  "i want a bf but only a good one",
  "why does everyone else get attention so easily",
  "i hate when ppl do mean shit and then call it a joke",
  "some ppl here are actually just rude",
  "i need new ppl in my life",
  "who is lowkey together rn",
  "some of yall talk abt other ppl like its ur job",
  "why is everybody in some almost thing except me",
  "stop being mysterious and just name names",
  "some ppl here are way too pleased with themselves",
  "i cant tell if theyre flirting or just weird",
  "why is everyone having lore except me",
  "can ppl stop acting messy and calling it fun",
  "i hate when ppl do hurtful things and play dumb after",
  "stop posting abt cryptic drama nobody asked for",
  "why do they show interest and then act random",
  "some ppl here are just fake nice",
  "some ppl here are mean in the most boring way",
  "who is everybody stalking rn",
  "some ppl here really love talking shit",
  "who has the messiest love life rn",
  "why do they make u feel special and then act like nothing happened"
];
const ALLOWED_UPLOAD_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "application/pdf"
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [key, ...valueParts] = trimmed.split("=");
    if (process.env[key]) continue;
    process.env[key] = valueParts.join("=").replace(/^["']|["']$/g, "");
  }
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".pdf": "application/pdf",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".json": "application/json; charset=utf-8"
};

const commonHeaders = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "x-xss-protection": "1; mode=block",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "access-control-allow-methods": "GET,HEAD,POST,PATCH,DELETE,OPTIONS",
  "access-control-allow-headers": "Content-Type,Authorization,Range,X-Board-Owner-Token,X-Submission-Token",
  "content-security-policy": "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; frame-src https://challenges.cloudflare.com; img-src 'self' data: https: blob:; media-src 'self' https: blob:; connect-src 'self' https://www.shsid.online https://shsid.online https://challenges.cloudflare.com; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; form-action 'self'"
};
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "https://www.shsid.online,https://shsid.online").split(",").map((o) => o.trim());
function getCorsOrigin(origin) {
  if (!origin) return null;
  return ALLOWED_ORIGINS.includes(origin) ? origin : null;
}
function getCommonHeaders(req, options = {}) {
  const allowOAuthFrame = options.allowOAuthFrame === true;
  const origin = getCorsOrigin(req.headers.origin);
  const headers = {
    ...commonHeaders,
    ...(origin ? { "access-control-allow-origin": origin, "access-control-allow-credentials": "true" } : {})
  };
  if (allowOAuthFrame) {
    delete headers["x-frame-options"];
    headers["content-security-policy"] = "default-src 'self' 'unsafe-inline'; base-uri 'self'; img-src 'self' data: https: blob:; media-src 'self' https: blob:; connect-src 'self' https://www.shsid.online https://shsid.online; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; form-action 'self'";
  }
  return {
    ...headers
  };
}
function send(res, status, payload, headers = {}, req = null, options = {}) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const h = req ? getCommonHeaders(req, options) : commonHeaders;
  res.writeHead(status, {
    ...h,
    "content-type": typeof payload === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...headers
  });
  res.end(body);
}

function sendJson(res, status, payload, req = null) {
  send(res, status, payload, {}, req);
}

function sendHtml(res, status, html, req = null, options = {}) {
  send(res, status, html, { "content-type": "text/html; charset=utf-8" }, req, options);
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return char;
    }
  });
}

function renderFacebookAuthPage(payload) {
  const safeJson = escapeHtml(JSON.stringify(payload, null, 2));
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Instagram connection</title>
  <style>
    :root { color-scheme: light; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: linear-gradient(180deg, #f6efe7 0%, #ffffff 100%);
      color: #1f2937;
      font-family: Georgia, "Times New Roman", serif;
    }
    main {
      width: min(720px, calc(100vw - 32px));
      background: rgba(255, 255, 255, 0.96);
      border: 1px solid #e5ddd3;
      border-radius: 20px;
      box-shadow: 0 24px 60px rgba(84, 57, 35, 0.12);
      padding: 28px;
    }
    h1 {
      margin: 0 0 12px;
      font-size: clamp(28px, 5vw, 42px);
      line-height: 1.05;
    }
    p {
      margin: 0 0 16px;
      font: 16px/1.6 ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #4b5563;
    }
    pre {
      margin: 0;
      padding: 16px;
      overflow: auto;
      border-radius: 14px;
      background: #f9f5ef;
      border: 1px solid #eadfce;
      font: 13px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #382d24;
      white-space: pre-wrap;
      word-break: break-word;
    }
  </style>
</head>
<body>
  <main>
    <h1>${payload.ok ? "Instagram connected" : "Instagram connection failed"}</h1>
    <p>${payload.ok ? "The login completed and the page data came back from Meta." : "The callback returned an error. The details are below so we can keep debugging without exposing the access token."}</p>
    <pre>${safeJson}</pre>
  </main>
</body>
</html>`;
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    let rejected = false;
    req.on("data", (chunk) => {
      if (rejected) return;
      body += chunk;
      if (Buffer.byteLength(body) > MAX_JSON_BODY_BYTES) {
        rejected = true;
        reject(new HttpError(413, "Request body too large"));
      }
    });
    req.on("end", () => {
      if (rejected) return;
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new HttpError(400, "Invalid JSON"));
      }
    });
    req.on("error", () => reject(new HttpError(400, "Request stream error")));
  });
}

function parseBinaryBody(req, maxBytes = MAX_UPLOAD_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let rejected = false;
    req.on("data", (chunk) => {
      if (rejected) return;
      total += chunk.length;
      if (total > maxBytes) {
        rejected = true;
        reject(new HttpError(413, "File too large. Max 25 MiB."));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (rejected) return;
      resolve(Buffer.concat(chunks));
    });
    req.on("error", () => reject(new HttpError(400, "Request stream error")));
  });
}

function checkRateLimit(ip, action) {
  const now = Date.now();
  const key = `${ip}:${action}`;
  const entry = rateLimitMap.get(key) || { count: 0, windowStart: now };
  if (now - entry.windowStart > RATE_LIMIT.windowMs) {
    rateLimitMap.set(key, { count: 1, windowStart: now });
    return true;
  }
  const max = action === "otp_attempt" ? RATE_LIMIT.maxOtpAttempts : RATE_LIMIT.maxAuthRequests;
  if (entry.count >= max) return false;
  rateLimitMap.set(key, { count: entry.count + 1, windowStart: entry.windowStart });
  return true;
}

function checkAuthStartEmailRateLimit(email) {
  const nowMs = Date.now();
  for (const [key, row] of authStartEmailRateMap.entries()) {
    if (nowMs - Number(row?.windowStart || 0) > AUTH_START_EMAIL_WINDOW_MS) authStartEmailRateMap.delete(key);
  }
  const key = String(email || "").trim().toLowerCase();
  const row = authStartEmailRateMap.get(key) || { count: 0, windowStart: nowMs };
  if (nowMs - Number(row.windowStart || 0) > AUTH_START_EMAIL_WINDOW_MS) {
    authStartEmailRateMap.set(key, { count: 1, windowStart: nowMs });
    return { limited: false, retryAfterSeconds: 0 };
  }
  row.count += 1;
  authStartEmailRateMap.set(key, row);
  if (row.count <= AUTH_START_EMAIL_MAX) return { limited: false, retryAfterSeconds: 0 };
  const retryAfterSeconds = Math.max(1, Math.ceil((AUTH_START_EMAIL_WINDOW_MS - (nowMs - row.windowStart)) / 1000));
  return { limited: true, retryAfterSeconds };
}

function loginFailureKey(ip, email) {
  return `${String(ip || "unknown").trim().toLowerCase()}|${String(email || "").trim().toLowerCase()}`;
}

function sweepLoginFailures(nowMs = Date.now()) {
  for (const [key, row] of loginFailureMap.entries()) {
    const windowStart = Number(row?.windowStart || 0);
    const lockedUntil = Number(row?.lockedUntil || 0);
    if (nowMs - windowStart > LOGIN_FAIL_WINDOW_MS && lockedUntil <= nowMs) loginFailureMap.delete(key);
  }
}

function getLoginFailureStatus(ip, email) {
  const nowMs = Date.now();
  sweepLoginFailures(nowMs);
  const key = loginFailureKey(ip, email);
  let row = loginFailureMap.get(key) || { failures: 0, windowStart: nowMs, lockedUntil: 0 };
  if (nowMs - Number(row.windowStart || 0) > LOGIN_FAIL_WINDOW_MS) {
    row = { failures: 0, windowStart: nowMs, lockedUntil: 0 };
    loginFailureMap.set(key, row);
  }
  if (Number(row.lockedUntil || 0) <= nowMs) return { locked: false, retryAfterSeconds: 0 };
  return { locked: true, retryAfterSeconds: Math.max(1, Math.ceil((Number(row.lockedUntil) - nowMs) / 1000)) };
}

function recordFailedLogin(ip, email) {
  const nowMs = Date.now();
  sweepLoginFailures(nowMs);
  const key = loginFailureKey(ip, email);
  let row = loginFailureMap.get(key) || { failures: 0, windowStart: nowMs, lockedUntil: 0 };
  if (nowMs - Number(row.windowStart || 0) > LOGIN_FAIL_WINDOW_MS) {
    row = { failures: 0, windowStart: nowMs, lockedUntil: 0 };
  }
  row.failures = Number(row.failures || 0) + 1;
  if (row.failures >= LOGIN_FAIL_MAX) {
    row.lockedUntil = nowMs + LOGIN_FAIL_LOCK_MS;
  }
  loginFailureMap.set(key, row);
}

function clearFailedLogin(ip, email) {
  loginFailureMap.delete(loginFailureKey(ip, email));
}

function getClientIp(req) {
  return req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress || "unknown";
}

function isEmailAddress(email) {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function normalizeExternalUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    const protocol = String(parsed.protocol || "").toLowerCase();
    if (protocol !== "http:" && protocol !== "https:") return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

function sanitizeFacebookPages(pages) {
  if (!Array.isArray(pages)) return [];
  return pages.map((page) => ({
    id: String(page?.id || ""),
    name: String(page?.name || ""),
    category: String(page?.category || ""),
    tasks: Array.isArray(page?.tasks) ? page.tasks.map((task) => String(task || "")) : []
  }));
}

function safeName(value) {
  return String(value || "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 160);
}

function signUploadToken(message) {
  return crypto.createHmac("sha256", UPLOAD_SIGNING_SECRET).update(message).digest("base64url");
}

function uploadTokenMatches(actual, expected) {
  const actualBuf = Buffer.from(String(actual || ""));
  const expectedBuf = Buffer.from(String(expected || ""));
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function uploadPathForKey(key) {
  const filePath = path.resolve(LOCAL_UPLOAD_ROOT, `.${String(key || "").startsWith("/") ? key : `/${String(key || "")}`}`);
  if (!filePath.startsWith(LOCAL_UPLOAD_ROOT)) throw new HttpError(400, "Invalid upload key");
  return filePath;
}

function normalizePostNumber(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!/^\d{4}$/.test(raw)) throw new HttpError(400, "Post number must be an unused 4-digit number");
  return Number(raw);
}

function normalizeAnonymousAccountNumber(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!/^\d{4}$/.test(raw)) throw new HttpError(400, "Anonymous number must be an unused 4-digit number");
  return Number(raw);
}

function usedPostNumbers() {
  return new Set((store.data.posts || [])
    .map((post) => Number(post.postNumber))
    .filter((value) => Number.isInteger(value)));
}

function createPostNumber(preferredNumber = null) {
  const used = usedPostNumbers();
  if (preferredNumber !== null) {
    if (used.has(preferredNumber)) throw new HttpError(409, "That post number is already used");
    return preferredNumber;
  }
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const candidate = crypto.randomInt(1000, 10000);
    if (!used.has(candidate)) return candidate;
  }
  throw new HttpError(500, "No unused post numbers are available");
}

function createRandomAdminAnonymousAccountNumber() {
  const used = new Set([
    ...(store.data.posts || []).map((post) => Number(post.adminAnonymousAccountNumber)),
    ...(store.data.posts || []).flatMap((post) => (post.comments || []).map((comment) => Number(comment.adminAnonymousAccountNumber)))
  ].filter((value) => Number.isInteger(value) && value >= 1000 && value <= 9999));
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const candidate = crypto.randomInt(1000, 10000);
    if (!used.has(candidate)) return candidate;
  }
  throw new HttpError(500, "No unused anonymous numbers are available");
}

function createAnonymousAccountNumber(preferredUserId = "") {
  const used = new Set((store.data.users || [])
    .filter((user) => user?.id !== preferredUserId)
    .map((user) => Number(user.anonymousAccountNumber))
    .filter((value) => Number.isInteger(value) && value >= 1000 && value <= 9999));
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const candidate = crypto.randomInt(1000, 10000);
    if (!used.has(candidate)) return candidate;
  }
  throw new HttpError(500, "No unused anonymous account numbers are available");
}

function ensureUnusedAnonymousAccountNumber(number) {
  const candidate = normalizeAnonymousAccountNumber(number);
  if (candidate === null) return null;
  const usedByUser = (store.data.users || []).some((user) => Number(user.anonymousAccountNumber) === candidate);
  const usedByGuest = (store.data.guestAliases || []).some((alias) => Number(alias.anonymousAccountNumber) === candidate);
  if (usedByUser || usedByGuest) throw new HttpError(409, "That anonymous number belongs to another user");
  return candidate;
}

function ensureAnonymousAccount(user) {
  if (!user) return null;
  const current = Number(user.anonymousAccountNumber);
  if (Number.isInteger(current) && current >= 1000 && current <= 9999) return current;
  user.anonymousAccountNumber = createAnonymousAccountNumber(user.id);
  user.updatedAt = now();
  return user.anonymousAccountNumber;
}

function anonymousAccountLabelForUserId(userId) {
  const user = store.findUserById(userId);
  const previous = Number(user?.anonymousAccountNumber);
  const number = ensureAnonymousAccount(user);
  if (user && (!Number.isInteger(previous) || previous < 1000 || previous > 9999)) store.save();
  return number ? `Anonymous ${number}` : "Anonymous";
}

function anonymousAccountLabelForOwnerDigest(ownerDigest, reservedNumbers = new Set()) {
  const digest = String(ownerDigest || "").trim();
  if (!digest) return "Anonymous";
  const seed = Number.parseInt(digest.slice(0, 12), 16);
  if (!Number.isFinite(seed)) return "Anonymous";
  for (let attempt = 0; attempt < 9000; attempt += 1) {
    const number = ((seed + attempt * 7919) % 9000) + 1000;
    if (!reservedNumbers.has(number)) return `Anonymous ${number}`;
  }
  return "Anonymous";
}

function ensureGuestAliasForOwnerDigest(ownerDigest) {
  const digest = String(ownerDigest || "").trim();
  if (!digest) return null;
  store.data.guestAliases ||= [];
  const existing = store.data.guestAliases.find((alias) => alias.ownerTokenDigest === digest);
  if (existing?.anonymousAccountNumber) return Number(existing.anonymousAccountNumber);
  const reservedNumbers = new Set([
    ...(store.data.users || []).map((user) => Number(user.anonymousAccountNumber)),
    ...(store.data.guestAliases || []).map((alias) => Number(alias.anonymousAccountNumber))
  ].filter((number) => Number.isInteger(number) && number >= 1000 && number <= 9999));
  const number = Number(anonymousAccountLabelForOwnerDigest(digest, reservedNumbers).replace(/\D/g, ""));
  if (Number.isInteger(number) && number >= 1000 && number <= 9999 && !reservedNumbers.has(number)) {
    store.data.guestAliases.push({ ownerTokenDigest: digest, anonymousAccountNumber: number, createdAt: now(), updatedAt: now() });
    store.save();
    return number;
  }
  return null;
}

function defaultAutopostQueueEntries(category = AUTPOST_CATEGORY) {
  const baseCategory = sanitizeCategory(category || AUTPOST_CATEGORY);
  return AUTPOST_QUEUE.map((text, index) => ({
    id: `apq_${index + 1}`,
    category: baseCategory,
    title: "",
    text: String(text || "").trim(),
    media: [],
    requestedAnonymousNumber: null,
    postedAt: null,
    postId: null,
    postNumber: null,
    anonymousNumber: null
  }));
}

function autopostEntriesFromJob(job) {
  return Array.isArray(job?.entries) ? job.entries.map((entry, index) => ({
    id: String(entry?.id || `apq_${index + 1}`),
    category: sanitizeCategory(entry?.category || job?.category || AUTPOST_CATEGORY),
    title: String(entry?.title || "").trim(),
    text: String(entry?.text || "").trim(),
    media: sanitizeMediaItems(entry?.media, 9),
    requestedAnonymousNumber: entry?.requestedAnonymousNumber == null || String(entry.requestedAnonymousNumber).trim() === "" ? null : Number(entry.requestedAnonymousNumber),
    postedAt: entry?.postedAt ? String(entry.postedAt) : null,
    postId: entry?.postId ? String(entry.postId) : null,
    postNumber: Number.isInteger(Number(entry?.postNumber)) ? Number(entry.postNumber) : null,
    anonymousNumber: Number.isInteger(Number(entry?.anonymousNumber)) ? Number(entry.anonymousNumber) : null
  })) : [];
}

function ensureAutopostJob() {
  if (store.data.autopostJob?.id === AUTPOST_JOB_ID) {
    const job = store.data.autopostJob;
    const entries = autopostEntriesFromJob(job);
    const pendingEntries = entries.filter((entry) => !entry.postedAt);
    if (pendingEntries.length !== entries.length || Number(job.nextIndex || 0) !== 0) {
      job.entries = pendingEntries;
      job.nextIndex = 0;
      job.active = pendingEntries.length ? Boolean(job.active) : false;
      job.nextPostAt = job.active ? String(job.nextPostAt || "") : "";
      job.finishedAt = pendingEntries.length ? "" : (job.finishedAt || now());
      job.updatedAt = now();
      store.save();
    }
    return job;
  }
  store.data.autopostJob = {
    id: AUTPOST_JOB_ID,
    category: AUTPOST_CATEGORY,
    entries: defaultAutopostQueueEntries(),
    nextIndex: 0,
    nextPostAt: "",
    ownerTokenDigest: tokenDigest(crypto.randomUUID() + crypto.randomUUID()),
    active: false,
    minDelayMinutes: AUTPOST_MIN_DELAY_MINUTES,
    maxDelayMinutes: AUTPOST_MAX_DELAY_MINUTES,
    lastPostId: "",
    createdAt: now(),
    updatedAt: now(),
    finishedAt: ""
  };
  store.save();
  return store.data.autopostJob;
}

function autopostJobView(job, nowMs = Date.now()) {
  const entries = autopostEntriesFromJob(job);
  const nextPostAt = String(job?.nextPostAt || "").trim();
  const countdownMs = nextPostAt ? Math.max(0, new Date(nextPostAt).getTime() - nowMs) : null;
  return {
    id: String(job?.id || AUTPOST_JOB_ID),
    category: String(job?.category || AUTPOST_CATEGORY),
    active: Boolean(job?.active),
    nextIndex: Number(job?.nextIndex || 0),
    nextPostAt,
    countdownMs,
    minDelayMinutes: Number(job?.minDelayMinutes || AUTPOST_MIN_DELAY_MINUTES),
    maxDelayMinutes: Number(job?.maxDelayMinutes || AUTPOST_MAX_DELAY_MINUTES),
    finishedAt: String(job?.finishedAt || ""),
    lastPostId: String(job?.lastPostId || ""),
    pendingCount: entries.filter((entry) => !entry.postedAt).length,
    postedCount: entries.filter((entry) => entry.postedAt).length,
    entries,
    defaultEntries: defaultAutopostQueueEntries(job?.category || AUTPOST_CATEGORY)
  };
}

function clampAutopostDelay(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(1, Math.min(7 * 24 * 60, Math.round(number)));
}

function randomDelayMs(minMinutes, maxMinutes) {
  const min = Math.max(1, Number(minMinutes || AUTPOST_MIN_DELAY_MINUTES));
  const max = Math.max(min, Number(maxMinutes || AUTPOST_MAX_DELAY_MINUTES));
  return (crypto.randomInt(min, max + 1)) * 60 * 1000;
}

function isAutopostQuietTime(timeMs) {
  const seoulHour = new Date(timeMs + AUTPOST_SEOUL_OFFSET_MINUTES * 60 * 1000).getUTCHours();
  return seoulHour >= AUTPOST_QUIET_START_HOUR && seoulHour < AUTPOST_QUIET_END_HOUR;
}

function nextAllowedAutopostTime(timeMs) {
  if (!isAutopostQuietTime(timeMs)) return timeMs;
  const seoulTime = new Date(timeMs + AUTPOST_SEOUL_OFFSET_MINUTES * 60 * 1000);
  seoulTime.setUTCHours(AUTPOST_QUIET_END_HOUR, 0, 0, 0);
  return seoulTime.getTime() - AUTPOST_SEOUL_OFFSET_MINUTES * 60 * 1000;
}

function scheduledAutopostTime(baseTimeMs, minMinutes, maxMinutes) {
  return nextAllowedAutopostTime(baseTimeMs + randomDelayMs(minMinutes, maxMinutes));
}

function sanitizeAutopostDraftEntries(entries) {
  return (Array.isArray(entries) ? entries : [])
    .map((entry, index) => ({
      id: String(entry?.id || `apq_${index + 1}`).trim() || `apq_${index + 1}`,
      category: sanitizeCategory(entry?.category || AUTPOST_CATEGORY),
      title: String(entry?.title || "").trim().slice(0, MAX_TITLE_LEN),
      text: String(entry?.text || "").trim().slice(0, MAX_TEXT_LEN),
      media: sanitizeMediaItems(entry?.media, 9),
      requestedAnonymousNumber: ensureUnusedAnonymousAccountNumber(entry?.requestedAnonymousNumber),
      postedAt: entry?.postedAt ? String(entry.postedAt) : null,
      postId: entry?.postId ? String(entry.postId) : null,
      postNumber: Number.isInteger(Number(entry?.postNumber)) ? Number(entry.postNumber) : null,
      anonymousNumber: Number.isInteger(Number(entry?.anonymousNumber)) ? Number(entry.anonymousNumber) : null
    }));
}

function saveAutopostJobFromBody(job, body) {
  const pendingIds = new Set(autopostEntriesFromJob(job).filter((entry) => !entry.postedAt).map((entry) => entry.id));
  const pendingEntries = sanitizeAutopostDraftEntries(body.entries).filter((entry) => (
    !entry.postedAt && (pendingIds.has(entry.id) || entry.id.startsWith("apq_local_"))
  )).map((entry, index) => ({
    id: entry.id || `apq_pending_${index + 1}`,
    category: entry.category,
    title: entry.title,
    text: entry.text,
    media: entry.media,
    requestedAnonymousNumber: entry.requestedAnonymousNumber,
    postedAt: null,
    postId: null,
    postNumber: null,
    anonymousNumber: null
  }));
  job.entries = pendingEntries;
  job.category = sanitizeCategory(body.category || job.category || AUTPOST_CATEGORY);
  job.minDelayMinutes = clampAutopostDelay(body.minDelayMinutes, AUTPOST_MIN_DELAY_MINUTES);
  job.maxDelayMinutes = Math.max(job.minDelayMinutes, clampAutopostDelay(body.maxDelayMinutes, AUTPOST_MAX_DELAY_MINUTES));
  job.nextIndex = 0;
  job.finishedAt = pendingEntries.length ? "" : (job.finishedAt || now());
  job.active = pendingEntries.length ? Boolean(job.active) : false;
  job.nextPostAt = job.active
    ? (String(job.nextPostAt || "").trim() || new Date(scheduledAutopostTime(Date.now(), job.minDelayMinutes, job.maxDelayMinutes)).toISOString())
    : "";
  job.updatedAt = now();
  store.save();
  return job;
}

function startAutopostJob(job) {
  job.nextIndex = 0;
  job.active = autopostEntriesFromJob(job).length > 0;
  job.finishedAt = job.active ? "" : (job.finishedAt || now());
  job.nextPostAt = job.active ? new Date(scheduledAutopostTime(Date.now(), job.minDelayMinutes, job.maxDelayMinutes)).toISOString() : "";
  job.updatedAt = now();
  store.save();
  return job;
}

function pauseAutopostJob(job) {
  job.active = false;
  job.nextPostAt = "";
  job.updatedAt = now();
  store.save();
  return job;
}

function resetAutopostJob(job) {
  job.entries = autopostEntriesFromJob(job).map((entry, index) => ({
    id: entry.id || `apq_${index + 1}`,
    category: entry.category,
    title: entry.title,
    text: entry.text,
    media: entry.media,
    requestedAnonymousNumber: entry.requestedAnonymousNumber,
    postedAt: null,
    postId: null,
    postNumber: null,
    anonymousNumber: null
  }));
  job.nextIndex = 0;
  job.active = false;
  job.nextPostAt = "";
  job.lastPostId = "";
  job.finishedAt = "";
  job.updatedAt = now();
  store.save();
  return job;
}

function tickAutopostJob() {
  const job = ensureAutopostJob();
  if (!job.active || job.finishedAt) return;
  if (isAutopostQuietTime(Date.now())) {
    job.nextPostAt = new Date(nextAllowedAutopostTime(Date.now())).toISOString();
    job.updatedAt = now();
    store.save();
    return;
  }
  const entries = autopostEntriesFromJob(job);
  if (!entries.length) {
    job.active = false;
    job.finishedAt = now();
    job.nextPostAt = "";
    job.updatedAt = now();
    store.save();
    return;
  }
  const dueAt = new Date(job.nextPostAt || "").getTime();
  if (!Number.isFinite(dueAt) || dueAt > Date.now()) return;
  const entry = entries[0];
  if (!entry?.title && !entry?.text && !(entry?.media || []).length) {
    entries.shift();
    job.nextIndex = 0;
    job.nextPostAt = entries.length ? new Date(scheduledAutopostTime(Date.now(), job.minDelayMinutes, job.maxDelayMinutes)).toISOString() : "";
    job.active = entries.length > 0;
    job.finishedAt = job.active ? "" : now();
    job.updatedAt = now();
    job.entries = entries;
    store.save();
    return;
  }
  const actorId = getBoardActorId();
  const actor = store.findUserById(actorId);
  if (!actorId || !actor) return;
  const adminAnonymousNumber = entry.requestedAnonymousNumber || createRandomAdminAnonymousAccountNumber();
  const post = {
    id: id("pst"),
    authorId: actorId,
    title: entry.title || "",
    postNumber: createPostNumber(),
    anonymous: true,
    anonymousLabel: `Anonymous ${adminAnonymousNumber}`,
    adminAnonymousAccountNumber: adminAnonymousNumber,
    ownerTokenDigest: job.ownerTokenDigest,
    canDelete: true,
    category: sanitizeCategory(entry.category || job.category),
    text: entry.text,
    media: sanitizeMediaItems(entry.media, 9),
    quoteRef: null,
    likes: [],
    hearts: [],
    savedBy: [],
    comments: [],
    sticky: false,
    createdAt: now(),
    deletedAt: null
  };
  store.data.posts.unshift(post);
  entries.shift();
  job.entries = entries;
  job.nextIndex = 0;
  job.lastPostId = post.id;
  job.active = entries.length > 0;
  job.nextPostAt = job.active ? new Date(scheduledAutopostTime(Date.now(), job.minDelayMinutes, job.maxDelayMinutes)).toISOString() : "";
  job.finishedAt = job.active ? "" : now();
  job.updatedAt = now();
  store.audit(actor.id, "autopost_created", { autopostJobId: job.id, postId: post.id, postNumber: post.postNumber, category: post.category });
  store.save();
}

function boardViewContext() {
  const guestAliases = new Map((store.data.guestAliases || [])
    .map((alias) => [String(alias.ownerTokenDigest || ""), Number(alias.anonymousAccountNumber)]));
  const reservedAnonymousNumbers = new Set([
    ...(store.data.users || []).map((user) => Number(user.anonymousAccountNumber)),
    ...(store.data.guestAliases || []).map((alias) => Number(alias.anonymousAccountNumber))
  ]
    .filter((number) => Number.isInteger(number) && number >= 1000 && number <= 9999));
  return {
    boardActorId: getBoardActorId() || "",
    guestAliases,
    reservedAnonymousNumbers
  };
}

function anonymousAccountLabelForBoardItem(item, viewContext = null) {
  if (!item?.anonymous) return null;
  const adminNumber = Number(item.adminAnonymousAccountNumber);
  if (Number.isInteger(adminNumber) && adminNumber >= 1000 && adminNumber <= 9999) return `Anonymous ${adminNumber}`;
  const context = viewContext || boardViewContext();
  if (context.boardActorId && item.authorId === context.boardActorId && item.ownerTokenDigest) {
    let number = context.guestAliases?.get(item.ownerTokenDigest);
    if (!number) {
      number = ensureGuestAliasForOwnerDigest(item.ownerTokenDigest);
      if (number && context.guestAliases) context.guestAliases.set(item.ownerTokenDigest, number);
      if (number) context.reservedAnonymousNumbers?.add(number);
    }
    return number ? `Anonymous ${number}` : anonymousAccountLabelForOwnerDigest(item.ownerTokenDigest, context.reservedAnonymousNumbers);
  }
  return anonymousAccountLabelForUserId(item.authorId);
}

function boardOwnerDigest(req) {
  const raw = String(req.headers["x-board-owner-token"] || "").trim();
  if (raw === `autopost:${AUTPOST_JOB_ID}`) return '';
  return raw ? tokenDigest(raw) : "";
}

function canDeleteBoardItem(user, item, ownerDigest = "") {
  if (!item) return false;
  if (user?.role === 'moderator') return false;
  if (user?.role === "admin") return true;
  if (user?.id && item.authorId === user.id) return true;
  return Boolean(ownerDigest && item.ownerTokenDigest === ownerDigest);
}

function withoutOwnerTokenDigest(item) {
  if (!item || typeof item !== "object") return item;
  const { ownerTokenDigest, ...safe } = item;
  return safe;
}

function sanitizeCategory(value) {
  const category = String(value || "school").trim().toLowerCase().slice(0, MAX_CATEGORY_LEN);
  return category || "school";
}

const BOARD_SLUGS = {
  school: "/campus/",
  academic: "/study/",
  lifestyle: "/teacher/",
  gaming: "/club/",
  shitpost: "/random/",
  spam: "/spam/"
};

function boardSlugForCategory(category) {
  const key = String(category || "").trim().toLowerCase();
  return BOARD_SLUGS[key] || `/${key || "board"}/`;
}

function notificationPostLabel(post) {
  const number = Number(post?.postNumber ?? post?.post_number);
  const title = String(post?.title || "Untitled thread").trim().replace(/\s+/g, " ").slice(0, 80) || "Untitled thread";
  const prefix = Number.isInteger(number) && number > 0 ? `No.${number}` : boardSlugForCategory(post?.category);
  return `${prefix} "${title}"`;
}

function sanitizeMediaItems(value, limit = 20) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).map((item) => ({
    url: normalizeExternalUrl(String(item?.url || "").trim().slice(0, 1000)),
    type: String(item?.type || "application/octet-stream").trim().slice(0, 120),
    name: String(item?.name || "").trim().slice(0, 260)
  })).filter((item) => item.url);
}

function hasTooManyMediaItems(value, limit) {
  return Array.isArray(value) && value.length > limit;
}

function sanitizeQuoteRef(value) {
  if (!value || typeof value !== "object") return null;
  const postId = String(value.postId || "").trim();
  if (!postId) return null;
  const targetPost = store.data.posts.find((post) => post.id === postId && canReadPost(post, null));
  if (!targetPost) return null;
  const boardSlug = `/${String(targetPost.category || "board").trim().toLowerCase() || "board"}/`;
  const number = Number(targetPost.postNumber);
  const label = `${boardSlug}${anonymousAccountLabelForBoardItem(targetPost) || "User"}${Number.isInteger(number) ? `/No.${number}` : ""}`;
  const excerptSource = targetPost.text || targetPost.title || targetPost.media?.[0]?.name;
  const excerpt = String(excerptSource || "").trim().replace(/\s+/g, " ").slice(0, 180);
  return { type: "post", postId, label, excerpt };
}

function getBoardActorId() {
  const guest = store.findUserByEmail(PUBLIC_BOARD_USER_EMAIL);
  return guest?.id || null;
}

function createVerificationCode() {
  const bytes = crypto.randomBytes(5);
  const num = bytes.readUInt32BE(0) % 10 ** OTP_LENGTH;
  return String(num).padStart(OTP_LENGTH, "0");
}

function verificationCodeDigest(code) {
  return crypto.createHash("sha256").update(String(code)).digest("hex");
}

function createLineReader(socket) {
  let buffer = "";
  const queue = [];
  const waiters = [];
  let closed = false;
  let failure = null;

  function flush() {
    while (queue.length && waiters.length) {
      waiters.shift().resolve(queue.shift());
    }
    if ((closed || failure) && waiters.length) {
      const error = failure || new Error("SMTP connection closed");
      while (waiters.length) waiters.shift().reject(error);
    }
  }

  socket.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    let index;
    while ((index = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, index).replace(/\r$/, "");
      buffer = buffer.slice(index + 1);
      queue.push(line);
    }
    flush();
  });
  socket.on("end", () => {
    closed = true;
    flush();
  });
  socket.on("close", () => {
    closed = true;
    flush();
  });
  socket.on("error", (error) => {
    failure = error;
    flush();
  });

  return {
    nextLine() {
      if (queue.length) return Promise.resolve(queue.shift());
      if (failure) return Promise.reject(failure);
      if (closed) return Promise.reject(new Error("SMTP connection closed"));
      return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
    }
  };
}

function readSmtpReply(reader) {
  return new Promise(async (resolve, reject) => {
    try {
      const lines = [];
      let code = null;
      while (true) {
        const line = await reader.nextLine();
        lines.push(line);
        const match = /^(\d{3})([ -])/.exec(line);
        if (match) {
          code = match[1];
          if (match[2] === " ") break;
        } else if (lines.length === 1) {
          break;
        }
      }
      resolve({ code, lines });
    } catch (error) {
      reject(error);
    }
  });
}

async function writeSmtpLine(socket, line) {
  socket.write(`${line}\r\n`);
}

async function sendSmtpCommand(socket, reader, line) {
  await writeSmtpLine(socket, line);
  return readSmtpReply(reader);
}

function parseSmtpExtensions(lines) {
  const extensions = new Set();
  for (const line of lines.slice(1)) {
    const match = /^\d{3}[ -](.+)$/.exec(line);
    if (!match) continue;
    const token = match[1].split(/\s+/)[0];
    if (token) extensions.add(token.toUpperCase());
  }
  return extensions;
}

function formatMessageId() {
  return `${crypto.randomUUID()}@${osHostname()}`;
}

function osHostname() {
  return process.env.HOSTNAME || "localhost";
}

function formatEmailMessage({ fromName, from, to, subject, text, html }) {
  const safeSubject = String(subject).replace(/[\r\n]+/g, " ").trim();
  const safeText = String(text || "").replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
  const headers = [
    `From: "${fromName}" <${from}>`,
    `To: <${to}>`,
    `Subject: ${safeSubject}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${formatMessageId()}>`,
    "MIME-Version: 1.0"
  ];
  if (html) {
    const boundary = `boundary_${crypto.randomUUID().replaceAll("-", "")}`;
    headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    return [
      ...headers,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="utf-8"',
      "",
      safeText,
      `--${boundary}`,
      'Content-Type: text/html; charset="utf-8"',
      "",
      html,
      `--${boundary}--`,
      ""
    ].join("\r\n");
  }
  headers.push('Content-Type: text/plain; charset="utf-8"');
  return [...headers, "", safeText, ""].join("\r\n");
}

async function connectSmtp() {
  if (!SMTP_HOST) throw new Error("SMTP_HOST is not configured");
  const socket = SMTP_SECURE
    ? tls.connect({
        host: SMTP_HOST,
        port: SMTP_PORT,
        servername: SMTP_HOST,
        rejectUnauthorized: !SMTP_ALLOW_SELF_SIGNED
      })
    : net.connect({ host: SMTP_HOST, port: SMTP_PORT });
  await new Promise((resolve, reject) => {
    socket.once(SMTP_SECURE ? "secureConnect" : "connect", resolve);
    socket.once("error", reject);
  });
  socket.setEncoding("utf8");
  return socket;
}

async function upgradeToTls(socket) {
  const secureSocket = tls.connect({
    socket,
    servername: SMTP_HOST,
    rejectUnauthorized: !SMTP_ALLOW_SELF_SIGNED
  });
  await new Promise((resolve, reject) => {
    secureSocket.once("secureConnect", resolve);
    secureSocket.once("error", reject);
  });
  secureSocket.setEncoding("utf8");
  return secureSocket;
}

async function authenticateSmtp(socket, reader) {
  if (!SMTP_USER) return { socket, reader };

  let reply = await sendSmtpCommand(socket, reader, `AUTH PLAIN ${Buffer.from(`\0${SMTP_USER}\0${SMTP_PASS}`).toString("base64")}`);
  if (String(reply.code).startsWith("2")) return { socket, reader };

  reply = await sendSmtpCommand(socket, reader, "AUTH LOGIN");
  if (reply.code !== "334") throw new Error(`SMTP AUTH LOGIN rejected: ${reply.lines.join(" | ")}`);

  reply = await sendSmtpCommand(socket, reader, Buffer.from(SMTP_USER).toString("base64"));
  if (reply.code !== "334") throw new Error(`SMTP username rejected: ${reply.lines.join(" | ")}`);

  reply = await sendSmtpCommand(socket, reader, Buffer.from(SMTP_PASS).toString("base64"));
  if (!String(reply.code).startsWith("2")) throw new Error(`SMTP password rejected: ${reply.lines.join(" | ")}`);

  return { socket, reader };
}

async function sendVerificationEmail({ to, code }) {
  const subject = "Your SHSID Social verification code";
  const text = `Your verification code is ${code}.\n\nIt expires in ${EMAIL_VERIFICATION_TTL_MINUTES} minutes.\nIf you did not request this, you can ignore this email.`;
  const html = `<p>Your verification code is <strong>${code}</strong>.</p><p>It expires in ${EMAIL_VERIFICATION_TTL_MINUTES} minutes.</p><p>If you did not request this, you can ignore this email.</p>`;

  if (EMAIL_TRANSPORT === "resend") {
    if (!RESEND_API_KEY) throw new Error("RESEND_API_KEY is not configured");
    if (!EMAIL_FROM) throw new Error("EMAIL_FROM is not configured");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${RESEND_API_KEY}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        from: EMAIL_FROM,
        to: [to],
        subject,
        text,
        html,
        ...(EMAIL_REPLY_TO ? { reply_to: EMAIL_REPLY_TO } : {})
      })
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Resend request failed (${response.status}): ${detail}`);
    }
    return { transport: "resend" };
  }

  if (EMAIL_TRANSPORT === "log" || !SMTP_HOST) {
    if (process.env.NODE_ENV === 'production') throw new Error('Email provider is not configured');
    console.log(`[email:${EMAIL_TRANSPORT}] to=${to} code=${code}`);
    return { transport: "log" };
  }

  let socket = await connectSmtp();
  let reader = createLineReader(socket);
  let reply = await readSmtpReply(reader);
  if (!String(reply.code).startsWith("2")) throw new Error(`SMTP greeting failed: ${reply.lines.join(" | ")}`);

  reply = await sendSmtpCommand(socket, reader, `EHLO ${osHostname()}`);
  if (!String(reply.code).startsWith("2")) throw new Error(`SMTP EHLO failed: ${reply.lines.join(" | ")}`);

  const extensions = parseSmtpExtensions(reply.lines);
  if (!SMTP_SECURE && SMTP_STARTTLS && extensions.has("STARTTLS")) {
    reply = await sendSmtpCommand(socket, reader, "STARTTLS");
    if (reply.code !== "220") throw new Error(`SMTP STARTTLS failed: ${reply.lines.join(" | ")}`);
    socket = await upgradeToTls(socket);
    reader = createLineReader(socket);
    reply = await sendSmtpCommand(socket, reader, `EHLO ${osHostname()}`);
    if (!String(reply.code).startsWith("2")) throw new Error(`SMTP EHLO after STARTTLS failed: ${reply.lines.join(" | ")}`);
  }

  const auth = await authenticateSmtp(socket, reader);
  socket = auth.socket;
  reader = auth.reader;

  reply = await sendSmtpCommand(socket, reader, `MAIL FROM:<${SMTP_FROM}>`);
  if (!String(reply.code).startsWith("2")) throw new Error(`SMTP MAIL FROM failed: ${reply.lines.join(" | ")}`);

  reply = await sendSmtpCommand(socket, reader, `RCPT TO:<${to}>`);
  if (!String(reply.code).startsWith("2")) throw new Error(`SMTP RCPT TO failed: ${reply.lines.join(" | ")}`);

  reply = await sendSmtpCommand(socket, reader, "DATA");
  if (reply.code !== "354") throw new Error(`SMTP DATA failed: ${reply.lines.join(" | ")}`);

  const body = formatEmailMessage({
    fromName: SMTP_FROM_NAME,
    from: SMTP_FROM,
    to,
    subject,
    text,
    html
  }).replace(/\r\n\./g, "\r\n..");
  await writeSmtpLine(socket, body.replace(/\r\n$/, ""));
  await writeSmtpLine(socket, ".");
  reply = await readSmtpReply(reader);
  if (!String(reply.code).startsWith("2")) throw new Error(`SMTP message rejected: ${reply.lines.join(" | ")}`);

  try {
    await sendSmtpCommand(socket, reader, "QUIT");
  } finally {
    socket.end();
  }

  return { transport: "smtp" };
}

async function issueVerificationEmail(user) {
  const code = createVerificationCode();
  const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_TTL_MINUTES * 60 * 1000).toISOString();
  user.emailVerification = {
    codeHash: verificationCodeDigest(code),
    expiresAt,
    attempts: 0,
    updatedAt: now()
  };
  user.updatedAt = now();
  store.audit(user.id, "email_otp_requested", { email: user.email, transport: EMAIL_TRANSPORT });
  store.save();

  const result = await sendVerificationEmail({ to: user.email, code });
  return { ...result, code };
}

function getAuthUser(req) {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) return null;
  const user = store.findUserByToken(token);
  return user?.email?.toLowerCase() === 'admin-2@shsid.online' ? null : user;
}

function requireAuth(req, res) {
  const user = getAuthUser(req);
  if (!user) {
    sendJson(res, 401, { error: "Authentication required" });
    return null;
  }
  if (user.status === "banned") {
    sendJson(res, 403, { error: "Account banned" });
    return null;
  }
  return user;
}

function requireAdmin(req, res) {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (user.role !== "admin") {
    sendJson(res, 403, { error: "Admin access required" });
    return null;
  }
  return user;
}

function moderatorEmails() {
  const raw = String(process.env.MODERATOR_EMAILS || "").trim().toLowerCase();
  const list = raw
    ? raw.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean)
    : DEFAULT_REPORT_MODERATOR_EMAILS;
  return new Set(list);
}

function canViewFlaggedReports(user) {
  if (!user) return false;
  if (user.role === "admin") return true;
  const email = String(user.email || "").trim().toLowerCase();
  return moderatorEmails().has(email);
}

function appendReportNote(existing, next) {
  const prev = String(existing || "").trim();
  const add = String(next || "").trim();
  if (!add) return prev;
  return prev ? `${prev}\n${add}` : add;
}

function reportHasNote(existing, needle) {
  const text = String(existing || "");
  return Boolean(needle) && text.includes(needle);
}

function reportTypeOf(report) {
  return String(report?.targetType || report?.target_type || report?.type || "").trim().toLowerCase();
}

function reportTargetIdOf(report) {
  return String(report?.targetId || report?.target_id || "").trim();
}

function hasReviewableVerificationSubmission(user) {
  const englishName = String(user?.englishName || "").trim();
  const grade = Number(user?.grade);
  const classNo = Number(user?.classNo);
  const verificationVideo = String(user?.verificationVideo || "").trim();
  if (!englishName) return false;
  if (!Number.isInteger(grade) || grade < 1 || grade > 12) return false;
  if (!Number.isInteger(classNo) || classNo < 1 || classNo > 13) return false;
  if (!verificationVideo || verificationVideo === "pending-upload") return false;
  return true;
}

function hasCompletedStudentProfile(user) {
  const englishName = String(user?.englishName || "").trim();
  const grade = Number(user?.grade);
  const classNo = Number(user?.classNo);
  if (!englishName) return false;
  if (!Number.isInteger(grade) || grade < 1 || grade > 12) return false;
  if (!Number.isInteger(classNo) || classNo < 1 || classNo > 13) return false;
  return true;
}

function normalizeUsername(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME_LEN);
}

function usernameKey(value) {
  return normalizeUsername(value).toLowerCase();
}

function isReservedStudentUsername(value) {
  const key = usernameKey(value);
  if (!key) return false;
  if (/^anonymous(?:\s*\d{4})?$/.test(key)) return true;
  if (key.includes("admin") || key.includes("moderator")) return true;
  if (/(^|\s)mod(\s|$)/.test(key)) return true;
  return new Set(["system", "guest", "board guest", "shsid", "shsid online"]).has(key);
}

function usernameTakenByAnotherUser(username, userId) {
  const key = usernameKey(username);
  return store.data.users.find((item) => (
    item.id !== userId && usernameKey(item.englishName) === key
  ));
}

function validateStudentUsername(username, user) {
  if (!username) return "Please choose a username";
  if (user?.role !== "admin" && isReservedStudentUsername(username)) return "Please choose a username that is different from admin or system labels";
  if (usernameTakenByAnotherUser(username, user?.id)) return "That username is already taken";
  return "";
}

function hasAnonymousFeatureAccess(user) {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.status !== "verified") return false;
  const verificationVideo = String(user.verificationVideo || "").trim();
  return Boolean(verificationVideo && verificationVideo !== "pending-upload");
}

function buildFollowIndexes() {
  const followingByUser = new Map();
  const followersByUser = new Map();
  for (const row of store.data.follows || []) {
    if (!row?.followerId || !row?.followingId) continue;
    if (!followingByUser.has(row.followerId)) followingByUser.set(row.followerId, []);
    if (!followersByUser.has(row.followingId)) followersByUser.set(row.followingId, []);
    followingByUser.get(row.followerId).push(row.followingId);
    followersByUser.get(row.followingId).push(row.followerId);
  }
  return { followingByUser, followersByUser };
}

function userView(target, viewer, followIndexes = null, { includeSocialCounts = true } = {}) {
  const safe = publicUser(target);
  if (!safe) return null;
  safe.canModerateReports = canViewFlaggedReports(target);
  const canSeePrivate = viewer?.role === "admin" || viewer?.id === target.id;
  if (String(target.email || '').toLowerCase().endsWith('@system.local')) delete safe.email;
  if (!canSeePrivate) {
    delete safe.email;
    delete safe.verificationVideo;
    if (target.role === 'admin') Object.assign(safe, { englishName: 'Administrator', chineseName: '', grade: null, classNo: null, bio: '', profilePhoto: '' });
  }
  if (!includeSocialCounts) return safe;
  const following = followIndexes?.followingByUser?.get(target.id) || [];
  const followers = followIndexes?.followersByUser?.get(target.id) || [];
  safe.followingCount = following.length;
  safe.followerCount = followers.length;

  if (viewer?.id === target.id) {
    safe.following = following;
    safe.followers = followers;
  }
  return safe;
}

function boardCommentView(comment, viewer, ownerDigest = "", viewContext = null) {
  const context = viewContext || boardViewContext();
  return {
    ...privateBoardItem(withoutOwnerTokenDigest(comment), viewer),
    anonymousLabel: anonymousAccountLabelForBoardItem(comment, context),
    canDelete: canDeleteBoardItem(viewer, comment, ownerDigest)
  };
}

function boardPostView(post, viewer, ownerDigest = "", followIndexes = null, viewContext = null) {
  const context = viewContext || boardViewContext();
  const quoteHidden = post.quoteRef?.postId && !canReadPost(store.data.posts.find(p => p.id === post.quoteRef.postId), viewer);
  return {
    ...privateBoardItem(withoutOwnerTokenDigest(post), viewer),
    ...(viewer?.role !== 'admin' ? { hiddenBy: undefined, hiddenAt: undefined } : {}),
    ...(quoteHidden ? { quoteRef: null } : {}),
    hidden: Boolean(post.hiddenAt),
    canHide: canHidePosts(viewer),
    anonymousLabel: anonymousAccountLabelForBoardItem(post, context),
    canDelete: viewer?.role !== 'moderator' && canDeleteBoardItem(viewer, post, ownerDigest),
    comments: (post.comments || []).map((comment) => boardCommentView(comment, viewer, ownerDigest, context)),
    author: post.anonymous && viewer?.role !== "admin" ? null : userView(store.findUserById(post.authorId), viewer, followIndexes),
    adminAuthor: viewer?.role === "admin" ? userView(store.findUserById(post.authorId), viewer, followIndexes) : undefined
  };
}

function adminAnonymousNumbersView() {
  const numbers = new Set();
  for (const post of store.data.posts || []) {
    const postNumber = Number(post.adminAnonymousAccountNumber);
    if (Number.isInteger(postNumber) && postNumber >= 1000 && postNumber <= 9999) numbers.add(postNumber);
    for (const comment of post.comments || []) {
      const commentNumber = Number(comment.adminAnonymousAccountNumber);
      if (Number.isInteger(commentNumber) && commentNumber >= 1000 && commentNumber <= 9999) numbers.add(commentNumber);
    }
  }
  return [...numbers].sort((left, right) => left - right);
}

function notificationActorLabel(user) {
  return String(user?.englishName || user?.email || "Anonymous").trim() || "Anonymous";
}

function pushNotification(userId, type, body, target = {}) {
  if (!userId || !store.findUserById(userId)) return;
  store.data.notifications.push({
    id: id("ntf"),
    userId,
    type,
    body,
    postId: String(target.postId || ""),
    commentId: String(target.commentId || ""),
    readAt: null,
    createdAt: now()
  });
}

function notifyBoardComment(post, comment, actorUser) {
  const actorId = comment.authorId;
  const actorLabel = anonymousAccountLabelForBoardItem(comment);
  const postLabel = notificationPostLabel(post);
  const directRecipients = new Set();
  if (post.authorId && post.authorId !== actorId) directRecipients.add(post.authorId);
  const targetComment = comment.replyTo
    ? (post.comments || []).find((item) => item.id === comment.replyTo && !item.deletedAt)
    : null;
  if (targetComment?.authorId && targetComment.authorId !== actorId) directRecipients.add(targetComment.authorId);

  for (const userId of directRecipients) {
    const isReplyToComment = targetComment?.authorId === userId;
    pushNotification(
      userId,
      isReplyToComment ? "comment_reply_direct" : "post_reply_direct",
      isReplyToComment ? `${actorLabel} replied to your reply on ${postLabel}.` : `${actorLabel} replied to your post ${postLabel}.`,
      { postId: post.id, commentId: comment.id }
    );
  }

  const activityRecipients = new Set([
    ...(Array.isArray(post.likes) ? post.likes : []),
    ...(post.comments || []).map((item) => item.authorId)
  ]);
  for (const userId of activityRecipients) {
    if (!userId || userId === actorId || directRecipients.has(userId)) continue;
    pushNotification(userId, "thread_activity", `${actorLabel} replied to ${postLabel}, a thread you bumped or joined.`, { postId: post.id, commentId: comment.id });
  }
}

function pageParams(url, defaults = {}) {
  const limit = Math.min(Number(url.searchParams.get("limit") || defaults.limit || 50), defaults.maxLimit || 100);
  const offset = Math.max(Number(url.searchParams.get("offset") || 0), 0);
  return {
    limit: Number.isFinite(limit) && limit > 0 ? limit : defaults.limit || 50,
    offset: Number.isFinite(offset) ? offset : 0
  };
}

function paginate(items, url, defaults) {
  const { limit, offset } = pageParams(url, defaults);
  return {
    items: items.slice(offset, offset + limit),
    pagination: {
      limit,
      offset,
      total: items.length,
      nextOffset: offset + limit < items.length ? offset + limit : null
    }
  };
}

function notFound(res) {
  sendJson(res, 404, { error: "Not found" });
}

async function handleApi(req, res, url) {
  const method = req.method || "GET";
  const { submissionAction, verificationEnabled, verifySubmission } = await submissionVerification;
  if (method === 'GET' && url.pathname === '/api/posting-config') {
    return sendJson(res, 200, { required: verificationEnabled(process.env), siteKey: process.env.TURNSTILE_SITE_KEY || '' }, req);
  }
  const action = submissionAction(method, url.pathname.replace(/^\/api\//, '/'));
  if (action && verificationEnabled(process.env)) {
    const verification = await verifySubmission(new Request(`https://${req.headers.host}${url.pathname}`, { method, headers: req.headers }), process.env, action);
    if (verification.response) return sendJson(res, verification.response.status, await verification.response.json(), req);
    if (verification.cookie) res.setHeader('Set-Cookie', verification.cookie);
  }
  const isBinaryUploadPut = method === "PUT" && url.pathname.startsWith("/upload/");
  const body = method === "GET" || method === "HEAD" || isBinaryUploadPut ? {} : await parseBody(req);
  const moderationViewer = getAuthUser(req);
  const moderationRoute = url.pathname.replace(/^\/api\//, '/');
  if (moderationViewer?.role === 'moderator' && (moderationViewer.status === 'banned' || !moderatorRouteAllowed(method, moderationRoute))) {
    return sendJson(res, 403, { error: 'Moderator accounts can only read the board and hide posts' }, req);
  }
  const scopedPost = moderationRoute.match(/^\/posts\/([^/]+)(?:\/|$)/);
  if (scopedPost && moderationViewer?.role !== 'admin' && store.data.posts.some(p => p.id === scopedPost[1] && p.hiddenAt)) return notFound(res);
  if (url.pathname.startsWith('/api/auth/') && String(body.email || '').trim().toLowerCase() === 'admin-2@shsid.online') {
    return sendJson(res, 403, { error: 'This account requires administrator-assisted credential recovery.' }, req);
  }

  if (method === "GET" && url.pathname === "/api/health") {
    return sendJson(res, 200, { ok: true, service: "shsid-social-api", time: now() });
  }

  if (method === "GET" && url.pathname === "/auth/facebook/start") {
    return sendJson(res, 403, { error: 'Start Instagram connection from the authenticated admin queue.' }, req);
  }

  if (method === "GET" && url.pathname === "/auth/facebook/callback") {
    if (!url.searchParams.has('state')) return sendJson(res, 400, { error: 'Connection expired. Restart from the admin queue.' }, req);
    if (url.searchParams.has("state")) {
      const state = url.searchParams.get("state");
      const expires = instagramStates.get(state);
      if (!expires || expires < Date.now() || !(req.headers.cookie || "").split(";").some(c => c.trim() === `ig_state=${state}`)) {
        return sendHtml(res, 400, renderFacebookAuthPage({ ok: false, error: "Connection expired. Restart from the admin queue." }), req);
      }
      instagramStates.delete(state);
      try {
        if (!url.searchParams.get("code")) throw new Error("Instagram connection cancelled");
        const [, auth] = await instagramModules;
        store.data.instagramConnection = await auth.exchangeConnection(process.env, url.searchParams.get("code"));
        store.save();
        return sendHtml(res, 200, renderFacebookAuthPage({ ok: true, account: store.data.instagramConnection.userId }), req);
      } catch (error) { return sendHtml(res, 400, renderFacebookAuthPage({ ok: false, error: error.message }), req); }
    }
    if (!FACEBOOK_APP_ID || !FACEBOOK_APP_SECRET || !FACEBOOK_REDIRECT_URI) {
      return sendHtml(res, 500, renderFacebookAuthPage({ ok: false, error: "Facebook login is not configured on this server" }), req, { allowOAuthFrame: true });
    }
    const code = String(url.searchParams.get("code") || "").trim();
    if (!code) {
      return sendHtml(res, 400, renderFacebookAuthPage({
        ok: false,
        error: "Missing code",
        detail: String(url.searchParams.get("error_message") || url.searchParams.get("error_reason") || url.searchParams.get("error") || "").trim() || null
      }), req, { allowOAuthFrame: true });
    }

    const tokenUrl = new URL("https://graph.facebook.com/v26.0/oauth/access_token");
    tokenUrl.searchParams.set("client_id", FACEBOOK_APP_ID);
    tokenUrl.searchParams.set("client_secret", FACEBOOK_APP_SECRET);
    tokenUrl.searchParams.set("redirect_uri", FACEBOOK_REDIRECT_URI);
    tokenUrl.searchParams.set("code", code);

    const tokenRes = await fetch(tokenUrl);
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok) {
      return sendHtml(res, 400, renderFacebookAuthPage({ ok: false, error: "Token exchange failed", detail: tokenData }), req, { allowOAuthFrame: true });
    }

    const pagesUrl = new URL("https://graph.facebook.com/v26.0/me/accounts");
    pagesUrl.searchParams.set("access_token", String(tokenData.access_token || ""));
    const pagesRes = await fetch(pagesUrl);
    const pagesData = await pagesRes.json();
    if (!pagesRes.ok) {
      return sendHtml(res, 400, renderFacebookAuthPage({ ok: false, error: "Failed to fetch pages", detail: pagesData }), req, { allowOAuthFrame: true });
    }

    return sendHtml(res, 200, renderFacebookAuthPage({
      ok: true,
      connected: true,
      tokenType: tokenData.token_type || "",
      expiresIn: tokenData.expires_in || null,
      pages: sanitizeFacebookPages(pagesData.data)
    }), req, { allowOAuthFrame: true });
  }

  if (method === "POST" && url.pathname === "/api/upload-url") {
    const fileName = safeName(String(body.fileName || "").trim());
    const contentType = String(body.contentType || "application/octet-stream").trim().toLowerCase();
    const purpose = String(body.purpose || "media").trim().toLowerCase();
    if (!fileName) return sendJson(res, 400, { error: "fileName is required" }, req);
    if (purpose === "verification") {
      if (!contentType.startsWith("video/")) return sendJson(res, 415, { error: "Verification upload must be a video file" }, req);
    } else if (!ALLOWED_UPLOAD_TYPES.has(contentType)) {
      return sendJson(res, 415, { error: "Unsupported file type" }, req);
    }
    const folder = purpose === "verification" ? "verification" : "uploads";
    const key = `${folder}/${crypto.randomUUID()}${uploadExtension(contentType)}`;
    const expiresAt = Math.floor(Date.now() / 1000) + UPLOAD_TTL_SECONDS;
    const token = signUploadToken(`${key}:${expiresAt}`);
    const uploadUrl = `${url.origin}/upload/${encodeURIComponent(key)}?exp=${expiresAt}&token=${token}`;
    const mediaUrl = `${url.origin}/api/media/${encodeURIComponent(key)}`;
    return sendJson(res, 200, {
      key,
      uploadUrl,
      mediaUrl,
      method: "PUT",
      headers: { "content-type": contentType }
    }, req);
  }

  const uploadMatch = url.pathname.match(/^\/upload\/(.+)$/);
  if (method === "PUT" && uploadMatch) {
    const key = decodeURIComponent(uploadMatch[1]);
    const exp = Number(url.searchParams.get("exp") || "0");
    const token = String(url.searchParams.get("token") || "");
    if (!key || !exp || !token) return sendJson(res, 400, { error: "Missing upload signature parameters" }, req);
    if (Math.floor(Date.now() / 1000) > exp) return sendJson(res, 401, { error: "Upload URL expired" }, req);
    const expected = signUploadToken(`${key}:${exp}`);
    if (!uploadTokenMatches(token, expected)) return sendJson(res, 401, { error: "Invalid upload signature" }, req);

    const contentType = String(req.headers["content-type"] || "application/octet-stream").trim().toLowerCase();
    const isVerificationUpload = key.startsWith("verification/");
    if (isVerificationUpload) {
      if (!contentType.startsWith("video/")) return sendJson(res, 415, { error: "Verification upload must be a video file" }, req);
    } else if (!ALLOWED_UPLOAD_TYPES.has(contentType)) {
      return sendJson(res, 415, { error: "Unsupported file type" }, req);
    }

    const data = await parseBinaryBody(req);
    const filePath = uploadPathForKey(key);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, data);
    return sendJson(res, 200, { ok: true, key }, req);
  }

  const mediaMatch = url.pathname.match(/^\/api\/media\/(.+)$/);
  if ((method === "GET" || method === "HEAD") && mediaMatch) {
    const key = decodeURIComponent(mediaMatch[1]);
    const privateMedia = key.startsWith('verification/');
    if (privateMedia) {
      const user = requireAuth(req, res);
      if (!user) return;
      if (user.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required' }, req);
    }
    const filePath = uploadPathForKey(key);
    if (!fs.existsSync(filePath)) return notFound(res);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = mimeTypes[ext] || "application/octet-stream";
    const stat = fs.statSync(filePath);
    res.writeHead(200, {
      ...getCommonHeaders(req),
      "content-type": contentType,
      "content-length": stat.size,
      "cache-control": privateMedia ? 'private, no-store' : 'public, max-age=3600',
      'content-security-policy': "sandbox; default-src 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...(!/^(image\/(jpeg|png|gif|webp)|video\/(mp4|webm|quicktime))$/.test(contentType) ? { 'content-disposition': 'attachment' } : {})
    });
    if (method === "HEAD") {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
    return;
  }

  if (method === "POST" && url.pathname === "/api/auth/start") {
    const ip = getClientIp(req);
    if (!checkRateLimit(ip, "auth")) return sendJson(res, 429, { error: "Too many requests, please try again later" }, req);
    const email = String(body.email || "").trim().toLowerCase();
    if (!isEmailAddress(email)) return sendJson(res, 400, { error: "Enter a valid email address" }, req);
    const emailThrottle = checkAuthStartEmailRateLimit(email);
    if (emailThrottle.limited) return sendJson(res, 429, { error: `Too many code requests for this email. Try again in ${emailThrottle.retryAfterSeconds}s.` }, req);
    const dispEmail = email.replace(/(.{2}).*(@.{3})/, "$1***$2");
    let user = store.findUserByEmail(email);
    if (!user) {
      user = {
        id: id("usr"),
        email,
        passwordHash: null,
        role: "student",
        status: "draft",
        englishName: "",
        chineseName: "",
        grade: null,
        classNo: null,
        bio: "",
        anonymousAccountNumber: createAnonymousAccountNumber(),
        createdAt: now(),
        updatedAt: now()
      };
      store.data.users.push(user);
      store.rebuildIndexes();
    }
    if (user.passwordHash) {
      return sendJson(res, 200, { ok: true, hint: "login" }, req);
    }
    try {
      const result = await issueVerificationEmail(user);
      store.save();
      return sendJson(res, 200, {
        ok: true,
        hint: "verify",
        transport: result.transport,
        ...(result.transport === "log" ? { devCode: result.code } : {})
      }, req);
    } catch (error) {
      return sendJson(res, 502, {
        error: "Failed to send verification email",
        detail: process.env.NODE_ENV === "production" ? undefined : error.message
      }, req);
    }
  }

  if (method === "POST" && url.pathname === "/api/auth/register") {
    const email = String(body.email || "").trim().toLowerCase();
    const username = normalizeUsername(body.username);
    if (email.length > 254) return sendJson(res, 400, { error: "Email address too long" }, req);
    const user = store.findUserByEmail(email);
    if (!user) return sendJson(res, 400, { error: "No account setup was started for this email" }, req);
    if (user.passwordHash) return sendJson(res, 409, { error: 'Account already registered. Please sign in.' }, req);
    // A client-supplied flag is never proof of email ownership.
    {
      const verification = user.emailVerification;
      if (!verification) return sendJson(res, 400, { error: "No verification code was requested for this email" }, req);
      if (new Date(verification.expiresAt).getTime() < Date.now()) {
        return sendJson(res, 400, { error: "Verification code expired" }, req);
      }
      if (verification.attempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS) {
        return sendJson(res, 429, { error: "Too many invalid attempts" }, req);
      }
      if (verification.codeHash !== verificationCodeDigest(body.code)) {
        verification.attempts += 1;
        user.updatedAt = now();
        store.save();
        return sendJson(res, 400, { error: "Invalid verification code" }, req);
      }
    }
    if (!body.password || String(body.password).length < 8) return sendJson(res, 400, { error: "Password must be at least 8 characters" }, req);
    if (String(body.password).length > 128) return sendJson(res, 400, { error: "Password too long" }, req);
    const usernameError = validateStudentUsername(username, user);
    if (usernameError) return sendJson(res, usernameError.includes("taken") ? 409 : 400, { error: usernameError }, req);
    user.passwordHash = hashPassword(String(body.password));
    user.englishName = username;
    delete user.emailVerification;
    user.updatedAt = now();
    const session = store.createSession(user, SESSION_TTL_HOURS);
    return sendJson(res, 201, { user: userView(user, user), session }, req);
  }

  if (method === "POST" && url.pathname === "/api/auth/verify-code") {
    const ip = getClientIp(req);
    if (!checkRateLimit(ip, "otp_attempt")) return sendJson(res, 429, { error: "Too many attempts, please try again later" }, req);
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").trim();
    const user = store.findUserByEmail(email);
    const verification = user?.emailVerification;
    if (!user || !verification) return sendJson(res, 400, { error: "No verification code was requested for this email" }, req);
    if (new Date(verification.expiresAt).getTime() < Date.now()) {
      return sendJson(res, 400, { error: "Verification code expired" }, req);
    }
    if (verification.attempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS) {
      return sendJson(res, 429, { error: "Too many invalid attempts" }, req);
    }
    if (verification.codeHash !== verificationCodeDigest(code)) {
      verification.attempts += 1;
      user.updatedAt = now();
      store.save();
      return sendJson(res, 400, { error: "Invalid verification code" }, req);
    }
    return sendJson(res, 200, { ok: true }, req);
  }

  if (method === "POST" && url.pathname === "/api/auth/login") {
    const ip = getClientIp(req);
    if (!checkRateLimit(ip, "auth")) return sendJson(res, 429, { error: "Too many requests, please try again later" }, req);
    const identifier = String(body.identifier || body.email || "").trim().toLowerCase();
    if (!identifier || identifier.length > 254) return sendJson(res, 400, { error: "Enter a valid email or username" }, req);
    const loginStatus = getLoginFailureStatus(ip, identifier);
    if (loginStatus.locked) return sendJson(res, 429, { error: `Too many failed login attempts. Try again in ${loginStatus.retryAfterSeconds}s.` }, req);
    const user = store.findUserByLoginIdentifier(identifier);
    if (!user || !user.passwordHash || !verifyPassword(String(body.password || ""), user.passwordHash)) {
      recordFailedLogin(ip, identifier);
      return sendJson(res, 401, { error: "Invalid email/username or password" }, req);
    }
    clearFailedLogin(ip, identifier);
    if (!user.passwordHash.startsWith('scrypt$')) {
      user.passwordHash = hashPassword(String(body.password));
      store.save();
    }
    const session = store.createSession(user, SESSION_TTL_HOURS);
    return sendJson(res, 200, { user: userView(user, user, null, { includeSocialCounts: body.compact !== true }), session }, req);
  }

  if (method === "POST" && url.pathname === "/api/auth/logout") {
    const user = requireAuth(req, res);
    if (!user) return;
    const header = req.headers.authorization || "";
    const token = header.split(/\s+/)[1];
    store.audit(user.id, "session_revoked");
    if (token) store.revokeSessionByToken(token);
    else store.save();
    return sendJson(res, 200, { ok: true });
  }

  if (method === "POST" && url.pathname === "/api/auth/complete-profile") {
    const user = requireAuth(req, res);
    if (!user) return;
    const username = normalizeUsername(body.englishName || body.username || user.englishName);
    const usernameError = validateStudentUsername(username, user);
    if (usernameError === "Please choose a username") {
      store.audit(user.id, "profile_complete_failed", { reason: "missing_username" });
      store.save();
      return sendJson(res, 400, { error: "Please choose a username" }, req);
    }
    if (usernameError) {
      const duplicate = usernameTakenByAnotherUser(username, user.id);
      store.audit(user.id, "profile_complete_failed", { reason: duplicate ? "duplicate_username" : "reserved_username", duplicateUserId: duplicate?.id || null });
      store.save();
      return sendJson(res, duplicate ? 409 : 400, { error: usernameError }, req);
    }
    Object.assign(user, {
      englishName: username,
      updatedAt: now()
    });
    store.audit(user.id, "profile_completed", { status: user.status || "draft" });
    store.save();
    return sendJson(res, 200, { user: userView(user, user) }, req);
  }

  if (method === "POST" && url.pathname === "/api/me/anonymous-verification") {
    const user = requireAuth(req, res);
    if (!user) return;
    const verificationVideo = String(body.verificationVideo || "").trim().slice(0, 200);
    if (!verificationVideo) return sendJson(res, 400, { error: "Verification video is required" }, req);
    user.verificationVideo = verificationVideo;
    user.updatedAt = now();
    store.audit(user.id, "anonymous_verification_submitted");
    store.save();
    return sendJson(res, 200, { user: userView(user, user) }, req);
  }

  if (method === "GET" && url.pathname === "/api/me") {
    const user = requireAuth(req, res);
    if (!user) return;
    const followIndexes = buildFollowIndexes();
    return sendJson(res, 200, { user: userView(user, user, followIndexes) });
  }

  if (method === "GET" && url.pathname === "/api/students") {
    const user = requireAuth(req, res);
    if (!user) return;
    const { items, pagination } = paginate(
      store.data.users.filter((item) => item.role === "student" && hasCompletedStudentProfile(item)),
      url,
      { limit: 50, maxLimit: 100 }
    );
    const followIndexes = buildFollowIndexes();
    return sendJson(res, 200, { students: items.map((item) => userView(item, user, followIndexes)), pagination });
  }

  if (method === "GET" && url.pathname === "/api/posts") {
    const user = getAuthUser(req);
    const ownerDigest = boardOwnerDigest(req);
    if (user?.status === "banned") return sendJson(res, 403, { error: "Account banned" }, req);
    const categoryFilter = String(url.searchParams.get("category") || "").trim().toLowerCase();
    const followIndexes = buildFollowIndexes();
    const beforeText = String(url.searchParams.get("before") || now());
    const before = new Date(beforeText).getTime();
    const visiblePosts = store.data.posts.filter((post) => {
      if (!canReadPost(post, user)) return false;
      if (new Date(post.createdAt).getTime() > before) return false;
      if (!categoryFilter) return true;
      return String(post.category || "").trim().toLowerCase() === categoryFilter;
    }).sort((left, right) => Number(Boolean(right.sticky)) - Number(Boolean(left.sticky))
      || new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
      || String(right.id).localeCompare(String(left.id)));
    const { items, pagination } = paginate(visiblePosts, url, { limit: 25, maxLimit: 100 });
    const viewContext = boardViewContext();
    const posts = items.map((post) => boardPostView(post, user, ownerDigest, followIndexes, viewContext));
    return sendJson(res, 200, { posts,
      ...(url.searchParams.get('includeViewer') === '1' ? { viewer: userView(user, user, null, { includeSocialCounts: false }) } : {}),
      pagination: { ...pagination, snapshot: beforeText } });
  }

  if (method === "GET" && url.pathname === "/api/admin/board-metadata") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    return sendJson(res, 200, { adminAnonymousNumbers: adminAnonymousNumbersView() }, req);
  }

  const visibilityMatch = moderationRoute.match(/^\/posts\/([^/]+)\/(hide|restore)$/);
  if (method === 'POST' && visibilityMatch) {
    const restoring = visibilityMatch[2] === 'restore';
    if (!canHidePosts(moderationViewer) || (restoring && moderationViewer.role !== 'admin')) return sendJson(res, 403, { error: 'Not allowed' }, req);
    const post = store.data.posts.find(p => p.id === visibilityMatch[1] && !p.deletedAt);
    if (!post) return notFound(res);
    if (restoring) { delete post.hiddenAt; delete post.hiddenBy; }
    else if (!post.hiddenAt) { post.hiddenAt = now(); post.hiddenBy = moderationViewer.id; }
    store.audit(moderationViewer.id, restoring ? 'post_restored' : 'post_hidden', { postId: post.id });
    store.save();
    return sendJson(res, 200, { ok: true, postId: post.id, hidden: !restoring }, req);
  }

  const visiblePostMatch = moderationRoute.match(/^\/posts\/([^/]+)$/);
  if (method === 'GET' && visiblePostMatch) {
    if (!moderationViewer) return sendJson(res, 401, { error: 'Authentication required' }, req);
    const post = store.data.posts.find(p => p.id === visiblePostMatch[1] && canReadPost(p, moderationViewer));
    if (!post) return notFound(res);
    return sendJson(res, 200, { post: boardPostView(post, moderationViewer, boardOwnerDigest(req)) }, req);
  }

  if (method === "POST" && url.pathname === "/api/posts") {
    const user = getAuthUser(req);
    const ownerDigest = boardOwnerDigest(req);
    if (user?.status === "banned") return sendJson(res, 403, { error: "Account banned" }, req);
    const authorId = user?.id || getBoardActorId();
    if (!authorId) return sendJson(res, 500, { error: "Board guest account is unavailable" }, req);
    if (user) ensureAnonymousAccount(user);
    const title = String(body.title || "").trim().slice(0, MAX_TITLE_LEN);
    const text = String(body.text || "").trim();
    if (blockedPostReason(title, text)) return sendJson(res, 400, { error: 'This post matches a blocked spam pattern' }, req);
    if (hasTooManyMediaItems(body.media, 9)) return sendJson(res, 400, { error: "Posts can include at most 9 photos" }, req);
    const media = sanitizeMediaItems(body.media, 9);
    const quoteRef = sanitizeQuoteRef(body.quoteRef);
    if (!title && !text && !media.length && !quoteRef) return sendJson(res, 400, { error: "Subject, text, media, or quote is required" }, req);
    let requestedAnonymousNumber = null;
    try {
      const adminAnonymousNumber = body.anonymousAccountNumber || body.postNumber;
      requestedAnonymousNumber = user?.role === "admin" ? ensureUnusedAnonymousAccountNumber(adminAnonymousNumber) : null;
    } catch (error) {
      return sendJson(res, error.status || 400, { error: error.message }, req);
    }
    let postNumber;
    try {
      postNumber = createPostNumber();
    } catch (error) {
      return sendJson(res, error.status || 500, { error: error.message }, req);
    }
    const sanitizedText = text.slice(0, MAX_TEXT_LEN);
    const category = sanitizeCategory(body.category);
    const post = {
      id: id("pst"),
      authorId,
      title,
      postNumber,
      anonymous: true,
      anonymousLabel: requestedAnonymousNumber ? `Anonymous ${requestedAnonymousNumber}` : anonymousAccountLabelForUserId(authorId),
      adminAnonymousAccountNumber: requestedAnonymousNumber,
      ownerTokenDigest: ownerDigest,
      canDelete: Boolean(user || ownerDigest),
      category,
      text: sanitizedText,
      media,
      quoteRef,
      likes: [],
      hearts: [],
      savedBy: [],
      comments: [],
      sticky: false,
      createdAt: now(),
      deletedAt: null
    };
    store.data.posts.unshift(post);
    store.audit(authorId, "post_created", {
      postId: post.id,
      postTitle: post.title,
      postText: sanitizedText.slice(0, 240),
      category
    });
    store.save();
    return sendJson(res, 201, { post: boardPostView(post, user, ownerDigest) });
  }

  const postLikeMatch = url.pathname.match(/^\/api\/posts\/([^/]+)\/like$/);
  if (method === "POST" && postLikeMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    const post = store.data.posts.find((item) => item.id === postLikeMatch[1] && !item.deletedAt);
    if (!post) return notFound(res);
    const wasLiked = post.likes.includes(user.id);
    post.likes = wasLiked ? post.likes.filter((item) => item !== user.id) : [...post.likes, user.id];
    if (!wasLiked && post.authorId && post.authorId !== user.id) {
      try { pushNotification(post.authorId, "post_bump", `${anonymousAccountLabelForUserId(user.id)} bumped your post ${notificationPostLabel(post)}.`, { postId: post.id }); }
      catch (error) { console.error("Post bump notification failed", error); }
    }
    store.save();
    return sendJson(res, 200, { post: boardPostView(post, user, boardOwnerDigest(req)) });
  }

  const postHeartMatch = url.pathname.match(/^\/api\/posts\/([^/]+)\/heart$/);
  if (method === "POST" && postHeartMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    const post = store.data.posts.find((item) => item.id === postHeartMatch[1] && !item.deletedAt);
    if (!post) return notFound(res);
    post.hearts ||= [];
    const wasHearted = post.hearts.includes(user.id);
    post.hearts = wasHearted ? post.hearts.filter((item) => item !== user.id) : [...post.hearts, user.id];
    if (!wasHearted && post.authorId && post.authorId !== user.id) {
      pushNotification(post.authorId, "post_heart_public", `${user.englishName || "A student"} hearted your post.`, { postId: post.id });
    }
    store.save();
    return sendJson(res, 200, { post: boardPostView(post, user, boardOwnerDigest(req)) });
  }

  const postSaveMatch = url.pathname.match(/^\/api\/posts\/([^/]+)\/save$/);
  if (method === "POST" && postSaveMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    const post = store.data.posts.find((item) => item.id === postSaveMatch[1] && !item.deletedAt);
    if (!post) return notFound(res);
    post.savedBy ||= [];
    post.savedBy = post.savedBy.includes(user.id) ? post.savedBy.filter((item) => item !== user.id) : [...post.savedBy, user.id];
    store.save();
    return sendJson(res, 200, { post: boardPostView(post, user, boardOwnerDigest(req)) });
  }

  const postCommentMatch = url.pathname.match(/^\/api\/posts\/([^/]+)\/comments$/);
  if (method === "POST" && postCommentMatch) {
    const user = getAuthUser(req);
    const ownerDigest = boardOwnerDigest(req);
    if (user?.status === "banned") return sendJson(res, 403, { error: "Account banned" }, req);
    const authorId = user?.id || getBoardActorId();
    if (!authorId) return sendJson(res, 500, { error: "Board guest account is unavailable" }, req);
    if (user) ensureAnonymousAccount(user);
    const post = store.data.posts.find((item) => item.id === postCommentMatch[1] && !item.deletedAt);
    if (!post) return notFound(res);
    const text = String(body.text || "").trim();
    if (blockedPostReason('', text)) return sendJson(res, 400, { error: 'This submission matches a blocked spam pattern' }, req);
    if (hasTooManyMediaItems(body.media, 5)) return sendJson(res, 400, { error: "Replies can include at most 5 photos" }, req);
    const media = sanitizeMediaItems(body.media, 5);
    if (!text && !media.length) return sendJson(res, 400, { error: "Comment text or media is required" }, req);
    const replyTo = String(body.replyTo || "").trim();
    if (replyTo && !post.comments.some((item) => item.id === replyTo && !item.deletedAt)) {
      return sendJson(res, 400, { error: "Reply target not found" }, req);
    }
    let requestedAnonymousNumber = null;
    try {
      requestedAnonymousNumber = user?.role === "admin" ? ensureUnusedAnonymousAccountNumber(body.anonymousAccountNumber) : null;
    } catch (error) {
      return sendJson(res, error.status || 400, { error: error.message }, req);
    }
    const comment = {
      id: id("cmt"),
      authorId,
      anonymous: true,
      anonymousLabel: requestedAnonymousNumber ? `Anonymous ${requestedAnonymousNumber}` : anonymousAccountLabelForUserId(authorId),
      adminAnonymousAccountNumber: requestedAnonymousNumber,
      ownerTokenDigest: ownerDigest,
      canDelete: Boolean(user || ownerDigest),
      text: text.slice(0, MAX_TEXT_LEN),
      media,
      likes: [],
      replyTo: replyTo || null,
      createdAt: now(),
      deletedAt: null
    };
    post.comments.push(comment);
    try { notifyBoardComment(post, comment, user); }
    catch (error) { console.error("Comment notification fanout failed", error); }
    store.audit(authorId, "comment_created", {
      postId: post.id,
      commentId: comment.id,
      commentText: comment.text,
      replyTo: comment.replyTo || null
    });
    store.save();
    return sendJson(res, 201, { comment: boardCommentView(comment, user, ownerDigest) });
  }

  const postCommentLikeMatch = url.pathname.match(/^\/api\/posts\/([^/]+)\/comments\/([^/]+)\/like$/);
  if (method === "POST" && postCommentLikeMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    const post = store.data.posts.find((item) => item.id === postCommentLikeMatch[1] && !item.deletedAt);
    if (!post) return notFound(res);
    const comment = (post.comments || []).find((item) => item.id === postCommentLikeMatch[2] && !item.deletedAt);
    if (!comment) return notFound(res);
    comment.likes ||= [];
    const wasLiked = comment.likes.includes(user.id);
    comment.likes = wasLiked ? comment.likes.filter((item) => item !== user.id) : [...comment.likes, user.id];
    store.save();
    const ownerDigest = boardOwnerDigest(req);
    return sendJson(res, 200, { post: boardPostView(post, user, ownerDigest), comment: boardCommentView(comment, user, ownerDigest) });
  }

  const postCommentDeleteMatch = url.pathname.match(/^\/api\/posts\/([^/]+)\/comments\/([^/]+)$/);
  if (method === "DELETE" && postCommentDeleteMatch) {
    const user = getAuthUser(req);
    const ownerDigest = boardOwnerDigest(req);
    if (!user && !ownerDigest) return sendJson(res, 401, { error: "Authentication required" }, req);
    const post = store.data.posts.find((item) => item.id === postCommentDeleteMatch[1] && !item.deletedAt);
    if (!post) return notFound(res);
    const comment = (post.comments || []).find((item) => item.id === postCommentDeleteMatch[2] && !item.deletedAt);
    if (!comment) return notFound(res);
    const canDelete = canDeleteBoardItem(user, comment, ownerDigest);
    if (!canDelete) return sendJson(res, 403, { error: "Not allowed to delete this comment" }, req);
    comment.deletedAt = now();
    store.audit(user?.id || post.authorId, "comment_deleted", {
      postId: post.id,
      commentId: comment.id,
      commentText: comment.text || ""
    });
    store.save();
    return sendJson(res, 200, { ok: true, commentId: comment.id });
  }

  const postIdOnlyMatch = url.pathname.match(/^\/api\/posts\/([^/]+)$/);
  if (postIdOnlyMatch && (method === "PATCH" || method === "DELETE")) {
    const user = method === "DELETE" ? getAuthUser(req) : requireAdmin(req, res);
    const ownerDigest = boardOwnerDigest(req);
    if (method === "DELETE" && !user && !ownerDigest) return sendJson(res, 401, { error: "Authentication required" }, req);
    if (method !== "DELETE" && !user) return;
    const post = store.data.posts.find((item) => item.id === postIdOnlyMatch[1] && !item.deletedAt);
    if (!post) return notFound(res);
    if (method === "DELETE") {
      if (!canDeleteBoardItem(user, post, ownerDigest)) return sendJson(res, 403, { error: "Not allowed to delete this post" }, req);
      post.deletedAt = now();
      store.audit(user?.id || post.authorId, "post_deleted", { postId: post.id });
      store.save();
      return sendJson(res, 200, { ok: true });
    }
    if (body.category !== undefined && (typeof body.category !== 'string' || !Object.hasOwn(BOARD_SLUGS, body.category))) return sendJson(res, 400, { error: "Invalid destination board" }, req);
    if (body.category !== undefined) {
      const previousCategory = post.category;
      post.category = body.category;
      store.audit(user.id, "post_moved", { postId: post.id, from: previousCategory, to: post.category });
    }
    if (body.sticky !== undefined) post.sticky = Boolean(body.sticky);
    store.audit(user.id, "post_updated", { postId: post.id, sticky: post.sticky });
    store.save();
    return sendJson(res, 200, { post: boardPostView(post, user, boardOwnerDigest(req)) });
  }

  if (method === "POST" && url.pathname === "/api/reports") {
    const user = requireAuth(req, res);
    if (!user) return;
    const targetType = String(body.targetType || "").trim().toLowerCase();
    const targetId = String(body.targetId || "").trim().slice(0, 100);
    const reason = String(body.reason || "").trim().slice(0, MAX_REASON_LEN);
    if (!reason) return sendJson(res, 400, { error: "Report reason is required" }, req);
    if (!REPORT_TARGET_TYPES.has(targetType)) return sendJson(res, 400, { error: "Invalid report target type" }, req);
    if (!targetId) return sendJson(res, 400, { error: "Report target is required" }, req);
    if (targetType === "post") {
      const targetPost = store.data.posts.find((item) => item.id === targetId && !item.deletedAt);
      if (!targetPost) return sendJson(res, 404, { error: "Report target not found" }, req);
    }
    if (targetType === "comment") {
      const targetComment = store.data.posts
        .flatMap((item) => item.comments || [])
        .find((item) => item.id === targetId && !item.deletedAt);
      if (!targetComment) return sendJson(res, 404, { error: "Report target not found" }, req);
    }
    if (targetType === "user") {
      const targetUser = store.findUserById(targetId);
      if (!targetUser) return sendJson(res, 404, { error: "Report target not found" }, req);
      if (targetUser.id === user.id) return sendJson(res, 400, { error: "Cannot report yourself" }, req);
    }
    if (targetType === "conversation") {
      const targetConversation = store.data.conversations.find((item) => item.id === targetId);
      if (!targetConversation) return sendJson(res, 404, { error: "Report target not found" }, req);
      if (user.role !== "admin" && !targetConversation.members.includes(user.id)) {
        return sendJson(res, 403, { error: "Not allowed to report this conversation" }, req);
      }
    }
    const duplicatePending = store.data.reports.find((item) =>
      item.reporterId === user.id
      && item.targetType === targetType
      && item.targetId === targetId
      && item.status === "pending"
    );
    if (duplicatePending) return sendJson(res, 409, { error: "Report already pending for this target" }, req);
    const report = {
      id: id("rpt"),
      reporterId: user.id,
      targetType,
      targetId,
      reason,
      status: "pending",
      adminNotes: "",
      createdAt: now(),
      resolvedAt: null
    };
    store.data.reports.push(report);
    store.audit(user.id, "report_created", { reportId: report.id });
    store.save();
    return sendJson(res, 201, { report });
  }

  if (method === "GET" && url.pathname === "/api/conversations") {
    const user = requireAuth(req, res);
    if (!user) return;
    const visible = store.data.conversations.filter((item) => item.members.includes(user.id) || user.role === "admin");
    const { items, pagination } = paginate(visible, url, { limit: 30, maxLimit: 100 });
    return sendJson(res, 200, { conversations: items, pagination });
  }

  if (method === "POST" && url.pathname === "/api/conversations") {
    const user = requireAuth(req, res);
    if (!user) return;
    if (user.role !== "admin" && user.status !== "verified") return sendJson(res, 403, { error: "Verification required before messaging" });
    const memberIds = Array.isArray(body.memberIds) ? body.memberIds.map((item) => String(item || "").trim()).filter(Boolean) : [];
    const uniqueMembers = [...new Set([user.id, ...memberIds])];
    if (uniqueMembers.length < 2) return sendJson(res, 400, { error: "Select at least one other person to message" });
    if (uniqueMembers.length > 50) return sendJson(res, 400, { error: "Conversation has too many members" });
    const otherMembers = uniqueMembers.filter((memberId) => memberId !== user.id);
    for (const memberId of otherMembers) {
      const target = store.findUserById(memberId);
      if (!target || (target.role !== "admin" && target.status !== "verified")) {
        return sendJson(res, 400, { error: "Only verified students or admins can be added to conversations" });
      }
    }
    const group = Boolean(body.group);
    if (!group && uniqueMembers.length !== 2) return sendJson(res, 400, { error: "Direct conversations must include exactly one other user" });
    if (!group) {
      const existingDirect = store.data.conversations.find((item) =>
        !item.group
        && Array.isArray(item.members)
        && item.members.length === 2
        && item.members.includes(uniqueMembers[0])
        && item.members.includes(uniqueMembers[1])
      );
      if (existingDirect) return sendJson(res, 200, { conversation: existingDirect });
    }
    let title = String(body.title || "").trim();
    if (!title) {
      if (group) title = "Group chat";
      else {
        const otherId = uniqueMembers.find((memberId) => memberId !== user.id);
        const other = otherId ? store.findUserById(otherId) : null;
        title = other?.englishName || other?.email || "Direct message";
      }
    }
    const conversation = {
      id: id("cnv"),
      title,
      members: uniqueMembers,
      group,
      messages: [],
      createdAt: now()
    };
    store.data.conversations.unshift(conversation);
    store.audit(user.id, "conversation_created", {
      conversationId: conversation.id,
      title: conversation.title || "",
      group: Boolean(conversation.group),
      members: Array.isArray(conversation.members) ? conversation.members : [],
      createdBy: user.id
    });
    store.save();
    return sendJson(res, 201, { conversation });
  }

  const messageMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);
  if (messageMatch && (method === "GET" || method === "POST")) {
    const user = requireAuth(req, res);
    if (!user) return;
    const conversation = store.data.conversations.find((item) => item.id === messageMatch[1]);
    if (!conversation || (!conversation.members.includes(user.id) && user.role !== "admin")) return notFound(res);
    if (method === "GET") {
      const msgs = (conversation.messages || []).filter((item) => !item.deletedAt);
      const { items, pagination } = paginate(msgs, url, { limit: 100, maxLimit: 500 });
      return sendJson(res, 200, { messages: items, pagination });
    }
    const text = String(body.text || "").trim();
    const media = sanitizeMediaItems(body.media, 5);
    if (!text && !media.length) return sendJson(res, 400, { error: "Message text or media is required" }, req);
    if (body.anonymous && !hasAnonymousFeatureAccess(user)) {
      return sendJson(res, 403, { error: "Upload your verification video in Settings before sending anonymous messages" }, req);
    }
    const message = {
      id: id("msg"),
      authorId: user.id,
      anonymous: Boolean(body.anonymous),
      text: text.slice(0, MAX_TEXT_LEN),
      media,
      createdAt: now(),
      deletedAt: null
    };
    conversation.messages.push(message);
    for (const memberId of conversation.members || []) {
      if (!memberId || memberId === user.id) continue;
      store.data.notifications.push({ id: id("ntf"), userId: memberId, type: "message_new", body: `${user.englishName || "A student"} sent you a new message.`, readAt: null, createdAt: now() });
    }
    store.audit(user.id, "message_created", { conversationId: conversation.id, messageId: message.id });
    store.save();
    return sendJson(res, 201, { message });
  }

  if (method === "GET" && url.pathname === "/api/notifications") {
    const user = requireAuth(req, res);
    if (!user) return;
    const mine = store.data.notifications
      .filter((item) => item.userId === user.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const { items, pagination } = paginate(mine, url, { limit: 50, maxLimit: 100 });
    const notifications = items.map((item) => ({
      id: item.id,
      userId: item.userId,
      type: item.type || "notice",
      text: item.body || item.text || "",
      read: Boolean(item.readAt),
      postId: String(item.postId || ""),
      commentId: String(item.commentId || ""),
      createdAt: item.createdAt
    }));
    return sendJson(res, 200, { notifications, pagination });
  }

  if (method === "POST" && url.pathname === "/api/notifications/read-all") {
    const user = requireAuth(req, res);
    if (!user) return;
    const marked = now();
    for (const item of store.data.notifications) {
      if (item.userId === user.id && !item.readAt) item.readAt = marked;
    }
    store.save();
    return sendJson(res, 200, { ok: true });
  }

  const notificationReadMatch = url.pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (method === "POST" && notificationReadMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    const item = store.data.notifications.find((notification) => notification.id === notificationReadMatch[1] && notification.userId === user.id);
    if (item && !item.readAt) item.readAt = now();
    store.save();
    return sendJson(res, 200, { ok: true }, req);
  }

  if (method === "POST" && url.pathname === "/api/notifications/read") {
    const user = requireAuth(req, res);
    if (!user) return;
    const ids = new Set((Array.isArray(body.ids) ? body.ids : []).map((value) => String(value || "")).filter(Boolean).slice(0, 100));
    const marked = now();
    for (const item of store.data.notifications) {
      if (item.userId === user.id && ids.has(item.id) && !item.readAt) item.readAt = marked;
    }
    store.save();
    return sendJson(res, 200, { ok: true }, req);
  }

  if (method === "GET" && url.pathname === "/api/stories") {
    const user = requireAuth(req, res);
    if (!user) return;
    const active = store.data.stories.filter((story) => {
      if (story.archivedAt) return false;
      const exp = new Date(story.expiresAt || 0).getTime();
      return exp > Date.now();
    });
    const sorted = active.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const { items, pagination } = paginate(sorted, url, { limit: 50, maxLimit: 100 });
    return sendJson(res, 200, { stories: items, pagination });
  }

  if (method === "POST" && url.pathname === "/api/stories") {
    const user = requireAuth(req, res);
    if (!user) return;
    if (user.status !== "verified" && user.role !== "admin") return sendJson(res, 403, { error: "Verification required" });
    const text = String(body.text || "").trim();
    if (!text) return sendJson(res, 400, { error: "Story text is required" }, req);
    const story = {
      id: id("sty"),
      authorId: user.id,
      text: text.slice(0, MAX_TEXT_LEN),
      views: [],
      createdAt: now(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      archivedAt: null
    };
    store.data.stories.unshift(story);
    store.audit(user.id, "story_created", { storyId: story.id });
    store.save();
    return sendJson(res, 201, { story });
  }

  const storyViewMatch = url.pathname.match(/^\/api\/stories\/([^/]+)\/view$/);
  if (method === "POST" && storyViewMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    const story = store.data.stories.find((item) => item.id === storyViewMatch[1]);
    if (!story || story.archivedAt || new Date(story.expiresAt || 0).getTime() <= Date.now()) return notFound(res);
    story.views ||= [];
    if (!story.views.includes(user.id)) story.views.push(user.id);
    store.save();
    return sendJson(res, 200, { story });
  }

  if (method === "GET" && url.pathname === "/api/reels") {
    const user = requireAuth(req, res);
    if (!user) return;
    const categoryFilter = String(url.searchParams.get("category") || "").trim().toLowerCase();
    const visibleReels = store.data.reels.filter((reel) => {
      if (!categoryFilter) return true;
      return String(reel.category || "").trim().toLowerCase() === categoryFilter;
    });
    const { items, pagination } = paginate(visibleReels, url, { limit: 30, maxLimit: 100 });
    return sendJson(res, 200, { reels: items, pagination });
  }

  if (method === "POST" && url.pathname === "/api/reels") {
    const user = requireAuth(req, res);
    if (!user) return;
    if (user.status !== "verified" && user.role !== "admin") return sendJson(res, 403, { error: "Verification required" });
    const title = String(body.title || "").trim().slice(0, MAX_TITLE_LEN);
    const category = sanitizeCategory(body.category);
    const videoUrl = normalizeExternalUrl(String(body.videoUrl || "").trim().slice(0, 2000)) || "pending-upload";
    if (!title) return sendJson(res, 400, { error: "Title is required" }, req);
    const reel = {
      id: id("rel"),
      authorId: user.id,
      title,
      category,
      videoUrl,
      likes: [],
      createdAt: now()
    };
    store.data.reels.unshift(reel);
    store.audit(user.id, "reel_created", { reelId: reel.id });
    store.save();
    return sendJson(res, 201, { reel });
  }

  const reelLikeMatch = url.pathname.match(/^\/api\/reels\/([^/]+)\/like$/);
  if (method === "POST" && reelLikeMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    const reel = store.data.reels.find((item) => item.id === reelLikeMatch[1]);
    if (!reel) return notFound(res);
    reel.likes ||= [];
    reel.likes = reel.likes.includes(user.id) ? reel.likes.filter((item) => item !== user.id) : [...reel.likes, user.id];
    store.save();
    return sendJson(res, 200, { reel });
  }

  const userFollowMatch = url.pathname.match(/^\/api\/users\/([^/]+)\/follow$/);
  if (method === "POST" && userFollowMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    if (user.role === "admin") return sendJson(res, 403, { error: "Admins cannot follow students" });
    if (user.role !== "admin" && user.status !== "verified") return sendJson(res, 403, { error: "Verification required before following" });
    const targetId = userFollowMatch[1];
    const target = store.findUserById(targetId);
    if (!target) return sendJson(res, 404, { error: "Student not found" });
    if (target.role === "admin") return sendJson(res, 400, { error: "Admins cannot be followed" });
    if (target.role !== "student") return sendJson(res, 404, { error: "Student not found" });
    if (target.status !== "verified") return sendJson(res, 400, { error: "Only verified students can be followed" });
    if (targetId === user.id) return sendJson(res, 400, { error: "Cannot follow yourself" });
    const idx = store.data.follows.findIndex((row) => row.followerId === user.id && row.followingId === targetId);
    if (idx >= 0) {
      store.data.follows.splice(idx, 1);
      store.audit(user.id, "unfollow", { targetId });
    } else {
      store.data.follows.push({ followerId: user.id, followingId: targetId, createdAt: now() });
      store.audit(user.id, "follow", { targetId });
    }
    store.save();
    return sendJson(res, 200, { user: userView(user, user) });
  }

  const userQnaMatch = url.pathname.match(/^\/api\/users\/([^/]+)\/qna$/);
  if (userQnaMatch && (method === "GET" || method === "POST")) {
    const user = requireAuth(req, res);
    if (!user) return;
    const profileId = userQnaMatch[1];
    const profile = store.findUserById(profileId);
    if (!profile) return notFound(res);
    if (profile.role !== "student" || profile.status !== "verified") return sendJson(res, 400, { error: "Q&A is only available for verified students" });
    if (method === "GET") {
      const visibility = user.role === "admin" || user.id === profileId ? null : "public";
      let rows = store.data.qna.filter((row) => row.profileId === profileId);
      if (visibility) rows = rows.filter((row) => row.visibility === "public");
      const { items, pagination } = paginate(rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()), url, { limit: 50, maxLimit: 100 });
      return sendJson(res, 200, { questions: items, pagination });
    }
    const question = String(body.question || "").trim().slice(0, MAX_TEXT_LEN);
    const visibility = String(body.visibility || "public").trim().toLowerCase();
    if (!question) return sendJson(res, 400, { error: "Question is required" });
    if (user.role !== "admin" && user.status !== "verified") return sendJson(res, 403, { error: "Verification required before asking questions" });
    if (profileId === user.id) return sendJson(res, 400, { error: "You cannot ask yourself a question" });
    if (!["public", "private"].includes(visibility)) return sendJson(res, 400, { error: "Invalid visibility" });
    if (body.anonymous && !hasAnonymousFeatureAccess(user)) {
      return sendJson(res, 403, { error: "Upload your verification video in Settings before asking anonymous questions" }, req);
    }
    const entry = {
      id: id("qna"),
      profileId,
      askerId: user.id,
      anonymous: Boolean(body.anonymous),
      visibility,
      question,
      answer: "",
      createdAt: now()
    };
    store.data.qna.push(entry);
    store.audit(user.id, "qna_asked", { profileId, questionId: entry.id });
    store.save();
    return sendJson(res, 201, { question: entry });
  }

  const qnaAnswerMatch = url.pathname.match(/^\/api\/qna\/([^/]+)\/answer$/);
  if (qnaAnswerMatch && method === "POST") {
    const user = requireAuth(req, res);
    if (!user) return;
    const entry = store.data.qna.find((item) => item.id === qnaAnswerMatch[1]);
    if (!entry) return notFound(res);
    if (user.role !== "admin" && user.id !== entry.profileId) return sendJson(res, 403, { error: "Not allowed" });
    const answer = String(body.answer || "").trim().slice(0, MAX_TEXT_LEN);
    if (!answer) return sendJson(res, 400, { error: "Answer is required" });
    entry.answer = answer;
    if (entry.askerId && entry.askerId !== user.id) {
      store.data.notifications.push({
        id: id("ntf"),
        userId: entry.askerId,
        type: "qna",
        body: "Your Q&A question got a reply.",
        readAt: null,
        createdAt: now()
      });
    }
    store.audit(user.id, "qna_answered", { qnaId: entry.id, profileId: entry.profileId });
    store.save();
    return sendJson(res, 200, { question: entry });
  }

  if (method === "GET" && url.pathname === "/api/suggestions") {
    const user = requireAuth(req, res);
    if (!user) return;
    const mine = store.data.suggestions
      .filter((item) => item.userId === user.id)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const { items, pagination } = paginate(mine, url, { limit: 50, maxLimit: 100 });
    return sendJson(res, 200, { suggestions: items, pagination });
  }

  if (url.pathname.startsWith("/api/admin/instagram")) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const [queue, auth] = await instagramModules;
    if (method === "POST" && url.pathname === "/api/admin/instagram/connect") {
      if (!FACEBOOK_APP_ID || !FACEBOOK_APP_SECRET || !FACEBOOK_REDIRECT_URI) return sendJson(res, 503, { error: "Meta app is not configured" }, req);
      const state = crypto.randomUUID();
      for (const [key, expiry] of instagramStates) if (expiry < Date.now()) instagramStates.delete(key);
      instagramStates.set(state, Date.now() + 600000);
      res.setHeader("Set-Cookie", `ig_state=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`);
      return sendJson(res, 200, { url: auth.loginUrl(process.env, state) }, req);
    }
    const repo = queue.localQueue(store);
    const credentials = instagramCredentials();
    if (method === "GET" && url.pathname === "/api/admin/instagram") return sendJson(res, 200, { queue: queue.queueView(await queue.cleanedQueue(repo), credentials) }, req);
    if (method !== "POST") return notFound(res);
    const action = url.pathname.slice("/api/admin/instagram/".length);
    let post;
    try {
      if (action === "add" || action === "replace") {
        post = store.data.posts.find(p => p.id === body.postId && !p.deletedAt);
        const commentId = String(body.commentId || "").trim();
        if (commentId && !(post?.comments || []).some((comment) => comment.id === commentId && !comment.deletedAt)) {
          return sendJson(res, 404, { error: "Reply is no longer available" }, req);
        }
        const key = auth.mediaKey(body.imageUrl, url.origin);
        const file = uploadPathForKey(key);
        if (!fs.existsSync(file) || fs.statSync(file).size > 8 * 1024 * 1024) throw new Error("Screenshot is missing or exceeds 8 MB");
      }
      let job = await queue.queueAction(repo, action, body, credentials, post, body.imageUrl);
      if (action === 'post-now') {
        await queue.runQueue(repo, credentials, (id, commentId) => {
          const source = store.data.posts.find(p => p.id === id && canReadPost(p, null));
          if (!source || !commentId) return source;
          const seen = new Set();
          while (commentId && !seen.has(commentId)) {
            seen.add(commentId);
            const comment = (source.comments || []).find(c => c.id === commentId && !c.deletedAt);
            if (!comment) return null;
            commentId = comment.replyTo || '';
          }
          return commentId ? null : source;
        });
        job = await repo.read();
      }
      store.audit(admin.id, `instagram_${action}`, { postId: post?.id || null, commentId: String(body.commentId || "").trim() || null });
      store.save();
      return sendJson(res, 200, { queue: queue.queueView(job, credentials) }, req);
    } catch (error) { return sendJson(res, error.status || 400, { error: error.message }, req); }
  }

  if (method === "GET" && url.pathname === "/api/admin/autopost") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    return sendJson(res, 200, { job: autopostJobView(ensureAutopostJob()) });
  }

  if (method === "POST" && url.pathname === "/api/admin/autopost") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const job = saveAutopostJobFromBody(ensureAutopostJob(), body || {});
    store.audit(admin.id, "autopost_saved", { jobId: job.id, queueLength: autopostEntriesFromJob(job).length });
    store.save();
    return sendJson(res, 200, { job: autopostJobView(job) });
  }

  if (method === "POST" && url.pathname === "/api/admin/autopost/start") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const job = startAutopostJob(ensureAutopostJob());
    store.audit(admin.id, "autopost_started", { jobId: job.id });
    store.save();
    return sendJson(res, 200, { job: autopostJobView(job) });
  }

  if (method === "POST" && url.pathname === "/api/admin/autopost/pause") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const job = pauseAutopostJob(ensureAutopostJob());
    store.audit(admin.id, "autopost_paused", { jobId: job.id });
    store.save();
    return sendJson(res, 200, { job: autopostJobView(job) });
  }

  if (method === "POST" && url.pathname === "/api/admin/autopost/reset") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const job = resetAutopostJob(ensureAutopostJob());
    store.audit(admin.id, "autopost_reset", { jobId: job.id });
    store.save();
    return sendJson(res, 200, { job: autopostJobView(job) });
  }

  if (method === "GET" && url.pathname === "/api/ads") {
    const user = requireAuth(req, res);
    if (!user) return;
    store.data.ads ||= [];
    const rows = user.role === "admin" ? store.data.ads : store.data.ads.filter((ad) => ad.active);
    return sendJson(res, 200, { ads: rows, pagination: { limit: 200, offset: 0, total: rows.length, nextOffset: null } });
  }

  if (method === "POST" && url.pathname === "/api/admin/ads") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const slot = String(body.slot || "").trim().slice(0, 40);
    const title = String(body.title || "").trim().slice(0, 120);
    const adBody = String(body.body || "").trim().slice(0, 320);
    const adUrl = normalizeExternalUrl(String(body.url || "").trim().slice(0, 500));
    const adImageUrl = normalizeExternalUrl(String(body.imageUrl || "").trim().slice(0, 2000));
    if (!slot || !title) return sendJson(res, 400, { error: "Slot and title are required" });
    if (!AD_SLOTS.has(slot)) return sendJson(res, 400, { error: "Invalid ad slot" });
    store.data.ads ||= [];
    const ad = {
      id: id("ad"),
      slot,
      title,
      body: adBody,
      url: adUrl,
      imageUrl: adImageUrl,
      active: body.active === false ? false : true,
      createdAt: now()
    };
    store.data.ads.push(ad);
    store.save();
    return sendJson(res, 201, { ad });
  }

  const adminAdToggleMatch = url.pathname.match(/^\/api\/admin\/ads\/([^/]+)\/toggle$/);
  if (method === "POST" && adminAdToggleMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    store.data.ads ||= [];
    const ad = store.data.ads.find((item) => item.id === adminAdToggleMatch[1]);
    if (!ad) return notFound(res);
    ad.active = !ad.active;
    store.save();
    return sendJson(res, 200, { ad });
  }

  const adminAdDeleteMatch = url.pathname.match(/^\/api\/admin\/ads\/([^/]+)$/);
  if (method === "DELETE" && adminAdDeleteMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    store.data.ads ||= [];
    store.data.ads = store.data.ads.filter((item) => item.id !== adminAdDeleteMatch[1]);
    store.save();
    return sendJson(res, 200, { ok: true });
  }

  if (method === "POST" && url.pathname === "/api/suggestions") {
    const user = requireAuth(req, res);
    if (!user) return;
    if (user.role === "admin") return sendJson(res, 403, { error: "Admins cannot submit suggestions" });
    if (user.status !== "verified") return sendJson(res, 403, { error: "Verification required before submitting suggestions" });
    const text = String(body.text || "").trim().slice(0, 1000);
    if (!text) return sendJson(res, 400, { error: "Suggestion text is required" });
    const suggestion = {
      id: id("sgg"),
      userId: user.id,
      text,
      status: "pending",
      createdAt: now()
    };
    store.data.suggestions.push(suggestion);
    store.audit(user.id, "suggestion_created", { suggestionId: suggestion.id });
    store.save();
    return sendJson(res, 201, { suggestion });
  }

  if (method === "GET" && url.pathname === "/api/admin/suggestions") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const all = [...store.data.suggestions].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const { items, pagination } = paginate(all, url, { limit: 100, maxLimit: 200 });
    return sendJson(res, 200, { suggestions: items, pagination });
  }

  const adminSuggestionMatch = url.pathname.match(/^\/api\/admin\/suggestions\/([^/]+)$/);
  if (method === "POST" && adminSuggestionMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const suggestion = store.data.suggestions.find((item) => item.id === adminSuggestionMatch[1]);
    if (!suggestion) return notFound(res);
    if (String(suggestion.status || "").startsWith("responded::")) return sendJson(res, 400, { error: "Suggestion already responded" });
    const response = String(body.response || "").trim().slice(0, 280);
    if (!response) return sendJson(res, 400, { error: "Response is required" });
    suggestion.status = `responded::${response}`;
    suggestion.updatedAt = now();
    store.audit(admin.id, "suggestion_replied", { suggestionId: suggestion.id });
    store.save();
    return sendJson(res, 200, { suggestion });
  }

  if (method === "GET" && url.pathname === "/api/admin/verifications") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { items, pagination } = paginate(
      store.data.users.filter((user) => user.status === "pending_verification" && user.role === "student" && hasReviewableVerificationSubmission(user)),
      url,
      { limit: 50, maxLimit: 100 }
    );
    return sendJson(res, 200, { students: items.map((item) => userView(item, admin)), pagination });
  }

  const verifyMatch = url.pathname.match(/^\/api\/admin\/verifications\/([^/]+)$/);
  if (method === "POST" && verifyMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const user = store.findUserById(verifyMatch[1]);
    if (!user) return notFound(res);
    if (user.role !== "student") return sendJson(res, 400, { error: "Only student accounts can be verified" });
    if (user.role === "admin") return sendJson(res, 400, { error: "Cannot verify admin account" });
    if (user.status !== "pending_verification") return sendJson(res, 400, { error: "User is not pending verification" });
    if (!hasReviewableVerificationSubmission(user)) return sendJson(res, 400, { error: "Verification submission is incomplete" });
    const requestedDecision = String(body.decision || "").trim().toLowerCase();
    if (!VERIFICATION_DECISIONS.has(requestedDecision)) return sendJson(res, 400, { error: "Invalid verification decision" });
    const decision = requestedDecision === "approve" ? "verified" : "rejected";
    user.status = decision;
    user.updatedAt = now();
    store.data.notifications.push({ id: id("ntf"), userId: user.id, type: "verification", body: `Your verification was ${decision}.`, readAt: null, createdAt: now() });
    store.audit(admin.id, "verification_reviewed", { userId: user.id, decision });
    store.save();
    return sendJson(res, 200, { user: userView(user, admin) });
  }

  if (method === "GET" && url.pathname === "/api/admin/reports") {
    const user = requireAuth(req, res);
    if (!user) return;
    if (!canViewFlaggedReports(user)) return sendJson(res, 403, { error: "Moderator access required" }, req);
    const reportSource = user.role === "admin"
      ? store.data.reports
      : store.data.reports.filter((item) => reportTypeOf(item) === "post");
    const { items, pagination } = paginate(reportSource, url, { limit: 50, maxLimit: 100 });
    return sendJson(res, 200, { reports: items, pagination });
  }

  const moderatorReportMatch = url.pathname.match(/^\/api\/admin\/reports\/([^/]+)\/moderate$/);
  if (method === "POST" && moderatorReportMatch) {
    const actor = requireAuth(req, res);
    if (!actor) return;
    if (!canViewFlaggedReports(actor)) return sendJson(res, 403, { error: "Moderator access required" }, req);
    const report = store.data.reports.find((item) => item.id === moderatorReportMatch[1]);
    if (!report) return notFound(res);
    const reportType = reportTypeOf(report);
    const reportTargetId = reportTargetIdOf(report);
    if (reportType !== "post") return sendJson(res, 400, { error: "Only post reports can be moderated here" }, req);
    if (String(report.status || "pending") !== "pending") return sendJson(res, 400, { error: "Report already handled" }, req);
    const action = String(body.action || "").trim().toLowerCase();
    const reason = String(body.reason || "").trim().slice(0, MAX_REASON_LEN);
    if (!["warn", "request_delete"].includes(action)) return sendJson(res, 400, { error: "Invalid moderator action" }, req);
    if (!reason) return sendJson(res, 400, { error: "Reason is required" }, req);

    const targetPost = store.data.posts.find((item) => item.id === reportTargetId && !item.deletedAt);
    if (!targetPost?.authorId) return sendJson(res, 404, { error: "Report target post not found" }, req);
    const targetUser = store.findUserById(targetPost.authorId);
    if (!targetUser) return sendJson(res, 404, { error: "Report target user not found" }, req);
    if (targetUser.role === "admin") return sendJson(res, 400, { error: "Cannot moderate admin account" }, req);
    if (targetUser.id === actor.id) return sendJson(res, 400, { error: "Cannot moderate yourself via report actions" }, req);

    const actorName = String(actor.englishName || actor.email || "Moderator");
    if (action === "warn") {
      store.data.notifications.push({
        id: id("ntf"),
        userId: targetUser.id,
        type: "moderation",
        body: `Moderator warning from ${actorName}: ${reason}`,
        readAt: null,
        createdAt: now()
      });
      report.adminNotes = appendReportNote(report.adminNotes, `[Moderator Warning] ${actorName}: ${reason}`);
      report.status = "actioned";
      report.resolvedAt = now();
      store.audit(actor.id, "moderator_warning_sent", { reportId: report.id, targetUserId: targetUser.id });
    } else {
      const deleteNoteLine = `[Deletion Request] ${actorName}: ${reason}`;
      if (reportHasNote(report.adminNotes, deleteNoteLine)) return sendJson(res, 409, { error: "Duplicate deletion request already recorded" }, req);
      report.adminNotes = appendReportNote(report.adminNotes, deleteNoteLine);
      const admins = store.data.users.filter((item) => item.role === "admin");
      for (const admin of admins) {
        store.data.notifications.push({
          id: id("ntf"),
          userId: admin.id,
          type: "moderation",
          body: `Deletion request on flagged post ${reportTargetId} by ${actorName}: ${reason}`,
          readAt: null,
          createdAt: now()
        });
      }
      store.audit(actor.id, "moderator_delete_requested", { reportId: report.id, targetPostId: reportTargetId });
    }
    store.save();
    return sendJson(res, 200, { report }, req);
  }

  const reportMatch = url.pathname.match(/^\/api\/admin\/reports\/([^/]+)$/);
  if (method === "POST" && reportMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const report = store.data.reports.find((item) => item.id === reportMatch[1]);
    if (!report) return notFound(res);
    if (report.status && report.status !== "pending") return sendJson(res, 400, { error: "Report already handled" });
    const nextStatus = String(body.status || "resolved").trim().toLowerCase();
    if (!REPORT_STATUSES.has(nextStatus)) return sendJson(res, 400, { error: "Invalid report status" });
    report.status = nextStatus;
    if (Object.prototype.hasOwnProperty.call(body, "adminNotes")) {
      report.adminNotes = String(body.adminNotes || "").trim().slice(0, MAX_REASON_LEN);
    }
    report.resolvedAt = nextStatus === "pending" ? null : now();
    store.audit(admin.id, "report_reviewed", { reportId: report.id, status: report.status });
    store.save();
    return sendJson(res, 200, { report });
  }

  if (method === "GET" && url.pathname === "/api/admin/audit-logs") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { items, pagination } = paginate(store.data.auditLogs, url, { limit: 100, maxLimit: 500 });
    return sendJson(res, 200, { auditLogs: items, pagination });
  }

  if (method === "GET" && url.pathname === "/api/admin/bans") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { items, pagination } = paginate(store.data.bans, url, { limit: 100, maxLimit: 500 });
    const enriched = items.map((ban) => {
      const targetUser = store.findUserById(ban.userId);
      const adminUser = store.findUserById(ban.adminId);
      return {
        ...ban,
        targetName: targetUser ? `${targetUser.englishName} (${targetUser.chineseName})` : "Unknown",
        targetGrade: targetUser ? `G${targetUser.grade} C${targetUser.classNo}` : "-",
        adminName: adminUser ? adminUser.englishName : "Unknown"
      };
    });
    return sendJson(res, 200, { bans: enriched, pagination });
  }

  const banCheckMatch = url.pathname.match(/^\/api\/admin\/bans\/check\/([^/]+)$/);
  if (method === "GET" && banCheckMatch) {
    const user = requireAuth(req, res);
    if (!user) return;
    const targetUser = store.findUserById(banCheckMatch[1]);
    if (!targetUser) return notFound(res);
    const nowMs = Date.now();
    const activeBan = store.data.bans.find((ban) => {
      if (ban.userId !== targetUser.id) return false;
      if (ban.revokedAt) return false;
      const starts = new Date(ban.startsAt).getTime();
      if (starts > nowMs) return false;
      if (!ban.endsAt) return true;
      return new Date(ban.endsAt).getTime() > nowMs;
    });
    return sendJson(res, 200, { banned: Boolean(activeBan), ban: activeBan || null });
  }

  const banUserMatch = url.pathname.match(/^\/api\/admin\/bans\/([^/]+)\/user$/);
  if (method === "POST" && banUserMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const targetUser = store.findUserById(banUserMatch[1]);
    if (!targetUser) return notFound(res);
    if (targetUser.role === "admin") return sendJson(res, 400, { error: "Cannot ban admin account" });
    if (targetUser.status === "banned") return sendJson(res, 400, { error: "User is already banned" });
    const action = String(body.action || "warn");
    if (!["warn", "ban_temp", "ban_perm"].includes(action)) {
      return sendJson(res, 400, { error: "Invalid moderation action" });
    }
    const reason = String(body.reason || "Violation of community guidelines").slice(0, 500);
    let endsAt = null;
    let days = 7;
    if (action === "ban_temp") {
      const parsedDays = parseInt(String(body.days || "7"), 10);
      days = Number.isInteger(parsedDays) ? Math.max(1, Math.min(365, parsedDays)) : 7;
      endsAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    }
    if (action !== "warn") {
      targetUser.status = "banned";
      targetUser.updatedAt = now();
    }
    const ban = {
      id: id("ban"),
      userId: targetUser.id,
      adminId: admin.id,
      action,
      reason,
      startsAt: now(),
      endsAt,
      revokedAt: null,
      createdAt: now()
    };
    store.data.bans.unshift(ban);
    const notifBody = action === "warn"
      ? `You have received a warning from admin: ${reason}`
      : action === "ban_temp"
        ? `Your account has been temporarily suspended for ${days} days. Reason: ${reason}`
        : "Your account has been banned by admin review.";
    store.data.notifications.push({ id: id("ntf"), userId: targetUser.id, type: "moderation", body: notifBody, readAt: null, createdAt: now() });
    store.audit(admin.id, action === "warn" ? "user_warned" : (action === "ban_temp" ? "user_temp_banned" : "user_banned"), { userId: targetUser.id, action, reason, endsAt });
    store.save();
    return sendJson(res, 201, { ban });
  }

  const revokeBanMatch = url.pathname.match(/^\/api\/admin\/bans\/([^/]+)$/);
  if ((method === "DELETE" || method === "PATCH") && revokeBanMatch) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const ban = store.data.bans.find((item) => item.id === revokeBanMatch[1]);
    if (!ban) return notFound(res);
    if (ban.action === "warn") return sendJson(res, 400, { error: "Warnings cannot be revoked" });
    if (ban.revokedAt) return sendJson(res, 400, { error: "Ban already revoked" });
    ban.revokedAt = now();
    const targetUser = store.findUserById(ban.userId);
    if (targetUser) {
      if (targetUser.status === "banned") {
        targetUser.status = "verified";
        targetUser.updatedAt = now();
      }
      store.data.notifications.push({ id: id("ntf"), userId: targetUser.id, type: "moderation", body: "Your account suspension has been lifted.", readAt: null, createdAt: now() });
    }
    store.audit(admin.id, "ban_revoked", { banId: ban.id, userId: ban.userId });
    store.save();
    return sendJson(res, 200, { ban });
  }

  return notFound(res);
}

function serveStatic(req, res, url) {
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.resolve(STATIC_ROOT, `.${requested}`);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = mimeTypes[ext] || "application/octet-stream";
  const isHtml = ext === ".html" || contentType.startsWith("text/html");
  const cacheControl = isHtml
    ? "no-store"
    : "public, max-age=3600, stale-while-revalidate=300";
  if (!filePath.startsWith(STATIC_ROOT)) {
    return notFound(res);
  }
  fs.readFile(filePath, (error, data) => {
    if (error) return notFound(res);
    res.writeHead(200, {
      ...commonHeaders,
      "content-type": contentType,
      "cache-control": cacheControl
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if ((req.method || "GET") === "OPTIONS") {
      send(res, 204, "", {}, req);
      return;
    }
    if (!["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE"].includes(req.method || "")) {
      sendJson(res, 405, { error: "Method not allowed" }, req);
      return;
    }
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/upload/") || url.pathname.startsWith("/auth/facebook/")) {
      await handleApi(req, res, url);
      return;
    }
    serveStatic(req, res, url);
  } catch (error) {
    if (res.headersSent) return;
    const status = error.status || 500;
    const message = status >= 500 ? "Server error" : error.message;
    sendJson(res, status, { error: message }, req);
  }
});

setInterval(() => {
  instagramModules.then(([queue]) => queue.runQueue(queue.localQueue(store), instagramCredentials(),
    (id, commentId) => {
      const post = store.data.posts.find(p => p.id === id && canReadPost(p, null));
      if (!post || !commentId) return post;
      const commentsById = new Map((post.comments || []).filter(comment => !comment.deletedAt).map(comment => [comment.id, comment]));
      const seen = new Set();
      let currentId = commentId;
      while (currentId && !seen.has(currentId)) {
        seen.add(currentId);
        const comment = commentsById.get(currentId);
        if (!comment) return null;
        currentId = String(comment.replyTo || "");
      }
      return currentId ? null : post;
    }))
    .catch(() => console.error("Instagram queue tick failed"));
  try {
    tickAutopostJob();
  } catch (error) {
    console.error("Autopost tick failed", error);
  }
}, 60 * 1000);

server.listen(PORT, HOST, () => {
  console.log(`SHSID Social running at http://${HOST}:${PORT}`);
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});
