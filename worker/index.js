import { d1Queue, cleanedQueue, queueView, queueAction, runQueue } from "../server/instagram-queue.mjs";
import { loginUrl, exchangeConnection, mediaKey } from "../server/instagram-auth.mjs";
import { protectRequest, protectGlobalBudget, rejectDuplicate, rejection } from "./abuse-protection.mjs";
import { submissionAction, verificationEnabled, verifySubmission } from "./submission-verification.mjs";
export { BoardAbuseGuard } from './global-guard.mjs';
import { feedSnapshot } from './feed-snapshot.mjs';
import { runPostCleanup } from './post-cleanup.mjs';
import { uploadSizeError, rememberUpload, ownsUpload, partSizeLimit, validParts } from './upload-limits.mjs';
import { cachedRead, clearReadCache } from "./read-cache.mjs";
import { ensureReadIndexes } from "./database-indexes.mjs";
import { hashPassword, verifyPassword, isLegacyPassword, migrateOneLegacyPassword } from "./passwords.mjs";
import { runAdminAccountMigration } from './admin-account-migration.mjs';
import boardPrivacy from "../server/board-privacy.cjs";
import postSpam from '../server/post-spam.cjs';
import moderation from '../server/moderation.cjs';
import { ensureModerationSchema, withModeratorRole, hiddenPost, provisionModerator } from './moderation.mjs';
const { canHidePosts, moderatorRouteAllowed } = moderation;
const { privateBoardItem, uploadExtension } = boardPrivacy;
const { blockedPostReason } = postSpam;

const ALLOWED_ORIGINS = ["https://www.shsid.online", "https://shsid.online", "http://127.0.0.1:4173", "http://localhost:4173"];

const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const EMAIL_CODE_TTL_SECONDS = 15 * 60;
const EMAIL_CODE_MAX_ATTEMPTS = 5;
const OTP_LENGTH = 6;
const MAX_TEXT_LEN = 10000;
const MAX_NAME_LEN = 100;
const MAX_TITLE_LEN = 200;
const MAX_REASON_LEN = 1000;
const MAX_CATEGORY_LEN = 50;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const UPLOAD_TTL_SECONDS = 10 * 60;
const VERIFICATION_UPLOAD_TTL_SECONDS = 24 * 60 * 60;
const VERIFICATION_CHUNK_SIZE = 8 * 1024 * 1024;
const MULTIPART_CHUNK_SIZE = 8 * 1024 * 1024;
const AD_SLOTS = new Set(["top_banner", "feed_inline", "students_inline", "popup"]);
const REPORT_TARGET_TYPES = new Set(["post", "conversation", "comment", "user"]);
const REPORT_STATUSES = new Set(["pending", "dismissed", "actioned", "resolved"]);
const VERIFICATION_DECISIONS = new Set(["approve", "reject"]);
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
const ALLOWED_UPLOAD_TYPES = [
  "image/jpeg", "image/png", "image/gif", "image/webp",
  "video/mp4", "video/webm", "video/quicktime",
  "application/pdf"
];
let hasUsersProfilePhotoColumnCache = null;
let hasUsersAnonymousAccountColumnCache = null;
let hasPostsTitleColumnCache = null;
let hasPostsNumberColumnCache = null;
let hasPostsAdminAnonymousNumberColumnCache = null;
let hasPostsQuoteRefColumnCache = null;
let hasPostsOwnerTokenColumnCache = null;
let hasCommentsReplyToColumnCache = null;
let hasCommentsMediaColumnCache = null;
let hasCommentsOwnerTokenColumnCache = null;
let hasCommentsAdminAnonymousNumberColumnCache = null;
let hasCommentsLikesColumnCache = null;
let hasPostsEngagementColumnsCache = null;
let hasAdsTableCache = null;
let hasBoardGuestAliasesTableCache = null;
let hasAutopostJobsTableCache = null;
let hasNotificationTargetColumnsCache = null;

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "content-security-policy": "default-src 'self'; base-uri 'self'; frame-ancestors 'none'; img-src 'self' data: https: blob:; media-src 'self' https: blob:; connect-src 'self' https://www.shsid.online https://shsid.online; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; form-action 'self'"
};
const AUTH_RATE_WINDOW_MS = 15 * 60 * 1000;
const AUTH_RATE_MAX = 25;
const AUTH_START_EMAIL_WINDOW_SECONDS = 60;
const AUTH_START_EMAIL_MAX = 4;
const LOGIN_FAIL_WINDOW_SECONDS = 15 * 60;
const LOGIN_FAIL_MAX = 6;
const LOGIN_FAIL_LOCK_SECONDS = 20 * 60;
const authRateMap = new Map();
let authRateLastSweepAt = 0;
const DEFAULT_REPORT_MODERATOR_EMAILS = ["admin-2@shsid.online"];
const PUBLIC_BOARD_USER_EMAIL = "board-guest@system.local";

export default {
  async fetch(request, env) {
    if (env.BOARD_CLOSED === "true") {
      return Response.json({ error: "The board is temporarily closed while negotiations with the school are underway." },
        { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    const url = new URL(request.url);
    const path = url.pathname;
    const route = path.startsWith("/api/") ? path.slice(4) : path;
    const origin = getAllowedOrigin(request.headers.get("origin"));

    if (request.method === "OPTIONS") {
      return withCors(new Response(null, { status: 204 }), origin);
    }

    try {
      const action = submissionAction(request.method, route);
      const verify = Boolean(action && verificationEnabled(env));
      const blocked = await protectRequest(request, env, route, { deferContentBudget: verify });
      if (blocked) return withCors(blocked, origin);
      const verification = verify ? await verifySubmission(request, env, action) : {};
      if (verification.response) return withCors(verification.response, origin);
      const attachVisitor = response => {
        if (verification.cookie) response.headers.append('Set-Cookie', verification.cookie);
        return withCors(response, origin);
      };
      if (verify) {
        const budget = await protectGlobalBudget(request, env, route);
        if (budget) return attachVisitor(budget);
      }
      const response = await handleApi(request, env, url, route, origin, verification.visitor);
      if (!['GET', 'HEAD'].includes(request.method) && response.ok) clearReadCache(env.DB);
      return attachVisitor(response);
    } catch (error) {
      if (error.status === 403) return withCors(json({ error: 'Account access denied' }, 403), origin);
      console.error('API request failed', { category: String(error.message || '').includes('daily row read limit') ? 'database_quota' : 'request_error' });
      if (error.status === 413) return withCors(json({ error: 'Request is too large' }, 413), origin);
      if (String(error.message || '').includes("daily row read limit")) {
        return withCors(rejection(503, 'The board is temporarily unavailable. Please try again later.'), origin);
      }
      return withCors(json({ error: "Server error" }, 500), origin);
    }
  },

  async scheduled(controller, env, ctx) {
    if (env.BOARD_CLOSED === "true") return;
    const time = controller?.scheduledTime || Date.now();
    ctx.waitUntil(provisionModerator(env).catch(() => console.error('Moderator setup deferred; account not changed.')));
    ctx.waitUntil(runAdminAccountMigration(env).catch(() => console.error('Admin account migration deferred; retrying on the next scheduled tick.')));
    ctx.waitUntil(runPostCleanup(env).catch(error => console.error('Requested post cleanup deferred:', String(error.message || 'Unknown database error'))));
    ctx.waitUntil((async () => {
      if (await env.SESSIONS.get('security:migration-v2-complete')) return;
      await ensureReadIndexes(env.DB);
      // Invalidate the published credential, not merely its readable encoding.
      await env.DB.prepare("update users set password_hash = NULL where lower(email) = ? and password_hash is not NULL").bind('admin-2@shsid.online').run();
      if (!(await migrateOneLegacyPassword(env.DB))) await env.SESSIONS.put('security:migration-v2-complete', '1');
    })().catch(() => console.error('Security migration deferred; database unavailable.')));
    // Preserve the existing website queue's hourly tick.
    if (new Date(time).getUTCMinutes() === 0) ctx.waitUntil(runAutopostCron(env, time));
    ctx.waitUntil(instagramCredentials(env).then(credentials => runQueue(d1Queue(env.DB), credentials,
      (id, commentId) => instagramSourceExists(env, id, commentId), time)));
  }
};

async function instagramSourceExists(env, postId, commentId = "") {
  if (await hiddenPost(env, postId)) return null;
  const post = await env.DB.prepare("SELECT id FROM posts WHERE id=? AND deleted_at IS NULL").bind(postId).first();
  if (!post || !commentId) return post;
  const seen = new Set();
  let currentId = commentId;
  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const comment = await env.DB.prepare("SELECT reply_to FROM comments WHERE id=? AND post_id=? AND deleted_at IS NULL").bind(currentId, postId).first();
    if (!comment) return null;
    currentId = String(comment.reply_to || "");
  }
  return currentId ? null : post;
}

function getSecurityHeaders(options = {}) {
  if (options.allowOAuthFrame !== true) return { ...SECURITY_HEADERS };
  const headers = { ...SECURITY_HEADERS };
  delete headers["x-frame-options"];
  headers["content-security-policy"] = "default-src 'self' 'unsafe-inline'; base-uri 'self'; img-src 'self' data: https: blob:; media-src 'self' https: blob:; connect-src 'self' https://www.shsid.online https://shsid.online; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; form-action 'self'";
  return headers;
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

async function instagramCredentials(env) {
  if (env.INSTAGRAM_ACCESS_TOKEN && env.INSTAGRAM_USER_ID) return { token: env.INSTAGRAM_ACCESS_TOKEN, userId: env.INSTAGRAM_USER_ID };
  const stored = await env.SESSIONS.get("instagram-connection", "json");
  return stored && stored.expiresAt > Date.now() ? stored : null;
}

async function handleApi(request, env, url, route, origin, verifiedVisitor) {
  const method = request.method || "GET";
  if (method === 'GET' && route === '/posting-config') {
    return Response.json({ required: verificationEnabled(env), siteKey: env.TURNSTILE_SITE_KEY || '' }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const isBinaryUploadPut = method === "PUT" && (
    route.startsWith("/upload/") ||
    route.startsWith("/verification-upload/") ||
    route.startsWith("/multipart/")
  );
  const body = method === "GET" || method === "HEAD" || isBinaryUploadPut ? {} : await readJson(request);
  if (method === 'POST' && (route === '/posts' || /^\/posts\/[^/]+\/comments$/.test(route))) {
    if (blockedPostReason(route === '/posts' ? body.title : '', body.text)) return json({ error: 'This submission matches a blocked spam pattern' }, 400);
    const duplicate = await rejectDuplicate(env, route, body, request, verifiedVisitor);
    if (duplicate) return duplicate;
  }
  const authUser = await maybeAuthUser(request, env);
  if (authUser?.role === 'moderator' && !moderatorRouteAllowed(method, route)) return json({ error: 'Moderator accounts can only read the board and hide posts' }, 403);
  const scopedPost = route.match(/^\/posts\/([^/]+)(?:\/|$)/);
  if (scopedPost && method === 'DELETE' && !authUser && !await boardOwnerDigest(request)) return json({ error: 'Authentication required' }, 401);
  if (scopedPost && authUser?.role !== 'admin' && await hiddenPost(env, scopedPost[1])) return json({ error: 'Not found' }, 404);
  if (route.startsWith('/auth/') && String(body.email || '').trim().toLowerCase() === 'admin-2@shsid.online') {
    return json({ error: 'This account requires administrator-assisted credential recovery.' }, 403);
  }

  if (method === "GET" && route === "/health") {
    return json({ ok: true, service: "shsid-social-api", time: new Date().toISOString() }, 200);
  }

  if (method === "GET" && route === "/auth/facebook/start") {
    return json({ error: 'Start Instagram connection from the authenticated admin queue.' }, 403);
  }

  if (method === "GET" && route === "/auth/facebook/callback") {
    if (!url.searchParams.has('state')) return json({ error: 'Connection expired. Restart from the admin queue.' }, 400);
    if (url.searchParams.has("state")) {
      const state = url.searchParams.get("state");
      const cookie = request.headers.get("cookie") || "";
      if (!/^[a-f0-9-]{36}$/.test(state) || !cookie.split(";").some(c => c.trim() === `ig_state=${state}`) || !await env.SESSIONS.get(`ig-state:${state}`)) {
        return html(renderFacebookAuthPage({ ok: false, error: "Connection expired. Restart from the admin Instagram queue." }), 400);
      }
      await env.SESSIONS.delete(`ig-state:${state}`);
      try {
        if (!url.searchParams.get("code")) throw new Error("Instagram connection cancelled");
        const connection = await exchangeConnection(env, url.searchParams.get("code"));
        await env.SESSIONS.put("instagram-connection", JSON.stringify(connection));
        return html(renderFacebookAuthPage({ ok: true, account: connection.userId, message: "Return to the admin queue and refresh. Publishing remains paused until you start it." }), 200);
      } catch (error) {
        return html(renderFacebookAuthPage({ ok: false, error: error.message }), 400);
      }
    }
    if (!env.FACEBOOK_APP_ID || !env.FACEBOOK_APP_SECRET || !env.FACEBOOK_REDIRECT_URI) {
      return html(renderFacebookAuthPage({ ok: false, error: "Facebook login is not configured on this server" }), 500, { allowOAuthFrame: true });
    }
    const code = String(url.searchParams.get("code") || "").trim();
    if (!code) {
      return html(renderFacebookAuthPage({
        ok: false,
        error: "Missing code",
        detail: String(url.searchParams.get("error_message") || url.searchParams.get("error_reason") || url.searchParams.get("error") || "").trim() || null
      }), 400, { allowOAuthFrame: true });
    }

    const tokenUrl = new URL("https://graph.facebook.com/v26.0/oauth/access_token");
    tokenUrl.searchParams.set("client_id", String(env.FACEBOOK_APP_ID));
    tokenUrl.searchParams.set("client_secret", String(env.FACEBOOK_APP_SECRET));
    tokenUrl.searchParams.set("redirect_uri", String(env.FACEBOOK_REDIRECT_URI));
    tokenUrl.searchParams.set("code", code);

    const tokenRes = await fetch(tokenUrl);
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok) return html(renderFacebookAuthPage({ ok: false, error: "Token exchange failed", detail: tokenData }), 400, { allowOAuthFrame: true });

    const pagesUrl = new URL("https://graph.facebook.com/v26.0/me/accounts");
    pagesUrl.searchParams.set("access_token", String(tokenData.access_token || ""));
    const pagesRes = await fetch(pagesUrl);
    const pagesData = await pagesRes.json();
    if (!pagesRes.ok) return html(renderFacebookAuthPage({ ok: false, error: "Failed to fetch pages", detail: pagesData }), 400, { allowOAuthFrame: true });

    return html(renderFacebookAuthPage({
      ok: true,
      connected: true,
      tokenType: tokenData.token_type || "",
      expiresIn: tokenData.expires_in || null,
      pages: sanitizeFacebookPages(pagesData.data)
    }), 200, { allowOAuthFrame: true });
  }

  if (method === "POST" && route === "/upload-url") {
    const fileName = safeName(String(body.fileName || "").trim());
    const contentType = String(body.contentType || "application/octet-stream").trim().toLowerCase();
    const purpose = String(body.purpose || "media").trim().toLowerCase();
    if (!fileName) return json({ error: "fileName is required" }, 400);
    if (purpose === "verification") {
      if (!(await maybeAuthUser(request, env))) return json({ error: 'Authentication required' }, 401);
      if (!contentType.startsWith("video/")) return json({ error: "Verification upload must be a video file" }, 415);
    } else if (!ALLOWED_UPLOAD_TYPES.includes(contentType)) {
      return json({ error: "Unsupported file type" }, 415);
    }

    const key = `${purpose === "verification" ? "verification" : "uploads"}/${crypto.randomUUID()}${uploadExtension(contentType)}`;
    const expiresAt = Math.floor(Date.now() / 1000) + (purpose === "verification" ? VERIFICATION_UPLOAD_TTL_SECONDS : UPLOAD_TTL_SECONDS);
    const uploadSecret = requireUploadSigningSecret(env);
    const token = await signToken(uploadSecret, `${key}:${expiresAt}`);
    const uploadUrl = `${url.origin}/upload/${encodeURIComponent(key)}?exp=${expiresAt}&token=${token}`;
    const mediaUrl = `${url.origin}/api/media/${encodeURIComponent(key)}`;
    return json({ key, uploadUrl, mediaUrl, method: "PUT", headers: { "content-type": contentType } }, 200);
  }

  if (method === "POST" && route === "/verification-upload/init") {
    const authUser = await maybeAuthUser(request, env);
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const fileName = safeName(String(body.fileName || "").trim());
    const contentType = String(body.contentType || "").trim().toLowerCase();
    if (!fileName) return json({ error: "fileName is required" }, 400);
    if (!contentType.startsWith("video/")) return json({ error: "Verification upload must be a video file" }, 415);
    const key = `verification/${crypto.randomUUID()}${uploadExtension(contentType)}`;
    const upload = await env.R2_BUCKET.createMultipartUpload(key, {
      httpMetadata: { contentType }
    });
    await rememberUpload(env, key, upload.uploadId, authUser.id);
    await audit(env, authUser.id, "verification_upload_init", { contentType }, request);
    return json({ key, uploadId: upload.uploadId, chunkSize: VERIFICATION_CHUNK_SIZE }, 200);
  }

  if (method === "POST" && route === "/multipart/init") {
    const authUser = await maybeAuthUser(request, env);
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const fileName = safeName(String(body.fileName || "").trim());
    const contentType = String(body.contentType || "").trim().toLowerCase();
    const purpose = String(body.purpose || "media").trim().toLowerCase();
    if (!fileName) return json({ error: "fileName is required" }, 400);
    if (purpose === "verification") {
      if (!contentType.startsWith("video/")) return json({ error: "Verification upload must be a video file" }, 415);
    } else if (!ALLOWED_UPLOAD_TYPES.includes(contentType)) {
      return json({ error: "Unsupported file type" }, 415);
    }
    const prefix = purpose === "verification" ? "verification" : "uploads";
    const key = `${prefix}/${crypto.randomUUID()}${uploadExtension(contentType)}`;
    const upload = await env.R2_BUCKET.createMultipartUpload(key, {
      httpMetadata: { contentType }
    });
    await rememberUpload(env, key, upload.uploadId, authUser.id);
    return json({ key, uploadId: upload.uploadId, chunkSize: MULTIPART_CHUNK_SIZE }, 200);
  }

  const multipartPartMatch = route.match(/^\/multipart\/([^/]+)\/(\d+)$/);
  if (method === "PUT" && multipartPartMatch) {
    const sizeError = uploadSizeError(request, MAX_UPLOAD_BYTES);
    if (sizeError) return sizeError;
    const authUser = await maybeAuthUser(request, env);
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const uploadId = multipartPartMatch[1];
    const partNumber = Number(multipartPartMatch[2]);
    const key = String(url.searchParams.get("key") || "");
    if (!key || !uploadId || !partNumber) return json({ error: "Missing upload parameters" }, 400);
    if (!(await ownsUpload(env, key, uploadId, authUser.id))) return json({ error: 'Upload access denied; restart the upload.' }, 403);
    const partError = uploadSizeError(request, partSizeLimit(key, partNumber));
    if (partError) return partError;
    try {
      const upload = env.R2_BUCKET.resumeMultipartUpload(key, uploadId);
      const result = await upload.uploadPart(partNumber, request.body);
      return json({ ok: true, partNumber, etag: result.etag }, 200);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return json({ error: "Upload part failed" }, 502);
    }
  }

  if (method === "POST" && route === "/multipart/complete") {
    const authUser = await maybeAuthUser(request, env);
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const key = String(body.key || "");
    const uploadId = String(body.uploadId || "");
    const parts = Array.isArray(body.parts) ? body.parts : [];
    if (!key || !uploadId || !parts.length) return json({ error: "Missing completion payload" }, 400);
    if (!(await ownsUpload(env, key, uploadId, authUser.id))) return json({ error: 'Upload access denied; restart the upload.' }, 403);
    if (!validParts(key, parts)) return json({ error: 'Invalid upload parts' }, 400);
    try {
      const upload = env.R2_BUCKET.resumeMultipartUpload(key, uploadId);
      await upload.complete(parts.map((part) => ({
        partNumber: Number(part.partNumber),
        etag: String(part.etag)
      })));
      const mediaUrl = `${url.origin}/api/media/${encodeURIComponent(key)}`;
      return json({ ok: true, key, mediaUrl }, 200);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return json({ error: "Complete upload failed" }, 502);
    }
  }

  const verificationPartMatch = route.match(/^\/verification-upload\/([^/]+)\/(\d+)$/);
  if (method === "PUT" && verificationPartMatch) {
    const sizeError = uploadSizeError(request, MAX_UPLOAD_BYTES);
    if (sizeError) return sizeError;
    const authUser = await maybeAuthUser(request, env);
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const uploadId = verificationPartMatch[1];
    const partNumber = Number(verificationPartMatch[2]);
    const key = String(url.searchParams.get("key") || "");
    if (!key || !uploadId || !partNumber) return json({ error: "Missing upload parameters" }, 400);
    if (!key.startsWith("verification/")) return json({ error: "Invalid upload key" }, 400);
    if (!(await ownsUpload(env, key, uploadId, authUser.id))) return json({ error: 'Upload access denied; restart the upload.' }, 403);
    const partError = uploadSizeError(request, partSizeLimit(key, partNumber));
    if (partError) return partError;
    try {
      const upload = env.R2_BUCKET.resumeMultipartUpload(key, uploadId);
      const result = await upload.uploadPart(partNumber, request.body);
      return json({ ok: true, partNumber, etag: result.etag }, 200);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return json({ error: "Upload part failed" }, 502);
    }
  }

  if (method === "POST" && route === "/verification-upload/complete") {
    const authUser = await maybeAuthUser(request, env);
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const key = String(body.key || "");
    const uploadId = String(body.uploadId || "");
    const parts = Array.isArray(body.parts) ? body.parts : [];
    if (!key || !uploadId || !parts.length) return json({ error: "Missing completion payload" }, 400);
    if (!key.startsWith("verification/")) return json({ error: "Invalid upload key" }, 400);
    if (!(await ownsUpload(env, key, uploadId, authUser.id))) return json({ error: 'Upload access denied; restart the upload.' }, 403);
    if (!validParts(key, parts)) return json({ error: 'Invalid upload parts' }, 400);
    try {
      const upload = env.R2_BUCKET.resumeMultipartUpload(key, uploadId);
      await upload.complete(parts.map((part) => ({
        partNumber: Number(part.partNumber),
        etag: String(part.etag)
      })));
      const mediaUrl = `${url.origin}/api/media/${encodeURIComponent(key)}`;
      await audit(env, authUser.id, "verification_upload_completed", { key }, request);
      return json({ ok: true, key, mediaUrl }, 200);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await audit(env, authUser.id, "verification_upload_complete_failed", { key, detail: String(message || "").slice(0, 300) }, request);
      return json({ error: "Complete upload failed" }, 502);
    }
  }

  const uploadMatch = route.match(/^\/upload\/(.+)$/);
  if (method === "PUT" && uploadMatch) {
    const key = decodeURIComponent(uploadMatch[1]);
    const exp = Number(url.searchParams.get("exp") || "0");
    const token = String(url.searchParams.get("token") || "");
    if (!key || !exp || !token) return json({ error: "Missing upload signature parameters" }, 400);
    if (Math.floor(Date.now() / 1000) > exp) return json({ error: "Upload URL expired" }, 401);
    const uploadSecret = requireUploadSigningSecret(env);
    const expected = await signToken(uploadSecret, `${key}:${exp}`);
    if (!timingSafeEqual(token, expected)) return json({ error: "Invalid upload signature" }, 401);

    const isVerificationUpload = key.startsWith("verification/");
    const sizeError = uploadSizeError(request, isVerificationUpload ? 100 * 1024 * 1024 : MAX_UPLOAD_BYTES);
    if (sizeError) return sizeError;
    const contentType = (request.headers.get("content-type") || "application/octet-stream").toLowerCase();
    if (isVerificationUpload) {
      if (!contentType.startsWith("video/")) return json({ error: "Verification upload must be a video file" }, 415);
    } else if (!ALLOWED_UPLOAD_TYPES.includes(contentType)) {
      return json({ error: "Unsupported file type" }, 415);
    }

    try {
      const stored = await env.R2_BUCKET.put(key, request.body, { httpMetadata: { contentType }, onlyIf: new Headers({ 'If-None-Match': '*' }) });
      if (!stored) return json({ error: 'This upload was already completed. Request a new upload link.' }, 409);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const lower = message.toLowerCase();
      if (lower.includes("too large") || lower.includes("entity too large") || lower.includes("request body") || lower.includes("resource limits")) {
        return json({ error: "Verification video is too large for current Cloudflare upload limits. Please compress the file and try again." }, 413);
      }
      return json({ error: "Upload storage failed" }, 502);
    }
    return json({ ok: true, key }, 200);
  }

  const mediaMatch = route.match(/^\/media\/(.+)$/);
  if ((method === "GET" || method === "HEAD") && mediaMatch) {
    const key = decodeURIComponent(mediaMatch[1]);
    const privateMedia = key.startsWith('verification/');
    if (privateMedia) {
      const viewer = await maybeAuthUser(request, env);
      if (!viewer || viewer.role !== 'admin') return json({ error: 'Admin access required' }, 403);
    }
    const head = await env.R2_BUCKET.head(key);
    if (!head) return json({ error: "Not found" }, 404);
    const headers = new Headers();
    head.writeHttpMetadata(headers);
    headers.set("etag", head.httpEtag);
    headers.set("cache-control", privateMedia ? "private, no-store" : "public, max-age=3600");
    headers.set('x-content-type-options', 'nosniff');
    headers.set('referrer-policy', 'no-referrer');
    headers.set('content-security-policy', "sandbox; default-src 'none'");
    const mediaType = String(headers.get('content-type') || '').split(';')[0];
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'].includes(mediaType)) {
      headers.set('content-disposition', 'attachment');
    }
    headers.set("accept-ranges", "bytes");

    const range = parseRangeHeader(request.headers.get("range"), head.size);
    if (range?.invalid) {
      headers.set("content-range", `bytes */${head.size}`);
      return new Response(null, { status: 416, headers });
    }
    if (range) {
      const length = range.end - range.start + 1;
      headers.set("content-length", String(length));
      headers.set("content-range", `bytes ${range.start}-${range.end}/${head.size}`);
      if (method === "HEAD") return new Response(null, { status: 206, headers });
      const object = await env.R2_BUCKET.get(key, { range: { offset: range.start, length } });
      if (!object) return json({ error: "Not found" }, 404);
      return new Response(object.body, { status: 206, headers });
    }

    headers.set("content-length", String(head.size));
    if (method === "HEAD") return new Response(null, { status: 200, headers });
    const object = await env.R2_BUCKET.get(key);
    if (!object) return json({ error: "Not found" }, 404);
    return new Response(object.body, { status: 200, headers });
  }

  if (method === "POST" && route === "/auth/start") {
    if (isAuthRateLimited(request, "auth_start")) return json({ error: "Too many requests. Please try again later." }, 429);
    const email = String(body.email || "").trim().toLowerCase();
    if (email.length > 254) return json({ error: "Email address too long" }, 400);
    if (!isEmailAddress(email)) return json({ error: "Enter a valid email address" }, 400);
    const emailThrottle = await trackAuthStartEmailThrottle(env, email);
    if (emailThrottle.limited) return json({ error: `Too many code requests for this email. Try again in ${emailThrottle.retryAfterSeconds}s.` }, 429);

    let user = await getUserByEmail(env, email);
    if (!user) {
      const supportsProfilePhoto = await hasUsersProfilePhotoColumn(env);
      user = {
        id: id("usr"),
        email,
        password_hash: null,
        role: "student",
        status: "draft",
        english_name: "",
        chinese_name: "",
        grade: null,
        class_no: null,
        bio: "",
        profile_photo: "",
        verification_video: "",
        created_at: now(),
        updated_at: now()
      };
      if (supportsProfilePhoto) {
        await env.DB.prepare(`insert into users (id, email, password_hash, role, status, english_name, chinese_name, grade, class_no, bio, profile_photo, verification_video, created_at, updated_at)
          values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(user.id, user.email, user.password_hash, user.role, user.status, user.english_name, user.chinese_name, user.grade, user.class_no, user.bio, user.profile_photo, user.verification_video, user.created_at, user.updated_at)
          .run();
      } else {
        await env.DB.prepare(`insert into users (id, email, password_hash, role, status, english_name, chinese_name, grade, class_no, bio, verification_video, created_at, updated_at)
          values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(user.id, user.email, user.password_hash, user.role, user.status, user.english_name, user.chinese_name, user.grade, user.class_no, user.bio, user.verification_video, user.created_at, user.updated_at)
          .run();
      }
      await ensureAnonymousAccountForUser(env, user);
    }

    if (user.password_hash) {
      return json({ ok: true, hint: "login" }, 200);
    }

    const code = createVerificationCode();
    const codeHash = await sha256Hex(code);
    const key = `email:${email}`;
    await env.SESSIONS.put(key, JSON.stringify({ codeHash, attempts: 0, expiresAt: Date.now() + EMAIL_CODE_TTL_SECONDS * 1000 }), {
      expirationTtl: EMAIL_CODE_TTL_SECONDS
    });
    const emailResult = await sendVerificationEmail(env, email, code);
    return json({
      ok: true,
      hint: "verify",
      transport: emailResult.transport,
      ...(emailResult.transport === "log" ? { devCode: code } : {})
    }, 200);
  }

  if (method === "POST" && route === "/auth/verify-code") {
    if (isAuthRateLimited(request, "auth_verify")) return json({ error: "Too many requests. Please try again later." }, 429);
    const email = String(body.email || "").trim().toLowerCase();
    if (email.length > 254) return json({ error: "Email address too long" }, 400);
    if (!isEmailAddress(email)) return json({ error: "Enter a valid email address" }, 400);
    const code = normalizeVerificationCode(body.code);
    const key = `email:${email}`;
    const raw = await env.SESSIONS.get(key);
    if (!raw) return json({ error: "No verification code was requested for this email" }, 400);

    const record = JSON.parse(raw);
    if (Date.now() > Number(record.expiresAt || 0)) return json({ error: "Verification code expired" }, 400);
    if ((record.attempts || 0) >= EMAIL_CODE_MAX_ATTEMPTS) return json({ error: "Too many invalid attempts" }, 429);

    if (code.length !== OTP_LENGTH) return json({ error: "Invalid verification code" }, 400);
    const codeHash = await sha256Hex(code);
    if (codeHash !== record.codeHash) {
      record.attempts = (record.attempts || 0) + 1;
      await env.SESSIONS.put(key, JSON.stringify(record), { expirationTtl: EMAIL_CODE_TTL_SECONDS });
      return json({ error: "Invalid verification code" }, 400);
    }

    return json({ ok: true }, 200);
  }

  if (method === "POST" && route === "/auth/register") {
    if (isAuthRateLimited(request, "auth_register")) return json({ error: "Too many requests. Please try again later." }, 429);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const username = normalizeUsername(body.username);
    if (email.length > 254) return json({ error: "Email address too long" }, 400);
    if (!isEmailAddress(email)) return json({ error: "Enter a valid email address" }, 400);
    if (password.length < 8) return json({ error: "Password must be at least 8 characters" }, 400);
    if (password.length > 128) return json({ error: "Password too long" }, 400);
    if (!username) return json({ error: "Please choose a username" }, 400);

    const user = await getUserByEmail(env, email);
    if (!user) return json({ error: "No account setup was started for this email" }, 400);
    if (user.password_hash) return json({ error: 'Account already registered. Please sign in.' }, 409);

    const key = `email:${email}`;
    const raw = await env.SESSIONS.get(key);
    if (!raw) return json({ error: "No verification code was requested for this email" }, 400);
    const record = JSON.parse(raw);
    if (Date.now() > Number(record.expiresAt || 0)) return json({ error: "Verification code expired" }, 400);

    const code = normalizeVerificationCode(body.code);
    if (code.length !== OTP_LENGTH) return json({ error: "Invalid verification code" }, 400);
    const codeHash = await sha256Hex(code);
    if ((record.attempts || 0) >= EMAIL_CODE_MAX_ATTEMPTS) return json({ error: 'Too many invalid attempts' }, 429);
    if (codeHash !== record.codeHash) {
      record.attempts = (record.attempts || 0) + 1;
      await env.SESSIONS.put(key, JSON.stringify(record), { expirationTtl: EMAIL_CODE_TTL_SECONDS });
      return json({ error: "Invalid verification code" }, 400);
    }

    const usernameError = await validateStudentUsername(env, username, user);
    if (usernameError) return json({ error: usernameError.error }, usernameError.status);

    const passwordHash = await hashPassword(password);
    await env.DB.prepare("update users set password_hash = ?, english_name = ?, updated_at = ? where id = ?").bind(passwordHash, username, now(), user.id).run();
    await env.SESSIONS.delete(key);

    const fresh = await getUserById(env, user.id);
    const session = await createSession(env, fresh.id);
    await audit(env, fresh.id, "auth_register", { email: fresh.email }, request);
    return json({ user: await userView(env, fresh, fresh), session }, 201);
  }

  if (method === "POST" && route === "/auth/login") {
    if (isAuthRateLimited(request, "auth_login")) return json({ error: "Too many requests. Please try again later." }, 429);
    const identifier = String(body.identifier || body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!identifier || identifier.length > 254) return json({ error: "Enter a valid email or username" }, 400);
    const loginLock = await getLoginFailureLockState(env, request, identifier);
    if (loginLock.locked) return json({ error: `Too many failed login attempts. Try again in ${loginLock.retryAfterSeconds}s.` }, 429);
    if (password.length > 256) return json({ error: "Password too long" }, 400);
    const user = await getUserByLoginIdentifier(env, identifier);
    if (user?.status === 'banned') return json({ error: 'Account access denied' }, 403);
    if (!user || !user.password_hash) {
      await recordFailedLoginAttempt(env, request, identifier);
      return json({ error: "Invalid email/username or password" }, 401);
    }
    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      await recordFailedLoginAttempt(env, request, identifier);
      return json({ error: "Invalid email/username or password" }, 401);
    }

    await clearFailedLoginAttempts(env, request, identifier);
    if (isLegacyPassword(user.password_hash)) {
      const upgraded = await hashPassword(password);
      await env.DB.prepare('update users set password_hash=? where id=? and password_hash=?').bind(upgraded, user.id, user.password_hash).run();
    }
    const session = await createSession(env, user.id);
    await audit(env, user.id, "auth_login", { method: isEmailAddress(identifier) ? 'email' : 'username' }, request);
    return json({ user: await userView(env, user, user, { includeSocialCounts: body.compact !== true }), session }, 200);
  }

  if (method === "POST" && route === "/auth/logout") {
    const authUserForLogout = await maybeAuthUser(request, env);
    const token = getBearerToken(request);
    if (token) await env.SESSIONS.delete(`session:${await sha256Hex(token)}`);
    if (authUserForLogout?.id) await audit(env, authUserForLogout.id, "auth_logout", {}, request);
    return json({ ok: true }, 200);
  }

  if (route.startsWith("/admin/instagram")) {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    try {
      if (method === "POST" && route === "/admin/instagram/connect") {
        if (!env.FACEBOOK_APP_ID || !env.FACEBOOK_APP_SECRET || !env.FACEBOOK_REDIRECT_URI) return json({ error: "Meta app is not configured" }, 503);
        const state = crypto.randomUUID();
        await env.SESSIONS.put(`ig-state:${state}`, authUser.id, { expirationTtl: 600 });
        const response = json({ url: loginUrl(env, state) });
        response.headers.set("Set-Cookie", `ig_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600; Domain=shsid.online`);
        return response;
      }
      const repo = d1Queue(env.DB);
      const credentials = await instagramCredentials(env);
      if (method === "GET" && route === "/admin/instagram") return json({ queue: queueView(await cleanedQueue(repo), credentials) });
      const action = route.slice("/admin/instagram/".length);
      if (method !== "POST") return json({ error: "Not found" }, 404);
      let post;
      if (action === "add" || action === "replace") {
        post = await env.DB.prepare("SELECT id, category, post_number, title, deleted_at FROM posts WHERE id=? AND deleted_at IS NULL").bind(String(body.postId || "")).first();
        const commentId = String(body.commentId || "").trim();
        if (commentId) {
          const comment = await env.DB.prepare("SELECT id FROM comments WHERE id=? AND post_id=? AND deleted_at IS NULL").bind(commentId, String(body.postId || "")).first();
          if (!comment) return json({ error: "Reply is no longer available" }, 404);
        }
        const key = mediaKey(body.imageUrl, url.origin);
        const image = await env.R2_BUCKET.head(key);
        if (!image || image.httpMetadata?.contentType !== "image/jpeg" || image.size > 8 * 1024 * 1024) return json({ error: "Screenshot is missing or exceeds 8 MB" }, 400);
      }
      let job = await queueAction(repo, action, body, credentials, post, body.imageUrl);
      if (action === 'post-now') {
        await runQueue(repo, credentials, (id, commentId) => instagramSourceExists(env, id, commentId));
        job = await repo.read();
      }
      await audit(env, authUser.id, `instagram_${action}`, { postId: post?.id || null, commentId: String(body.commentId || "").trim() || null }, request);
      return json({ queue: queueView(job, credentials) });
    } catch (error) { return json({ error: error.message }, error.status || 400); }
  }

  if (method === "GET" && route === "/me") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    return json({ user: await userView(env, authUser, authUser) }, 200);
  }

  if (method === "GET" && route === "/me/verification-queue") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    if (authUser.role === "admin" || authUser.status === "verified") {
      return json({ pendingTotal: 0, ahead: 0, position: 0 }, 200);
    }
    const totalRow = await env.DB.prepare(`
      select count(*) as count
      from users
      where role='student'
        and status='pending_verification'
        and trim(coalesce(english_name, '')) != ''
        and grade between 1 and 12
        and class_no between 1 and 13
        and trim(coalesce(verification_video, '')) != ''
        and trim(coalesce(verification_video, '')) != 'pending-upload'
    `).first();
    const meRow = await env.DB.prepare("select created_at from users where id=? limit 1").bind(authUser.id).first();
    if (!meRow?.created_at) return json({ pendingTotal: Number(totalRow?.count || 0), ahead: 0, position: 0 }, 200);
    const aheadRow = await env.DB.prepare(`
      select count(*) as count
      from users
      where role='student'
        and status='pending_verification'
        and trim(coalesce(english_name, '')) != ''
        and grade between 1 and 12
        and class_no between 1 and 13
        and trim(coalesce(verification_video, '')) != ''
        and trim(coalesce(verification_video, '')) != 'pending-upload'
        and created_at < ?
    `).bind(meRow.created_at).first();
    const ahead = Number(aheadRow?.count || 0);
    const pendingTotal = Number(totalRow?.count || 0);
    return json({ pendingTotal, ahead, position: ahead + 1 }, 200);
  }

  if (method === "PATCH" && route === "/me/profile") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const englishName = normalizeUsername(body.englishName);
    const chineseName = String(body.chineseName || "").trim().slice(0, MAX_NAME_LEN);
    const grade = Number(body.grade);
    const classNo = Number(body.classNo);
    const bio = String(body.bio || "").trim().slice(0, MAX_TEXT_LEN);
    const profilePhoto = String(body.profilePhoto || "").trim().slice(0, 2000);
    if (!englishName || !Number.isInteger(grade) || grade < 1 || grade > 12 || !Number.isInteger(classNo) || classNo < 1 || classNo > 13) {
      return json({ error: "Please complete the missing profile details before saving" }, 400);
    }
    const profileNameError = await validateStudentUsername(env, englishName, authUser);
    if (profileNameError) return json({ error: profileNameError.error }, profileNameError.status);
    if (await hasUsersProfilePhotoColumn(env)) {
      await env.DB.prepare("update users set english_name=?, chinese_name=?, grade=?, class_no=?, bio=?, profile_photo=?, updated_at=? where id=?")
        .bind(englishName, chineseName, grade, classNo, bio, profilePhoto, now(), authUser.id)
        .run();
    } else {
      await env.DB.prepare("update users set english_name=?, chinese_name=?, grade=?, class_no=?, bio=?, updated_at=? where id=?")
        .bind(englishName, chineseName, grade, classNo, bio, now(), authUser.id)
        .run();
    }
    const updated = await getUserById(env, authUser.id);
    await audit(env, authUser.id, "profile_updated", {}, request);
    return json({ user: await userView(env, updated, updated) }, 200);
  }

  if (method === "POST" && route === "/auth/complete-profile") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const username = normalizeUsername(body.englishName || body.username || authUser.english_name);
    if (!username) {
      await audit(env, authUser.id, "profile_complete_failed", { reason: "missing_username" }, request);
      return json({ error: "Please choose a username" }, 400);
    }

    const usernameError = await validateStudentUsername(env, username, authUser);
    if (usernameError) {
      await audit(env, authUser.id, "profile_complete_failed", { reason: usernameError.duplicate ? "duplicate_username" : "reserved_username", duplicateUserId: usernameError.duplicate?.id || null }, request);
      return json({ error: usernameError.error }, usernameError.status);
    }

    await env.DB.prepare("update users set english_name=?, updated_at=? where id=?")
      .bind(username, now(), authUser.id)
      .run();

    const updated = await getUserById(env, authUser.id);
    await audit(env, authUser.id, "profile_completed", { status: updated?.status || "draft" }, request);
    return json({ user: await userView(env, updated, updated) }, 200);
  }

  if (method === "POST" && route === "/me/anonymous-verification") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const verificationVideo = String(body.verificationVideo || "").trim().slice(0, 200);
    if (!verificationVideo) return json({ error: "Verification video is required" }, 400);
    await env.DB.prepare("update users set verification_video=?, updated_at=? where id=?")
      .bind(verificationVideo, now(), authUser.id)
      .run();
    const updated = await getUserById(env, authUser.id);
    await audit(env, authUser.id, "anonymous_verification_submitted", {}, request);
    return json({ user: await userView(env, updated, updated) }, 200);
  }

  if (method === "GET" && route === "/students") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    if (authUser.status !== 'verified' && authUser.role !== 'admin') return json({ error: 'Verification required' }, 403);
    await ensureReadIndexes(env.DB);
    const { limit, offset } = pageParams(url, 30, 100);
    if (offset > 1000) return json({ error: 'Invalid page' }, 400);
    const rows = await env.DB.prepare(`
      select id, role, status, english_name, chinese_name, grade, class_no, bio, profile_photo, created_at, updated_at
      from users
      where role='student'
        and status='verified'
        and trim(coalesce(english_name, '')) != ''
        and grade between 1 and 12
        and class_no between 1 and 13
      order by created_at desc, id desc limit ? offset ?
    `).bind(limit + 1, offset).all();
    return json({ students: await Promise.all((rows.results || []).slice(0, limit).map((row) => userView(env, row, authUser, { includeSocialCounts: false }))), pagination: { limit, offset, total: null, nextOffset: (rows.results || []).length > limit ? offset + limit : null } }, 200);
  }

  if (method === "GET" && route === "/posts") {
    await ensureModerationSchema(env.DB);
    const snapshot = await feedSnapshot(url.searchParams.get('before'), env.UPLOAD_SIGNING_SECRET);
    if (!snapshot) return json({ error: 'Page expired. Refresh the board.' }, 400);
    await ensureReadIndexes(env.DB);
    const ownerDigest = await boardOwnerDigest(request);
    const { limit, offset } = pageParams(url, 10, 30);
    // Five-second snapshots let concurrent first-page visits share database work.
    const before = snapshot.before;
    if (!Number.isFinite(Date.parse(before)) || offset > 10000) return json({ error: 'Invalid page' }, 400);
    const adminView = authUser?.role === 'admin';
    const postRows = await cachedRead(env.DB, `feed:${adminView ? 'admin' : 'public'}:${before}:${limit}:${offset}`, () => env.DB.prepare(`select * from posts where deleted_at is null ${adminView ? '' : 'and not exists (select 1 from hidden_board_posts h where h.post_id=posts.id)'} and created_at <= ? order by sticky desc, created_at desc, id desc limit ? offset ?`).bind(before, limit + 1, offset).all());
    const viewContext = await boardViewContext(env);
    const hasMore = (postRows.results || []).length > limit;
    let rows = (postRows.results || []).slice(0, limit);
    // Recheck visibility outside the short-lived feed cache so a hide takes
    // effect across Worker isolates, not only the one that handled the action.
    const visibilityIds = [...new Set(rows.flatMap(p => [p.id, jsonObject(p.quote_ref)?.postId].filter(Boolean)))];
    const hiddenRows = visibilityIds.length ? await env.DB.prepare(`SELECT * FROM hidden_board_posts WHERE post_id IN (${visibilityIds.map(() => '?').join(',')})`).bind(...visibilityIds).all() : { results: [] };
    viewContext.hiddenPosts = new Map((hiddenRows.results || []).map(row => [row.post_id, row]));
    if (!adminView) rows = rows.filter(row => !viewContext.hiddenPosts.has(row.id));
    const postIds = rows.map((post) => post.id);
    const commentsByPostId = new Map();
    let commentRows = [];
    if (postIds.length) {
      const placeholders = postIds.map(() => "?").join(",");
      const comments = await cachedRead(env.DB, `comments:${postIds.join(',')}`, () => env.DB.prepare(`select * from comments where deleted_at is null and post_id in (${placeholders}) order by created_at asc`).bind(...postIds).all());
      commentRows = comments.results || [];
      for (const comment of commentRows) {
        const list = commentsByPostId.get(comment.post_id) || [];
        list.push(comment);
        commentsByPostId.set(comment.post_id, list);
      }
    }
    const authorIds = [...new Set([...rows, ...commentRows].map((item) => item.author_id).filter(Boolean))];
    viewContext.authorsById = new Map();
    if (authorIds.length) {
      const placeholders = authorIds.map(() => "?").join(",");
      const authors = await cachedRead(env.DB, `authors:${authorIds.join(',')}`, () => env.DB.prepare(`select * from users where id in (${placeholders})`).bind(...authorIds).all());
      viewContext.authorsById = new Map((authors.results || []).map((author) => [author.id, author]));
    }
    const posts = [];
    for (const post of rows) {
      posts.push(await boardPostView(env, post, authUser, ownerDigest, { results: commentsByPostId.get(post.id) || [] }, viewContext));
    }
    return json({
      posts,
      ...(url.searchParams.get('includeViewer') === '1' ? { viewer: await userView(env, authUser, authUser, { includeSocialCounts: false, roleResolved: true }) } : {}),
      pagination: { limit, offset, total: null, nextOffset: hasMore ? offset + limit : null, snapshot: snapshot.token }
    }, 200);
  }

  if (method === "GET" && route === "/admin/board-metadata") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    return json({ adminAnonymousNumbers: await adminAnonymousNumbersView(env) }, 200);
  }

  const visibilityMatch = route.match(/^\/posts\/([^/]+)\/(hide|restore)$/);
  if (method === 'POST' && visibilityMatch) {
    const restoring = visibilityMatch[2] === 'restore';
    if (!canHidePosts(authUser) || (restoring && authUser.role !== 'admin')) return json({ error: 'Not allowed' }, 403);
    await ensureModerationSchema(env.DB);
    const post = await env.DB.prepare('SELECT id FROM posts WHERE id=? AND deleted_at IS NULL').bind(visibilityMatch[1]).first();
    if (!post) return json({ error: 'Not found' }, 404);
    if (restoring) await env.DB.prepare('DELETE FROM hidden_board_posts WHERE post_id=?').bind(post.id).run();
    else await env.DB.prepare('INSERT OR IGNORE INTO hidden_board_posts (post_id,hidden_at,hidden_by) VALUES (?,?,?)').bind(post.id, now(), authUser.id).run();
    clearReadCache(env.DB);
    await audit(env, authUser.id, restoring ? 'post_restored' : 'post_hidden', { postId: post.id }, request);
    return json({ ok: true, postId: post.id, hidden: !restoring });
  }

  const postByIdMatch = route.match(/^\/posts\/([^/]+)$/);
  if (method === "GET" && postByIdMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const ownerDigest = await boardOwnerDigest(request);
    const post = await env.DB.prepare("select * from posts where id=? and deleted_at is null").bind(postByIdMatch[1]).first();
    if (!post) return json({ error: "Not found" }, 404);
    const comments = await env.DB.prepare("select * from comments where post_id = ? and deleted_at is null order by created_at asc").bind(post.id).all();
    const viewContext = await boardViewContext(env);
    return json({
      post: await boardPostView(env, post, authUser, ownerDigest, comments, viewContext)
    }, 200);
  }

  if (method === "POST" && route === "/posts") {
    if (authUser?.status === "banned") return json({ error: "Account banned" }, 403);
    const title = String(body.title || "").trim().slice(0, MAX_TITLE_LEN);
    const text = String(body.text || "").trim();
    if (blockedPostReason(title, text)) return json({ error: 'This post matches a blocked spam pattern' }, 400);
    const ownerDigest = await boardOwnerDigest(request);
    const actor = authUser || await ensureBoardGuestUser(env);
    if (hasTooManyMediaItems(body.media, 9)) return json({ error: "Posts can include at most 9 photos" }, 400);
    const media = sanitizeMediaItems(body.media, 9);
    const quoteRef = await sanitizeQuoteRef(env, body.quoteRef);
    if (!title && !text && media.length === 0 && !quoteRef) return json({ error: "Subject, text, media, or quote is required" }, 400);
    if (authUser) await ensureAnonymousAccountForUser(env, authUser);
    let postNumber;
    let requestedAnonymousNumber = null;
    try {
      const adminAnonymousNumber = body.anonymousAccountNumber || body.postNumber;
      requestedAnonymousNumber = authUser?.role === "admin" ? await ensureUsableAdminAnonymousAccountNumber(env, adminAnonymousNumber) : null;
      postNumber = await createPostNumber(env);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : String(error) }, error.status || 500);
    }

    const post = {
      id: id("pst"),
      author_id: actor.id,
      title,
      post_number: postNumber,
      admin_anonymous_account_number: requestedAnonymousNumber,
      category: sanitizeCategory(body.category),
      text: text.slice(0, MAX_TEXT_LEN),
      media: JSON.stringify(media),
      quote_ref: quoteRef ? JSON.stringify(quoteRef) : "",
      owner_token_digest: ownerDigest,
      likes: "[]",
      hearts: "[]",
      saved_by: "[]",
      anonymous: 1,
      sticky: 0,
      deleted_at: null,
      created_at: now()
    };

    const hasTitle = await hasPostsTitleColumn(env);
    const hasPostNumber = await hasPostsNumberColumn(env);
    const hasAdminAnonymousNumber = await hasPostsAdminAnonymousNumberColumn(env);
    const hasQuoteRef = await hasPostsQuoteRefColumn(env);
    const hasOwnerToken = await hasPostsOwnerTokenColumn(env);
    const hasEngagementColumns = await hasPostsEngagementColumns(env);
    if (hasTitle && hasPostNumber && hasAdminAnonymousNumber && hasQuoteRef && hasOwnerToken && hasEngagementColumns) {
      await env.DB.prepare("insert into posts (id, author_id, title, post_number, admin_anonymous_account_number, category, text, media, quote_ref, owner_token_digest, likes, hearts, saved_by, anonymous, sticky, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(post.id, post.author_id, post.title, post.post_number, post.admin_anonymous_account_number, post.category, post.text, post.media, post.quote_ref, post.owner_token_digest, post.likes, post.hearts, post.saved_by, post.anonymous, post.sticky, post.deleted_at, post.created_at)
        .run();
    } else if (hasTitle && hasPostNumber && hasQuoteRef && hasEngagementColumns) {
      await env.DB.prepare("insert into posts (id, author_id, title, post_number, category, text, media, quote_ref, likes, hearts, saved_by, anonymous, sticky, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(post.id, post.author_id, post.title, post.post_number, post.category, post.text, post.media, post.quote_ref, post.likes, post.hearts, post.saved_by, post.anonymous, post.sticky, post.deleted_at, post.created_at)
        .run();
    } else if (hasTitle && hasPostNumber && hasEngagementColumns) {
      await env.DB.prepare("insert into posts (id, author_id, title, post_number, category, text, media, likes, hearts, saved_by, anonymous, sticky, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(post.id, post.author_id, post.title, post.post_number, post.category, post.text, post.media, post.likes, post.hearts, post.saved_by, post.anonymous, post.sticky, post.deleted_at, post.created_at)
        .run();
    } else if (hasTitle && hasEngagementColumns) {
      await env.DB.prepare("insert into posts (id, author_id, title, category, text, media, likes, hearts, saved_by, anonymous, sticky, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(post.id, post.author_id, post.title, post.category, post.text, post.media, post.likes, post.hearts, post.saved_by, post.anonymous, post.sticky, post.deleted_at, post.created_at)
        .run();
    } else if (hasTitle) {
      await env.DB.prepare("insert into posts (id, author_id, title, category, text, media, likes, anonymous, sticky, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(post.id, post.author_id, post.title, post.category, post.text, post.media, post.likes, post.anonymous, post.sticky, post.deleted_at, post.created_at)
        .run();
    } else {
      await env.DB.prepare("insert into posts (id, author_id, category, text, media, likes, anonymous, sticky, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(post.id, post.author_id, post.category, post.text, post.media, post.likes, post.anonymous, post.sticky, post.deleted_at, post.created_at)
        .run();
    }
    await audit(env, actor.id, "post_created", { postId: post.id }, request);

    return json({
      post: await boardPostView(env, post, authUser, ownerDigest, { results: [] })
    }, 201);
  }

  const postLikeMatch = route.match(/^\/posts\/([^/]+)\/like$/);
  if (method === "POST" && postLikeMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const ownerDigest = await boardOwnerDigest(request);
    const row = await env.DB.prepare("select * from posts where id=? and deleted_at is null").bind(postLikeMatch[1]).first();
    if (!row) return json({ error: "Not found" }, 404);
    const likes = jsonArray(row.likes);
    const nextLikes = likes.includes(authUser.id) ? likes.filter((v) => v !== authUser.id) : [...likes, authUser.id];
    await env.DB.prepare("update posts set likes=? where id=?").bind(JSON.stringify(nextLikes), row.id).run();
    row.likes = JSON.stringify(nextLikes);
    if (!likes.includes(authUser.id) && row.author_id && row.author_id !== authUser.id) {
      try {
        const actorLabel = await anonymousAccountLabelForUserId(env, authUser.id);
        await createNotification(env, row.author_id, "post_bump", `${actorLabel} bumped your post ${notificationPostLabel(row)}.`, { postId: row.id });
      } catch (error) { console.error("Post bump notification failed", error); }
    }
    return json({ post: await boardPostView(env, row, authUser, ownerDigest) }, 200);
  }

  const postHeartMatch = route.match(/^\/posts\/([^/]+)\/heart$/);
  if (method === "POST" && postHeartMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const ownerDigest = await boardOwnerDigest(request);
    const row = await env.DB.prepare("select * from posts where id=? and deleted_at is null").bind(postHeartMatch[1]).first();
    if (!row) return json({ error: "Not found" }, 404);
    await hasPostsEngagementColumns(env);
    const hearts = jsonArray(row.hearts);
    const nextHearts = hearts.includes(authUser.id) ? hearts.filter((v) => v !== authUser.id) : [...hearts, authUser.id];
    await env.DB.prepare("update posts set hearts=? where id=?").bind(JSON.stringify(nextHearts), row.id).run();
    row.hearts = JSON.stringify(nextHearts);
    if (!hearts.includes(authUser.id) && row.author_id && row.author_id !== authUser.id) {
      try { await createNotification(env, row.author_id, "post_heart_public", `${notificationActorName(authUser)} hearted your post.`, { postId: row.id }); }
      catch (error) { console.error("Post heart notification failed", error); }
    }
    return json({ post: await boardPostView(env, row, authUser, ownerDigest) }, 200);
  }

  const postSaveMatch = route.match(/^\/posts\/([^/]+)\/save$/);
  if (method === "POST" && postSaveMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const ownerDigest = await boardOwnerDigest(request);
    const row = await env.DB.prepare("select * from posts where id=? and deleted_at is null").bind(postSaveMatch[1]).first();
    if (!row) return json({ error: "Not found" }, 404);
    await hasPostsEngagementColumns(env);
    const savedBy = jsonArray(row.saved_by);
    const nextSavedBy = savedBy.includes(authUser.id) ? savedBy.filter((v) => v !== authUser.id) : [...savedBy, authUser.id];
    await env.DB.prepare("update posts set saved_by=? where id=?").bind(JSON.stringify(nextSavedBy), row.id).run();
    row.saved_by = JSON.stringify(nextSavedBy);
    return json({ post: await boardPostView(env, row, authUser, ownerDigest) }, 200);
  }

  const postCommentMatch = route.match(/^\/posts\/([^/]+)\/comments$/);
  if (method === "POST" && postCommentMatch) {
    if (authUser?.status === "banned") return json({ error: "Account banned" }, 403);
    const ownerDigest = await boardOwnerDigest(request);
    const actor = authUser || await ensureBoardGuestUser(env);
    if (authUser) await ensureAnonymousAccountForUser(env, authUser);
    const text = String(body.text || "").trim();
    if (hasTooManyMediaItems(body.media, 5)) return json({ error: "Replies can include at most 5 photos" }, 400);
    const media = sanitizeMediaItems(body.media, 5);
    if (!text && media.length === 0) return json({ error: "Comment text or media is required" }, 400);
    const post = await env.DB.prepare("select * from posts where id=? and deleted_at is null").bind(postCommentMatch[1]).first();
    if (!post) return json({ error: "Not found" }, 404);
    const replyTo = String(body.replyTo || "").trim();
    let targetComment = null;
    if (replyTo) {
      targetComment = await env.DB.prepare("select * from comments where id=? and post_id=? and deleted_at is null").bind(replyTo, post.id).first();
      if (!targetComment) return json({ error: "Reply target not found" }, 400);
    }
    let requestedAnonymousNumber = null;
    try {
      requestedAnonymousNumber = authUser?.role === "admin" ? await ensureUsableAdminAnonymousAccountNumber(env, body.anonymousAccountNumber) : null;
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : String(error) }, error.status || 500);
    }
    const comment = {
      id: id("cmt"),
      post_id: post.id,
      author_id: actor.id,
      text: text.slice(0, MAX_TEXT_LEN),
      media: JSON.stringify(media),
      owner_token_digest: ownerDigest,
      admin_anonymous_account_number: requestedAnonymousNumber,
      likes: "[]",
      reply_to: replyTo || null,
      anonymous: 1,
      deleted_at: null,
      created_at: now()
    };
    const hasReplyTo = await hasCommentsReplyToColumn(env);
    const hasMedia = await hasCommentsMediaColumn(env);
    const hasOwnerToken = await hasCommentsOwnerTokenColumn(env);
    const hasAdminAnonymousNumber = await hasCommentsAdminAnonymousNumberColumn(env);
    const hasLikes = await hasCommentsLikesColumn(env);
    if (hasReplyTo && hasMedia && hasOwnerToken && hasAdminAnonymousNumber && hasLikes) {
      await env.DB.prepare("insert into comments (id, post_id, author_id, text, media, owner_token_digest, admin_anonymous_account_number, likes, reply_to, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(comment.id, comment.post_id, comment.author_id, comment.text, comment.media, comment.owner_token_digest, comment.admin_anonymous_account_number, comment.likes, comment.reply_to, comment.anonymous, comment.deleted_at, comment.created_at)
        .run();
    } else if (hasReplyTo && hasMedia && hasLikes) {
      await env.DB.prepare("insert into comments (id, post_id, author_id, text, media, likes, reply_to, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(comment.id, comment.post_id, comment.author_id, comment.text, comment.media, comment.likes, comment.reply_to, comment.anonymous, comment.deleted_at, comment.created_at)
        .run();
    } else if (hasReplyTo && hasMedia) {
      await env.DB.prepare("insert into comments (id, post_id, author_id, text, media, reply_to, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(comment.id, comment.post_id, comment.author_id, comment.text, comment.media, comment.reply_to, comment.anonymous, comment.deleted_at, comment.created_at)
        .run();
    } else if (hasMedia && hasLikes) {
      await env.DB.prepare("insert into comments (id, post_id, author_id, text, media, likes, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(comment.id, comment.post_id, comment.author_id, comment.text, comment.media, comment.likes, comment.anonymous, comment.deleted_at, comment.created_at)
        .run();
    } else if (hasReplyTo && hasLikes) {
      await env.DB.prepare("insert into comments (id, post_id, author_id, text, likes, reply_to, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(comment.id, comment.post_id, comment.author_id, comment.text, comment.likes, comment.reply_to, comment.anonymous, comment.deleted_at, comment.created_at)
        .run();
    } else if (hasReplyTo) {
      await env.DB.prepare("insert into comments (id, post_id, author_id, text, reply_to, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(comment.id, comment.post_id, comment.author_id, comment.text, comment.reply_to, comment.anonymous, comment.deleted_at, comment.created_at)
        .run();
    } else if (hasMedia) {
      await env.DB.prepare("insert into comments (id, post_id, author_id, text, media, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(comment.id, comment.post_id, comment.author_id, comment.text, comment.media, comment.anonymous, comment.deleted_at, comment.created_at)
        .run();
    } else if (hasLikes) {
      await env.DB.prepare("insert into comments (id, post_id, author_id, text, likes, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(comment.id, comment.post_id, comment.author_id, comment.text, comment.likes, comment.anonymous, comment.deleted_at, comment.created_at)
        .run();
    } else {
      await env.DB.prepare("insert into comments (id, post_id, author_id, text, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?)")
        .bind(comment.id, comment.post_id, comment.author_id, comment.text, comment.anonymous, comment.deleted_at, comment.created_at)
        .run();
    }
    await audit(env, actor.id, "comment_created", { postId: post.id, commentId: comment.id }, request);
    try { await notifyBoardComment(env, post, comment, targetComment, authUser); }
    catch (error) { console.error("Comment notification fanout failed", error); }

    return json({
      comment: await boardCommentView(env, comment, authUser, ownerDigest)
    }, 201);
  }

  const postCommentLikeMatch = route.match(/^\/posts\/([^/]+)\/comments\/([^/]+)\/like$/);
  if (method === "POST" && postCommentLikeMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    await hasCommentsLikesColumn(env);
    const postId = postCommentLikeMatch[1];
    const commentId = postCommentLikeMatch[2];
    const comment = await env.DB.prepare("select * from comments where id=? and post_id=? and deleted_at is null").bind(commentId, postId).first();
    if (!comment) return json({ error: "Not found" }, 404);
    const likes = jsonArray(comment.likes);
    const nextLikes = likes.includes(authUser.id) ? likes.filter((v) => v !== authUser.id) : [...likes, authUser.id];
    await env.DB.prepare("update comments set likes=? where id=?").bind(JSON.stringify(nextLikes), comment.id).run();
    comment.likes = JSON.stringify(nextLikes);
    const post = await env.DB.prepare("select * from posts where id=? and deleted_at is null").bind(postId).first();
    if (!post) return json({ error: "Not found" }, 404);
    const comments = await env.DB.prepare("select * from comments where post_id = ? and deleted_at is null order by created_at asc").bind(post.id).all();
    const ownerDigest = await boardOwnerDigest(request);
    return json({
      post: await boardPostView(env, post, authUser, ownerDigest, comments),
      comment: await boardCommentView(env, comment, authUser, ownerDigest)
    }, 200);
  }

  const postCommentDeleteMatch = route.match(/^\/posts\/([^/]+)\/comments\/([^/]+)$/);
  if (method === "DELETE" && postCommentDeleteMatch) {
    const ownerDigest = await boardOwnerDigest(request);
    if (!authUser && !ownerDigest) return json({ error: "Authentication required" }, 401);
    const postId = postCommentDeleteMatch[1];
    const commentId = postCommentDeleteMatch[2];
    const comment = await env.DB.prepare("select * from comments where id=? and post_id=? and deleted_at is null").bind(commentId, postId).first();
    if (!comment) return json({ error: "Not found" }, 404);
    if (!canDeleteDbItem(authUser, comment, ownerDigest)) return json({ error: "Not allowed to delete this comment" }, 403);
    await env.DB.prepare("update comments set deleted_at=? where id=?").bind(now(), comment.id).run();
    await audit(env, authUser?.id || comment.author_id, "comment_deleted", { postId, commentId }, request);
    return json({ ok: true }, 200);
  }

  const postMatch = route.match(/^\/posts\/([^/]+)$/);
  if (postMatch && (method === "PATCH" || method === "DELETE")) {
    const ownerDigest = await boardOwnerDigest(request);
    if (method === "PATCH" && (!authUser || authUser.role !== "admin")) return json({ error: "Admin access required" }, 403);
    if (method === "DELETE" && !authUser && !ownerDigest) return json({ error: "Authentication required" }, 401);
    const row = await env.DB.prepare("select * from posts where id=?").bind(postMatch[1]).first();
    if (!row || row.deleted_at) return json({ error: "Not found" }, 404);
    if (method === "DELETE") {
      if (!canDeleteDbItem(authUser, row, ownerDigest)) return json({ error: "Not allowed to delete this post" }, 403);
      await env.DB.prepare("update posts set deleted_at=? where id=?").bind(now(), row.id).run();
      await audit(env, authUser?.id || row.author_id, "post_deleted", { postId: row.id }, request);
      return json({ ok: true }, 200);
    }
    if (body.category !== undefined && (typeof body.category !== 'string' || !Object.hasOwn(BOARD_SLUGS, body.category))) return json({ error: "Invalid destination board" }, 400);
    if (body.category !== undefined) {
      const previousCategory = row.category;
      await env.DB.prepare("update posts set category=? where id=?").bind(body.category, row.id).run();
      row.category = body.category;
      await audit(env, authUser.id, "post_moved", { postId: row.id, from: previousCategory, to: row.category }, request);
    }
    if (body.sticky !== undefined) {
      await env.DB.prepare("update posts set sticky=? where id=?").bind(body.sticky ? 1 : 0, row.id).run();
      row.sticky = body.sticky ? 1 : 0;
      await audit(env, authUser.id, "post_sticky_updated", { postId: row.id, sticky: Boolean(row.sticky) }, request);
    }
    return json({ post: await boardPostView(env, row, authUser, ownerDigest) }, 200);
  }

  if (method === "POST" && route === "/reports") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const reason = String(body.reason || "").trim().slice(0, MAX_REASON_LEN);
    const targetType = String(body.targetType || "").trim().toLowerCase();
    const targetId = String(body.targetId || "").trim().slice(0, 100);
    if (!reason) return json({ error: "Report reason is required" }, 400);
    if (!REPORT_TARGET_TYPES.has(targetType)) return json({ error: "Invalid report target type" }, 400);
    if (!targetId) return json({ error: "Report target is required" }, 400);
    if (targetType === "post") {
      const targetPost = await env.DB.prepare("select id from posts where id=? and deleted_at is null").bind(targetId).first();
      if (!targetPost) return json({ error: "Report target not found" }, 404);
    }
    if (targetType === "comment") {
      const targetComment = await env.DB.prepare("select id from comments where id=? and deleted_at is null").bind(targetId).first();
      if (!targetComment) return json({ error: "Report target not found" }, 404);
    }
    if (targetType === "user") {
      const targetUser = await env.DB.prepare("select id from users where id=?").bind(targetId).first();
      if (!targetUser) return json({ error: "Report target not found" }, 404);
      if (targetUser.id === authUser.id) return json({ error: "Cannot report yourself" }, 400);
    }
    if (targetType === "conversation") {
      const targetConversation = await env.DB.prepare("select id from conversations where id=?").bind(targetId).first();
      if (!targetConversation) return json({ error: "Report target not found" }, 404);
      if (authUser.role !== "admin") {
        const memberRow = await env.DB.prepare("select members from conversations where id=?").bind(targetId).first();
        const members = jsonArray(memberRow?.members);
        if (!members.includes(authUser.id)) return json({ error: "Not allowed to report this conversation" }, 403);
      }
    }
    const duplicatePending = await env.DB.prepare("select id from reports where reporter_id=? and target_type=? and target_id=? and status='pending' limit 1")
      .bind(authUser.id, targetType, targetId)
      .first();
    if (duplicatePending) return json({ error: "Report already pending for this target" }, 409);
    const report = {
      id: id("rpt"),
      reporter_id: authUser.id,
      target_type: targetType,
      target_id: targetId,
      reason,
      status: "pending",
      admin_notes: "",
      resolved_at: null,
      created_at: now()
    };
    await env.DB.prepare("insert into reports (id, reporter_id, target_type, target_id, reason, status, admin_notes, resolved_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(report.id, report.reporter_id, report.target_type, report.target_id, report.reason, report.status, report.admin_notes, report.resolved_at, report.created_at)
      .run();
    await audit(env, authUser.id, "report_created", { reportId: report.id, targetType: report.target_type }, request);
    return json({ report }, 201);
  }

  if (method === "GET" && route === "/stories") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const rows = await env.DB.prepare("select * from stories where archived_at is null and expires_at > ? order by created_at desc").bind(now()).all();
    return json({ stories: (rows.results || []).map((s) => storyViewModel(s)), pagination: { limit: 100, offset: 0, total: (rows.results || []).length, nextOffset: null } }, 200);
  }

  if (method === "POST" && route === "/stories") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    if (authUser.status !== "verified" && authUser.role !== "admin") return json({ error: "Verification required" }, 403);
    const caption = String(body.caption || body.text || "").trim().slice(0, MAX_TEXT_LEN);
    const mediaUrl = normalizeExternalUrl(String(body.mediaUrl || "").trim().slice(0, 1000));
    const mediaType = String(body.mediaType || "").trim().slice(0, 120);
    if (!caption && !mediaUrl) return json({ error: "Story needs a caption, a photo/video, or both" }, 400);
    const packed = `__STORY__:${JSON.stringify({ caption, mediaUrl, mediaType })}`;
    const story = {
      id: id("sty"),
      author_id: authUser.id,
      text: packed,
      views: "[]",
      expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      archived_at: null,
      created_at: now()
    };
    await env.DB.prepare("insert into stories (id, author_id, text, views, expires_at, archived_at, created_at) values (?, ?, ?, ?, ?, ?, ?)")
      .bind(story.id, story.author_id, story.text, story.views, story.expires_at, story.archived_at, story.created_at)
      .run();
    await audit(env, authUser.id, "story_created", { storyId: story.id }, request);
    return json({ story: storyViewModel(story) }, 201);
  }

  const storyViewMatch = route.match(/^\/stories\/([^/]+)\/view$/);
  if (method === "POST" && storyViewMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const story = await env.DB.prepare("select * from stories where id=? and archived_at is null and expires_at > ?").bind(storyViewMatch[1], now()).first();
    if (!story) return json({ error: "Not found" }, 404);
    const views = jsonArray(story.views);
    if (!views.includes(authUser.id)) views.push(authUser.id);
    await env.DB.prepare("update stories set views=? where id=?").bind(JSON.stringify(views), story.id).run();
    story.views = JSON.stringify(views);
    return json({ story: storyViewModel(story) }, 200);
  }

  const storyDeleteMatch = route.match(/^\/stories\/([^/]+)$/);
  if (method === "DELETE" && storyDeleteMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const story = await env.DB.prepare("select * from stories where id=? and archived_at is null").bind(storyDeleteMatch[1]).first();
    if (!story) return json({ error: "Not found" }, 404);
    if (authUser.role !== "admin" && story.author_id !== authUser.id) return json({ error: "Forbidden" }, 403);
    await env.DB.prepare("update stories set archived_at=? where id=?").bind(now(), story.id).run();
    await audit(env, authUser.id, "story_deleted", { storyId: story.id }, request);
    return json({ ok: true }, 200);
  }

  if (method === "GET" && route === "/reels") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const { limit, offset } = pageParams(url, 10, 30);
    const rows = await env.DB.prepare("select * from reels order by created_at desc limit ? offset ?").bind(limit, offset).all();
    const totalRow = await env.DB.prepare("select count(*) as count from reels").first();
    const reels = [];
    for (const r of rows.results || []) {
      const commentCountRow = await env.DB.prepare("select count(*) as count from reel_comments where reel_id=? and deleted_at is null").bind(r.id).first();
      reels.push({
        ...r,
        likes: jsonArray(r.likes),
        authorId: r.author_id,
        videoUrl: r.video_url,
        createdAt: r.created_at,
        id: r.id,
        title: r.title,
        category: r.category,
        commentCount: Number(commentCountRow?.count || 0)
      });
    }
    const total = Number(totalRow?.count || 0);
    return json({ reels, pagination: { limit, offset, total, nextOffset: offset + limit < total ? offset + limit : null } }, 200);
  }

  if (method === "POST" && route === "/reels") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    if (authUser.status !== "verified" && authUser.role !== "admin") return json({ error: "Verification required" }, 403);
    const title = String(body.title || "").trim().slice(0, MAX_TITLE_LEN);
    if (!title) return json({ error: "Title is required" }, 400);
    const reel = {
      id: id("rel"),
      author_id: authUser.id,
      title,
      category: sanitizeCategory(body.category),
      video_url: normalizeExternalUrl(String(body.videoUrl || "").trim().slice(0, 2000)) || "pending-upload",
      likes: "[]",
      created_at: now()
    };
    await env.DB.prepare("insert into reels (id, author_id, title, category, video_url, likes, created_at) values (?, ?, ?, ?, ?, ?, ?)")
      .bind(reel.id, reel.author_id, reel.title, reel.category, reel.video_url, reel.likes, reel.created_at)
      .run();
    await audit(env, authUser.id, "reel_created", { reelId: reel.id }, request);
    return json({ reel: { ...reel, likes: [], authorId: reel.author_id, videoUrl: reel.video_url, createdAt: reel.created_at } }, 201);
  }

  const reelLikeMatch = route.match(/^\/reels\/([^/]+)\/like$/);
  if (method === "POST" && reelLikeMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const reel = await env.DB.prepare("select * from reels where id=?").bind(reelLikeMatch[1]).first();
    if (!reel) return json({ error: "Not found" }, 404);
    const likes = jsonArray(reel.likes);
    const nextLikes = likes.includes(authUser.id) ? likes.filter((v) => v !== authUser.id) : [...likes, authUser.id];
    await env.DB.prepare("update reels set likes=? where id=?").bind(JSON.stringify(nextLikes), reel.id).run();
    reel.likes = nextLikes;
    return json({ reel }, 200);
  }

  const reelCommentsMatch = route.match(/^\/reels\/([^/]+)\/comments$/);
  if (reelCommentsMatch && (method === "GET" || method === "POST")) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const reel = await env.DB.prepare("select id from reels where id=?").bind(reelCommentsMatch[1]).first();
    if (!reel) return json({ error: "Not found" }, 404);
    if (method === "GET") {
      const rows = await env.DB.prepare("select * from reel_comments where reel_id=? and deleted_at is null order by created_at asc").bind(reel.id).all();
      const comments = (rows.results || []).map((c) => ({
        id: c.id,
        reelId: c.reel_id,
        authorId: c.anonymous && authUser.role !== 'admin' && authUser.id !== c.author_id ? null : c.author_id,
        text: c.text,
        anonymous: Boolean(c.anonymous),
        createdAt: c.created_at
      }));
      return json({ comments, pagination: { limit: 500, offset: 0, total: comments.length, nextOffset: null } }, 200);
    }
    const text = String(body.text || "").trim();
    if (!text) return json({ error: "Comment text is required" }, 400);
    if (body.anonymous && !hasAnonymousFeatureAccess(authUser)) {
      return json({ error: "Upload your verification video in Settings before commenting anonymously" }, 403);
    }
    const comment = {
      id: id("rcm"),
      reel_id: reel.id,
      author_id: authUser.id,
      text: text.slice(0, MAX_TEXT_LEN),
      anonymous: body.anonymous ? 1 : 0,
      deleted_at: null,
      created_at: now()
    };
    await env.DB.prepare("insert into reel_comments (id, reel_id, author_id, text, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?)")
      .bind(comment.id, comment.reel_id, comment.author_id, comment.text, comment.anonymous, comment.deleted_at, comment.created_at)
      .run();
    await audit(env, authUser.id, "reel_comment_created", { reelId: reel.id, commentId: comment.id }, request);
    return json({
      comment: {
        id: comment.id,
        reelId: comment.reel_id,
        authorId: comment.author_id,
        text: comment.text,
        anonymous: Boolean(comment.anonymous),
        createdAt: comment.created_at
      }
    }, 201);
  }

  if (method === "GET" && route === "/conversations") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const rows = await env.DB.prepare("select * from conversations order by created_at desc").all();
    const conversations = [];
    for (const row of rows.results || []) {
      const members = jsonArray(row.members);
      if (authUser.role !== "admin" && !members.includes(authUser.id)) continue;
      const msgRows = await env.DB.prepare("select * from messages where conversation_id = ? and deleted_at is null order by created_at asc").bind(row.id).all();
      const convMeta = unpackConversationTitle(row.title);
      conversations.push({
        id: row.id,
        title: convMeta.title,
        settings: convMeta.settings,
        members,
        group: Boolean(row.is_group),
        createdAt: row.created_at,
        messages: (msgRows.results || []).map(row => messageViewModel(row, authUser))
      });
    }
    return json({ conversations, pagination: { limit: 100, offset: 0, total: conversations.length, nextOffset: null } }, 200);
  }

  if (method === "POST" && route === "/conversations") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    if (authUser.role !== "admin" && authUser.status !== "verified") return json({ error: "Verification required before messaging" }, 403);
    const memberIds = Array.isArray(body.memberIds) ? body.memberIds.map((v) => String(v || "").trim()).filter(Boolean) : [];
    const members = [...new Set([authUser.id, ...memberIds])];
    if (members.length < 2) return json({ error: "Select at least one other person to message" }, 400);
    if (members.length > 50) return json({ error: "Conversation has too many members" }, 400);
    const others = members.filter((memberId) => memberId !== authUser.id);
    for (const memberId of others) {
      const target = await getUserById(env, memberId);
      if (!target || (target.role !== "admin" && target.status !== "verified")) {
        return json({ error: "Only verified students or admins can be added to conversations" }, 400);
      }
    }
    const group = Boolean(body.group);
    if (!group && members.length !== 2) return json({ error: "Direct conversations must include exactly one other user" }, 400);
    if (!group) {
      const existingRows = await env.DB.prepare("select * from conversations where is_group=0").all();
      const existingDirect = (existingRows.results || []).find((row) => {
        const rowMembers = jsonArray(row.members);
        return rowMembers.length === 2 && rowMembers.includes(members[0]) && rowMembers.includes(members[1]);
      });
      if (existingDirect) {
        const existingMeta = unpackConversationTitle(existingDirect.title);
        return json({
          conversation: {
            id: existingDirect.id,
            title: existingMeta.title,
            settings: sanitizeConversationSettings(existingMeta.settings || {}, members),
            members,
            group: false,
            messages: [],
            createdAt: existingDirect.created_at
          }
        }, 200);
      }
    }

    let title = String(body.title || "").trim();
    if (!title) title = group ? "Group chat" : "Direct message";
    const settings = sanitizeConversationSettings(body.settings, members);
    const packedTitle = packConversationTitle(title, settings);

    const conversation = { id: id("cnv"), title: packedTitle, is_group: group ? 1 : 0, members: JSON.stringify(members), created_at: now() };
    await env.DB.prepare("insert into conversations (id, title, is_group, members, created_at) values (?, ?, ?, ?, ?)")
      .bind(conversation.id, conversation.title, conversation.is_group, conversation.members, conversation.created_at)
      .run();

    return json({ conversation: { id: conversation.id, title, settings, members, group, messages: [], createdAt: conversation.created_at } }, 201);
  }

  const convMatch = route.match(/^\/conversations\/([^/]+)$/);
  if (method === "PATCH" && convMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const conversation = await env.DB.prepare("select * from conversations where id=?").bind(convMatch[1]).first();
    if (!conversation) return json({ error: "Not found" }, 404);
    const members = jsonArray(conversation.members);
    if (authUser.role !== "admin" && !members.includes(authUser.id)) return json({ error: "Not found" }, 404);
    const currentMeta = unpackConversationTitle(conversation.title);
    const nextTitle = String(body.title || currentMeta.title || "").trim().slice(0, 120) || currentMeta.title || "Conversation";
    const nextSettings = sanitizeConversationSettings(body.settings || currentMeta.settings || {}, members);
    const packed = packConversationTitle(nextTitle, nextSettings);
    await env.DB.prepare("update conversations set title=? where id=?").bind(packed, conversation.id).run();
    return json({
      conversation: {
        id: conversation.id,
        title: nextTitle,
        settings: nextSettings,
        members,
        group: Boolean(conversation.is_group),
        createdAt: conversation.created_at
      }
    }, 200);
  }

  const convMsgMatch = route.match(/^\/conversations\/([^/]+)\/messages$/);
  if (convMsgMatch && (method === "GET" || method === "POST")) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const conversation = await env.DB.prepare("select * from conversations where id=?").bind(convMsgMatch[1]).first();
    if (!conversation) return json({ error: "Not found" }, 404);
    const members = jsonArray(conversation.members);
    if (authUser.role !== "admin" && !members.includes(authUser.id)) return json({ error: "Not found" }, 404);

    if (method === "GET") {
      const msgRows = await env.DB.prepare("select * from messages where conversation_id = ? and deleted_at is null order by created_at asc limit 500")
        .bind(conversation.id)
        .all();
      return json({ messages: (msgRows.results || []).map(row => messageViewModel(row, authUser)), pagination: { limit: 500, offset: 0, total: (msgRows.results || []).length, nextOffset: null } }, 200);
    }

    const text = String(body.text || "").trim();
    const media = Array.isArray(body.media) ? body.media.slice(0, 5) : [];
    if (!text && !media.length) return json({ error: "Message text or media is required" }, 400);
    if (body.anonymous && !hasAnonymousFeatureAccess(authUser)) {
      return json({ error: "Upload your verification video in Settings before sending anonymous messages" }, 403);
    }
    const message = { id: id("msg"), conversation_id: conversation.id, author_id: authUser.id, text: packMessagePayload(text, media), anonymous: body.anonymous ? 1 : 0, deleted_at: null, created_at: now() };
    await env.DB.prepare("insert into messages (id, conversation_id, author_id, text, anonymous, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?)")
      .bind(message.id, message.conversation_id, message.author_id, message.text, message.anonymous, message.deleted_at, message.created_at)
      .run();
    await audit(env, authUser.id, "message_created", { conversationId: conversation.id, messageId: message.id }, request);
    for (const memberId of members) {
      if (!memberId || memberId === authUser.id) continue;
      await createNotification(env, memberId, "message_new", 'You received a new message.');
    }

    return json({ message: messageViewModel(message, authUser) }, 201);
  }

  const followMatch = route.match(/^\/users\/([^/]+)\/follow$/);
  if (method === "POST" && followMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    if (authUser.role === "admin") return json({ error: "Admins cannot follow students" }, 403);
    if (authUser.role !== "admin" && authUser.status !== "verified") return json({ error: "Verification required before following" }, 403);
    const targetId = followMatch[1];
    if (targetId === authUser.id) return json({ error: "Cannot follow yourself" }, 400);
    const target = await getUserById(env, targetId);
    if (!target) return json({ error: "Student not found" }, 404);
    if (target.role === "admin") return json({ error: "Admins cannot be followed" }, 400);
    if (target.role !== "student") return json({ error: "Student not found" }, 404);
    if (target.status !== "verified") return json({ error: "Only verified students can be followed" }, 400);

    const exists = await env.DB.prepare("select 1 from follows where follower_id=? and following_id=?").bind(authUser.id, targetId).first();
    if (exists) await env.DB.prepare("delete from follows where follower_id=? and following_id=?").bind(authUser.id, targetId).run();
    else await env.DB.prepare("insert into follows (follower_id, following_id, created_at) values (?, ?, ?)").bind(authUser.id, targetId, now()).run();
    await audit(env, authUser.id, exists ? "unfollow" : "follow", { targetId }, request);
    return json({ user: await userView(env, authUser, authUser) }, 200);
  }

  const qnaMatch = route.match(/^\/users\/([^/]+)\/qna$/);
  if (qnaMatch && (method === "GET" || method === "POST")) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const profile = await getUserById(env, qnaMatch[1]);
    if (!profile) return json({ error: "Not found" }, 404);
    if (profile.role !== "student" || profile.status !== "verified") return json({ error: "Q&A is only available for verified students" }, 400);

    if (method === "GET") {
      const visibilityFilter = authUser.role === "admin" || authUser.id === profile.id ? null : "public";
      const rows = visibilityFilter
        ? await env.DB.prepare("select * from qna where profile_id=? and visibility='public' order by created_at desc").bind(profile.id).all()
        : await env.DB.prepare("select * from qna where profile_id=? order by created_at desc").bind(profile.id).all();
      const questions = (rows.results || []).map((r) => ({ id: r.id, profileId: r.profile_id, askerId: r.anonymous && authUser.role !== 'admin' && authUser.id !== r.asker_id ? null : r.asker_id, question: r.question, answer: r.answer, anonymous: Boolean(r.anonymous), visibility: r.visibility, createdAt: r.created_at }));
      return json({ questions, pagination: { limit: 100, offset: 0, total: questions.length, nextOffset: null } }, 200);
    }

    const question = String(body.question || "").trim().slice(0, MAX_TEXT_LEN);
    const visibility = String(body.visibility || "public").trim().toLowerCase();
    if (!question) return json({ error: "Question is required" }, 400);
    if (authUser.role !== "admin" && authUser.status !== "verified") return json({ error: "Verification required before asking questions" }, 403);
    if (profile.id === authUser.id) return json({ error: "You cannot ask yourself a question" }, 400);
    if (!["public", "private"].includes(visibility)) return json({ error: "Invalid visibility" }, 400);
    if (body.anonymous && !hasAnonymousFeatureAccess(authUser)) {
      return json({ error: "Upload your verification video in Settings before asking anonymous questions" }, 403);
    }
    const entry = {
      id: id("qna"),
      profile_id: profile.id,
      asker_id: authUser.id,
      question,
      answer: "",
      anonymous: body.anonymous ? 1 : 0,
      visibility,
      created_at: now()
    };
    await env.DB.prepare("insert into qna (id, profile_id, asker_id, question, answer, anonymous, visibility, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(entry.id, entry.profile_id, entry.asker_id, entry.question, entry.answer, entry.anonymous, entry.visibility, entry.created_at)
      .run();
    return json({ question: { id: entry.id, profileId: entry.profile_id, askerId: entry.asker_id, question: entry.question, answer: entry.answer, anonymous: Boolean(entry.anonymous), visibility: entry.visibility, createdAt: entry.created_at } }, 201);
  }

  const qnaAnswerMatch = route.match(/^\/qna\/([^/]+)\/answer$/);
  if (qnaAnswerMatch && method === "POST") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const entry = await env.DB.prepare("select * from qna where id=?").bind(qnaAnswerMatch[1]).first();
    if (!entry) return json({ error: "Not found" }, 404);
    if (authUser.role !== "admin" && authUser.id !== entry.profile_id) return json({ error: "Not allowed" }, 403);
    const answer = String(body.answer || "").trim().slice(0, MAX_TEXT_LEN);
    if (!answer) return json({ error: "Answer is required" }, 400);
    await env.DB.prepare("update qna set answer=? where id=?").bind(answer, entry.id).run();
    const updated = await env.DB.prepare("select * from qna where id=?").bind(entry.id).first();
    await audit(env, authUser.id, "qna_answered", { qnaId: entry.id, profileId: entry.profile_id }, request);
    if (entry.asker_id && entry.asker_id !== authUser.id) {
      await env.DB.prepare("insert into notifications (id, user_id, type, body, read_at, created_at) values (?, ?, ?, ?, ?, ?)")
        .bind(id("ntf"), entry.asker_id, "qna", "Your Q&A question got a reply.", null, now())
        .run();
    }
    return json({ question: { id: updated.id, profileId: updated.profile_id, askerId: updated.anonymous && authUser.role !== 'admin' && authUser.id !== updated.asker_id ? null : updated.asker_id, question: updated.question, answer: updated.answer, anonymous: Boolean(updated.anonymous), visibility: updated.visibility, createdAt: updated.created_at } }, 200);
  }

  if (method === "GET" && route === "/suggestions") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const rows = await env.DB.prepare("select * from suggestions where user_id=? order by created_at desc").bind(authUser.id).all();
    return json({ suggestions: rows.results || [], pagination: { limit: 100, offset: 0, total: (rows.results || []).length, nextOffset: null } }, 200);
  }

  if (method === "GET" && route === "/admin/autopost") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const job = await ensureAutopostJob(env);
    return json({ job: autopostJobView(job) }, 200);
  }

  if (method === "POST" && route === "/admin/autopost") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const job = await ensureAutopostJob(env);
    let updated;
    try {
      updated = await saveAutopostJob(env, job, body || {});
    } catch (error) {
      if (error.status === 400 || error.status === 409) {
        return json({ error: error.message }, error.status);
      }
      throw error;
    }
    await audit(env, authUser.id, "autopost_saved", { jobId: job.id, queueLength: autopostEntriesFromJob(updated).length }, request);
    return json({ job: autopostJobView(updated) }, 200);
  }

  if (method === "POST" && route === "/admin/autopost/start") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const job = await ensureAutopostJob(env);
    const updated = await startAutopostJob(env, job);
    await audit(env, authUser.id, "autopost_started", { jobId: job.id }, request);
    return json({ job: autopostJobView(updated) }, 200);
  }

  if (method === "POST" && route === "/admin/autopost/pause") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const job = await ensureAutopostJob(env);
    const updated = await pauseAutopostJob(env, job);
    await audit(env, authUser.id, "autopost_paused", { jobId: job.id }, request);
    return json({ job: autopostJobView(updated) }, 200);
  }

  if (method === "POST" && route === "/admin/autopost/reset") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const job = await ensureAutopostJob(env);
    const updated = await resetAutopostJob(env, job);
    await audit(env, authUser.id, "autopost_reset", { jobId: job.id }, request);
    return json({ job: autopostJobView(updated) }, 200);
  }

  if (method === "GET" && route === "/ads") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    await ensureAdsTable(env);
    const rows = authUser.role === "admin"
      ? await env.DB.prepare("select * from ads order by created_at desc").all()
      : await env.DB.prepare("select * from ads where active=1 order by created_at desc").all();
    const ads = (rows.results || []).map((row) => ({
      id: row.id,
      slot: row.slot,
      title: row.title,
      body: row.body,
      url: row.url || "",
      active: Boolean(row.active),
      createdAt: row.created_at
    }));
    return json({ ads, pagination: { limit: 200, offset: 0, total: ads.length, nextOffset: null } }, 200);
  }

  if (method === "POST" && route === "/admin/ads") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    await ensureAdsTable(env);
    const slot = String(body.slot || "").trim().slice(0, 40);
    const title = String(body.title || "").trim().slice(0, 120);
    const text = String(body.body || "").trim().slice(0, 320);
    const url = normalizeExternalUrl(String(body.url || "").trim().slice(0, 500));
    if (!slot || !title) return json({ error: "Slot and title are required" }, 400);
    if (!AD_SLOTS.has(slot)) return json({ error: "Invalid ad slot" }, 400);
    const ad = { id: id("ad"), slot, title, body: text, url, active: body.active === false ? 0 : 1, created_at: now() };
    await env.DB.prepare("insert into ads (id, slot, title, body, url, active, created_at) values (?, ?, ?, ?, ?, ?, ?)")
      .bind(ad.id, ad.slot, ad.title, ad.body, ad.url, ad.active, ad.created_at)
      .run();
    return json({ ad: { id: ad.id, slot: ad.slot, title: ad.title, body: ad.body, url: ad.url, active: Boolean(ad.active), createdAt: ad.created_at } }, 201);
  }

  const adminAdToggleMatch = route.match(/^\/admin\/ads\/([^/]+)\/toggle$/);
  if (method === "POST" && adminAdToggleMatch) {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    await ensureAdsTable(env);
    const row = await env.DB.prepare("select * from ads where id=?").bind(adminAdToggleMatch[1]).first();
    if (!row) return json({ error: "Not found" }, 404);
    const nextActive = row.active ? 0 : 1;
    await env.DB.prepare("update ads set active=? where id=?").bind(nextActive, row.id).run();
    return json({ ad: { id: row.id, slot: row.slot, title: row.title, body: row.body, url: row.url || "", active: Boolean(nextActive), createdAt: row.created_at } }, 200);
  }

  const adminAdDeleteMatch = route.match(/^\/admin\/ads\/([^/]+)$/);
  if (method === "DELETE" && adminAdDeleteMatch) {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    await ensureAdsTable(env);
    await env.DB.prepare("delete from ads where id=?").bind(adminAdDeleteMatch[1]).run();
    return json({ ok: true }, 200);
  }

  if (method === "POST" && route === "/suggestions") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    if (authUser.role === "admin") return json({ error: "Admins cannot submit suggestions" }, 403);
    if (authUser.status !== "verified") return json({ error: "Verification required before submitting suggestions" }, 403);
    const text = String(body.text || "").trim().slice(0, 1000);
    if (!text) return json({ error: "Suggestion text is required" }, 400);
    const suggestion = { id: id("sgg"), user_id: authUser.id, text, status: "pending", created_at: now() };
    await env.DB.prepare("insert into suggestions (id, user_id, text, status, created_at) values (?, ?, ?, ?, ?)")
      .bind(suggestion.id, suggestion.user_id, suggestion.text, suggestion.status, suggestion.created_at)
      .run();
    return json({ suggestion }, 201);
  }

  if (method === "GET" && route === "/admin/suggestions") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const rows = await env.DB.prepare("select * from suggestions order by created_at desc").all();
    return json({ suggestions: rows.results || [], pagination: { limit: 200, offset: 0, total: (rows.results || []).length, nextOffset: null } }, 200);
  }

  const adminSuggestionMatch = route.match(/^\/admin\/suggestions\/([^/]+)$/);
  if (method === "POST" && adminSuggestionMatch) {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const suggestion = await env.DB.prepare("select * from suggestions where id=?").bind(adminSuggestionMatch[1]).first();
    if (!suggestion) return json({ error: "Not found" }, 404);
    if (String(suggestion.status || "").startsWith("responded::")) return json({ error: "Suggestion already responded" }, 400);
    const responseText = String(body.response || "").trim().slice(0, 280);
    if (!responseText) return json({ error: "Response is required" }, 400);
    const status = `responded::${responseText}`;
    await env.DB.prepare("update suggestions set status=? where id=?").bind(status, suggestion.id).run();
    await env.DB.prepare("insert into notifications (id, user_id, type, body, read_at, created_at) values (?, ?, ?, ?, ?, ?)")
      .bind(id("ntf"), suggestion.user_id, "suggestion", `Admin replied to your suggestion: ${responseText}`, null, now())
      .run();
    await audit(env, authUser.id, "suggestion_responded", { suggestionId: suggestion.id }, request);
    const updated = await env.DB.prepare("select * from suggestions where id=?").bind(suggestion.id).first();
    return json({ suggestion: updated }, 200);
  }

  if (method === "GET" && route === "/notifications") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    await hasNotificationTargetColumns(env);
    const rows = await env.DB.prepare("select * from notifications where user_id=? order by created_at desc").bind(authUser.id).all();
    const notifications = (rows.results || []).map((n) => ({ id: n.id, userId: n.user_id, type: n.type || "notice", text: n.type === 'message_new' ? 'You received a new message.' : n.body || "", read: Boolean(n.read_at), postId: n.post_id || "", commentId: n.comment_id || "", createdAt: n.created_at }));
    return json({ notifications, pagination: { limit: 100, offset: 0, total: notifications.length, nextOffset: null } }, 200);
  }

  const notificationReadMatch = route.match(/^\/notifications\/([^/]+)\/read$/);
  if (method === "POST" && notificationReadMatch) {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    await env.DB.prepare("update notifications set read_at=? where id=? and user_id=?").bind(now(), notificationReadMatch[1], authUser.id).run();
    return json({ ok: true }, 200);
  }

  if (method === "POST" && route === "/notifications/read") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map((value) => String(value || "")).filter(Boolean))].slice(0, 100);
    for (const notificationId of ids) {
      await env.DB.prepare("update notifications set read_at=? where id=? and user_id=?").bind(now(), notificationId, authUser.id).run();
    }
    return json({ ok: true }, 200);
  }

  if (method === "POST" && route === "/notifications/read-all") {
    if (!authUser) return json({ error: "Authentication required" }, 401);
    await env.DB.prepare("update notifications set read_at=? where user_id=? and read_at is null").bind(now(), authUser.id).run();
    return json({ ok: true }, 200);
  }

  if (method === "GET" && route === "/admin/verifications") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const rows = await env.DB.prepare(`
      select *
      from users
      where status='pending_verification'
        and role='student'
        and trim(coalesce(english_name, '')) != ''
        and grade between 1 and 12
        and class_no between 1 and 13
        and trim(coalesce(verification_video, '')) != ''
        and trim(coalesce(verification_video, '')) != 'pending-upload'
      order by created_at desc
    `).all();
    return json({ students: await Promise.all((rows.results || []).map((u) => userView(env, u, authUser))), pagination: { limit: 100, offset: 0, total: (rows.results || []).length, nextOffset: null } }, 200);
  }

  const adminVerifyMatch = route.match(/^\/admin\/verifications\/([^/]+)$/);
  if (method === "POST" && adminVerifyMatch) {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const user = await getUserById(env, adminVerifyMatch[1]);
    if (!user) return json({ error: "Not found" }, 404);
    if (user.role !== "student") return json({ error: "Only student accounts can be verified" }, 400);
    if (user.role === "admin") return json({ error: "Cannot verify admin account" }, 400);
    if (user.status !== "pending_verification") return json({ error: "User is not pending verification" }, 400);
    if (!hasReviewableVerificationSubmission(user)) return json({ error: "Verification submission is incomplete" }, 400);
    const requestedDecision = String(body.decision || "").trim().toLowerCase();
    if (!VERIFICATION_DECISIONS.has(requestedDecision)) return json({ error: "Invalid verification decision" }, 400);
    const decision = requestedDecision === "approve" ? "verified" : "rejected";
    await env.DB.prepare("update users set status=?, updated_at=? where id=?").bind(decision, now(), user.id).run();
    await env.DB.prepare("insert into notifications (id, user_id, type, body, read_at, created_at) values (?, ?, ?, ?, ?, ?)")
      .bind(id("ntf"), user.id, "verification", `Your verification was ${decision}.`, null, now())
      .run();
    const updated = await getUserById(env, user.id);
    await audit(env, authUser.id, "verification_reviewed", { userId: user.id, decision }, request);
    return json({ user: await userView(env, updated, authUser) }, 200);
  }

  const adminBanMatch = route.match(/^\/admin\/users\/([^/]+)\/ban$/);
  if (method === "POST" && adminBanMatch) {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const user = await getUserById(env, adminBanMatch[1]);
    if (!user) return json({ error: "Not found" }, 404);
    if (user.role === "admin") return json({ error: "Cannot ban admin account" }, 400);
    await env.DB.prepare("update users set status='banned', updated_at=? where id=?").bind(now(), user.id).run();
    await env.DB.prepare("insert into notifications (id, user_id, type, body, read_at, created_at) values (?, ?, ?, ?, ?, ?)")
      .bind(id("ntf"), user.id, "moderation", "Your account has been banned by admin review.", null, now())
      .run();
    await audit(env, authUser.id, "user_banned", { userId: user.id }, request);
    const updated = await getUserById(env, user.id);
    return json({ user: await userView(env, updated, authUser) }, 200);
  }

  if (method === "GET" && route === "/admin/reports") {
    if (!authUser || !canViewFlaggedReports(authUser, env)) return json({ error: "Moderator access required" }, 403);
    const rows = authUser.role === "admin"
      ? await env.DB.prepare("select * from reports order by created_at desc").all()
      : await env.DB.prepare("select * from reports where target_type='post' order by created_at desc").all();
    return json({ reports: rows.results || [], pagination: { limit: 100, offset: 0, total: (rows.results || []).length, nextOffset: null } }, 200);
  }

  const moderatorReportMatch = route.match(/^\/admin\/reports\/([^/]+)\/moderate$/);
  if (method === "POST" && moderatorReportMatch) {
    if (!authUser || !canViewFlaggedReports(authUser, env)) return json({ error: "Moderator access required" }, 403);
    const report = await env.DB.prepare("select * from reports where id=?").bind(moderatorReportMatch[1]).first();
    if (!report) return json({ error: "Not found" }, 404);
    const reportType = String(report.target_type || report.targetType || "").trim().toLowerCase();
    const reportTargetId = String(report.target_id || report.targetId || "").trim();
    if (reportType !== "post") return json({ error: "Only post reports can be moderated here" }, 400);
    if (String(report.status || "pending") !== "pending") return json({ error: "Report already handled" }, 400);

    const action = String(body.action || "").trim().toLowerCase();
    const reason = String(body.reason || "").trim().slice(0, MAX_REASON_LEN);
    if (!["warn", "request_delete"].includes(action)) return json({ error: "Invalid moderator action" }, 400);
    if (!reason) return json({ error: "Reason is required" }, 400);

    const post = await env.DB.prepare("select id, author_id from posts where id=? and deleted_at is null").bind(reportTargetId).first();
    if (!post?.author_id) return json({ error: "Report target post not found" }, 404);
    const targetUser = await getUserById(env, post.author_id);
    if (!targetUser) return json({ error: "Report target user not found" }, 404);
    if (targetUser.role === "admin") return json({ error: "Cannot moderate admin account" }, 400);
    if (targetUser.id === authUser.id) return json({ error: "Cannot moderate yourself via report actions" }, 400);

    const actorName = String(authUser.english_name || authUser.email || "Moderator");
    if (action === "warn") {
      await env.DB.prepare("insert into notifications (id, user_id, type, body, read_at, created_at) values (?, ?, ?, ?, ?, ?)")
        .bind(id("ntf"), targetUser.id, "moderation", `Moderator warning from ${actorName}: ${reason}`, null, now())
        .run();
      const warningNote = appendReportNote(report.admin_notes, `[Moderator Warning] ${actorName}: ${reason}`);
      await env.DB.prepare("update reports set status=?, admin_notes=?, resolved_at=? where id=?")
        .bind("actioned", warningNote, now(), report.id)
        .run();
      await audit(env, authUser.id, "moderator_warning_sent", { reportId: report.id, targetUserId: targetUser.id }, request);
    } else {
      const deleteNoteLine = `[Deletion Request] ${actorName}: ${reason}`;
      if (reportHasNote(report.admin_notes, deleteNoteLine)) return json({ error: "Duplicate deletion request already recorded" }, 409);
      const requestNote = appendReportNote(report.admin_notes, deleteNoteLine);
      await env.DB.prepare("update reports set admin_notes=? where id=?").bind(requestNote, report.id).run();
      const adminRows = await env.DB.prepare("select id from users where role='admin'").all();
      for (const adminRow of (adminRows.results || [])) {
        if (!adminRow?.id) continue;
        await env.DB.prepare("insert into notifications (id, user_id, type, body, read_at, created_at) values (?, ?, ?, ?, ?, ?)")
          .bind(id("ntf"), adminRow.id, "moderation", `Deletion request on flagged post ${reportTargetId} by ${actorName}: ${reason}`, null, now())
          .run();
      }
      await audit(env, authUser.id, "moderator_delete_requested", { reportId: report.id, targetPostId: reportTargetId }, request);
    }

    const updated = await env.DB.prepare("select * from reports where id=?").bind(report.id).first();
    return json({ report: updated }, 200);
  }

  const adminReportMatch = route.match(/^\/admin\/reports\/([^/]+)$/);
  if (method === "POST" && adminReportMatch) {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const report = await env.DB.prepare("select * from reports where id=?").bind(adminReportMatch[1]).first();
    if (!report) return json({ error: "Not found" }, 404);
    if (report.status && report.status !== "pending") return json({ error: "Report already handled" }, 400);
    const status = String(body.status || "resolved").trim().toLowerCase();
    if (!REPORT_STATUSES.has(status)) return json({ error: "Invalid report status" }, 400);
    const hasAdminNotes = Object.prototype.hasOwnProperty.call(body, "adminNotes");
    const adminNotes = hasAdminNotes
      ? String(body.adminNotes || "").trim().slice(0, MAX_REASON_LEN)
      : String(report.admin_notes || "");
    const resolvedAt = status === "pending" ? null : now();
    await env.DB.prepare("update reports set status=?, admin_notes=?, resolved_at=? where id=?").bind(status, adminNotes, resolvedAt, report.id).run();
    report.status = status;
    report.admin_notes = adminNotes;
    report.resolved_at = resolvedAt;
    await audit(env, authUser.id, "report_reviewed", { reportId: report.id, status }, request);
    return json({ report }, 200);
  }

  if (method === "GET" && route === "/admin/audit-logs") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const rows = await env.DB.prepare("select * from audit_logs order by created_at desc limit 500").all();
    return json({ auditLogs: rows.results || [], pagination: { limit: 500, offset: 0, total: (rows.results || []).length, nextOffset: null } }, 200);
  }

  if (method === "GET" && route === "/admin/bans") {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const rows = await env.DB.prepare("select * from bans order by created_at desc").all();
    const bans = rows.results || [];
    const userIds = [...new Set(bans.flatMap((ban) => [ban.user_id, ban.admin_id]).filter(Boolean))];
    const usersById = new Map();
    if (userIds.length) {
      const placeholders = userIds.map(() => "?").join(",");
      const users = await env.DB.prepare(`select id, english_name, email from users where id in (${placeholders})`).bind(...userIds).all();
      for (const row of users.results || []) usersById.set(row.id, row);
    }
    const enriched = bans.map((ban) => {
      const target = usersById.get(ban.user_id);
      const admin = usersById.get(ban.admin_id);
      return {
        ...ban,
        targetName: String(target?.english_name || target?.email || "Unknown"),
        adminName: String(admin?.english_name || admin?.email || "Unknown")
      };
    });
    return json({ bans: enriched, pagination: { limit: 100, offset: 0, total: (rows.results || []).length, nextOffset: null } }, 200);
  }

  const banUserMatch = route.match(/^\/admin\/bans\/([^/]+)\/user$/);
  if (method === "POST" && banUserMatch) {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const targetRow = await env.DB.prepare("select * from users where id=?").bind(banUserMatch[1]).first();
    if (!targetRow) return json({ error: "Not found" }, 404);
    if (targetRow.role === "admin") return json({ error: "Cannot ban admin account" }, 400);
    if (targetRow.status === "banned") return json({ error: "User is already banned" }, 400);
    const action = String(body.action || "warn");
    if (!["warn", "ban_temp", "ban_perm"].includes(action)) return json({ error: "Invalid moderation action" }, 400);
    const reason = String(body.reason || "Violation of community guidelines").slice(0, 500);
    let endsAt = null;
    let days = 7;
    if (action === "ban_temp") {
      const parsedDays = parseInt(String(body.days || "7"), 10);
      days = Number.isInteger(parsedDays) ? Math.max(1, Math.min(365, parsedDays)) : 7;
      endsAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    }
    if (action !== "warn") {
      await env.DB.prepare("update users set status='banned', updated_at=? where id=?").bind(now(), targetRow.id).run();
    }
    const banId = id("ban");
    await env.DB.prepare("insert into bans (id, user_id, admin_id, action, reason, starts_at, ends_at, revoked_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(banId, targetRow.id, authUser.id, action, reason, now(), endsAt, null, now())
      .run();
    const notifBody = action === "warn"
      ? `You have received a warning from admin: ${reason}`
      : action === "ban_temp"
        ? `Your account has been temporarily suspended for ${days} days. Reason: ${reason}`
        : "Your account has been banned by admin review.";
    await env.DB.prepare("insert into notifications (id, user_id, type, body, read_at, created_at) values (?, ?, ?, ?, ?, ?)")
      .bind(id("ntf"), targetRow.id, "moderation", notifBody, null, now())
      .run();
    const auditAction = action === "warn" ? "user_warned" : (action === "ban_temp" ? "user_temp_banned" : "user_banned");
    await audit(env, authUser.id, auditAction, { userId: targetRow.id, action, reason, endsAt }, request);
    return json({ ban: { id: banId, userId: targetRow.id, adminId: authUser.id, action, reason, startsAt: now(), endsAt } }, 201);
  }

  const revokeBanMatch = route.match(/^\/admin\/bans\/([^/]+)$/);
  if ((method === "DELETE" || method === "PATCH") && revokeBanMatch) {
    if (!authUser || authUser.role !== "admin") return json({ error: "Admin access required" }, 403);
    const ban = await env.DB.prepare("select * from bans where id=?").bind(revokeBanMatch[1]).first();
    if (!ban) return json({ error: "Not found" }, 404);
    if (ban.action === "warn") return json({ error: "Warnings cannot be revoked" }, 400);
    if (ban.revoked_at) return json({ error: "Ban already revoked" }, 400);
    await env.DB.prepare("update bans set revoked_at=? where id=?").bind(now(), ban.id).run();
    await env.DB.prepare("update users set status='verified', updated_at=? where id=? and status='banned'").bind(now(), ban.user_id).run();
    await env.DB.prepare("insert into notifications (id, user_id, type, body, read_at, created_at) values (?, ?, ?, ?, ?, ?)")
      .bind(id("ntf"), ban.user_id, "moderation", "Your account suspension has been lifted.", null, now())
      .run();
    await audit(env, authUser.id, "ban_revoked", { banId: ban.id, userId: ban.user_id }, request);
    return json({ ban: { ...ban, revoked_at: now() } }, 200);
  }

  return json({ error: "Not found" }, 404);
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

function storyViewModel(row) {
  const text = String(row.text || "");
  if (text.startsWith("__STORY__:")) {
    try {
      const parsed = JSON.parse(text.slice("__STORY__:".length));
      return {
        ...row,
        views: jsonArray(row.views),
        storyType: "media",
        caption: String(parsed?.caption || ""),
        mediaUrl: String(parsed?.mediaUrl || ""),
        mediaType: String(parsed?.mediaType || "")
      };
    } catch {
      // fall through
    }
  }
  return {
    ...row,
    views: jsonArray(row.views),
    storyType: "text",
    caption: text,
    mediaUrl: "",
    mediaType: "",
    text
  };
}

function packMessagePayload(text, media) {
  const cleanText = String(text || "").trim().slice(0, MAX_TEXT_LEN);
  const normalizedMedia = (media || []).map((item) => ({
    url: normalizeExternalUrl(String(item?.url || "").trim().slice(0, 1000)),
    type: String(item?.type || "application/octet-stream").trim().slice(0, 120),
    name: String(item?.name || "").trim().slice(0, 260)
  })).filter((item) => item.url);
  if (!normalizedMedia.length) return cleanText;
  return `__MSG__:${JSON.stringify({ text: cleanText, media: normalizedMedia })}`;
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

async function sanitizeQuoteRef(env, value) {
  if (!value || typeof value !== "object") return null;
  const postId = String(value.postId || "").trim();
  if (!postId) return null;
  if (await hiddenPost(env, postId)) return null;
  const post = await env.DB.prepare("select * from posts where id=? and deleted_at is null").bind(postId).first();
  if (!post) return null;
  const boardSlug = `/${String(post.category || "board").trim().toLowerCase() || "board"}/`;
  const postNumber = Number(post.post_number);
  const label = `${boardSlug}${await anonymousAccountLabelForBoardRow(env, post) || "User"}${Number.isInteger(postNumber) ? `/No.${postNumber}` : ""}`;
  const excerptSource = String(post.text || post.title || jsonArray(post.media)?.[0]?.name || "").trim();
  return { type: "post", postId, label, excerpt: excerptSource.replace(/\s+/g, " ").slice(0, 180) };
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

function unpackMessagePayload(rawText) {
  const source = String(rawText || "");
  if (!source.startsWith("__MSG__:")) return { text: source, media: [] };
  try {
    const parsed = JSON.parse(source.slice("__MSG__:".length));
    return {
      text: String(parsed?.text || ""),
      media: Array.isArray(parsed?.media) ? parsed.media : []
    };
  } catch {
    return { text: source, media: [] };
  }
}

function messageViewModel(row, viewer) {
  const unpacked = unpackMessagePayload(row.text);
  return {
    id: row.id,
    authorId: row.anonymous && viewer?.role !== 'admin' && viewer?.id !== row.author_id ? null : row.author_id,
    text: unpacked.text,
    media: unpacked.media,
    anonymous: Boolean(row.anonymous),
    createdAt: row.created_at,
    deletedAt: row.deleted_at
  };
}

function sanitizeConversationSettings(raw, members) {
  const input = raw && typeof raw === "object" ? raw : {};
  const memberList = Array.isArray(members) ? members.map((id) => String(id || "").trim()).filter(Boolean) : [];
  const validMembers = new Set(memberList);
  const rawAnonUsers = Array.isArray(input.anonUserIds) ? input.anonUserIds.map((id) => String(id || "").trim()).filter(Boolean) : [];
  const anonUsers = memberList.length ? rawAnonUsers.filter((id) => validMembers.has(id)) : rawAnonUsers;
  return {
    forceAnonymousAll: Boolean(input.forceAnonymousAll),
    anonUserIds: [...new Set(anonUsers)],
    showMembers: input.showMembers !== false,
    allowStatusChange: input.allowStatusChange !== false
  };
}

function packConversationTitle(title, settings) {
  return `__CNV__:${JSON.stringify({ title: String(title || "").slice(0, 120), settings: sanitizeConversationSettings(settings) })}`;
}

function unpackConversationTitle(rawTitle) {
  const raw = String(rawTitle || "");
  if (!raw.startsWith("__CNV__:")) {
    return {
      title: raw || "Conversation",
      settings: sanitizeConversationSettings({}, [])
    };
  }
  try {
    const parsed = JSON.parse(raw.slice("__CNV__:".length));
    return {
      title: String(parsed?.title || "Conversation"),
      settings: sanitizeConversationSettings(parsed?.settings || {}, [])
    };
  } catch {
    return {
      title: raw,
      settings: sanitizeConversationSettings({}, [])
    };
  }
}

function fromDbPost(row) {
  const postNumber = Number(row.post_number);
  const quoteRef = jsonObject(row.quote_ref);
  return {
    id: row.id,
    authorId: row.author_id,
    title: row.title || "",
    postNumber: Number.isInteger(postNumber) && postNumber > 0 ? postNumber : null,
    adminAnonymousAccountNumber: Number.isInteger(Number(row.admin_anonymous_account_number)) ? Number(row.admin_anonymous_account_number) : null,
    category: row.category,
    text: row.text,
    media: jsonArray(row.media),
    quoteRef: quoteRef && quoteRef.postId ? quoteRef : null,
    likes: jsonArray(row.likes),
    hearts: jsonArray(row.hearts),
    savedBy: jsonArray(row.saved_by),
    anonymous: Boolean(row.anonymous),
    sticky: Boolean(row.sticky),
    deletedAt: row.deleted_at,
    createdAt: row.created_at
  };
}

function fromDbComment(row) {
  return {
    id: row.id,
    postId: row.post_id,
    authorId: row.author_id,
    text: row.text,
    media: jsonArray(row.media),
    adminAnonymousAccountNumber: Number.isInteger(Number(row.admin_anonymous_account_number)) ? Number(row.admin_anonymous_account_number) : null,
    likes: jsonArray(row.likes),
    replyTo: row.reply_to || null,
    anonymous: Boolean(row.anonymous),
    deletedAt: row.deleted_at,
    createdAt: row.created_at
  };
}

async function boardCommentView(env, row, authUser, ownerDigest = "", viewContext = null) {
  const context = viewContext || await boardViewContext(env);
  return {
    ...privateBoardItem(fromDbComment(row), authUser),
    anonymousLabel: await anonymousAccountLabelForBoardRow(env, row, context),
    canDelete: canDeleteDbItem(authUser, row, ownerDigest)
  };
}

async function boardPostView(env, row, authUser, ownerDigest = "", comments = null, viewContext = null) {
  const context = viewContext || await boardViewContext(env);
  const visibility = context.hiddenPosts ? context.hiddenPosts.get(row.id) : await hiddenPost(env, row.id);
  const quote = jsonObject(row.quote_ref);
  const quoteHidden = quote?.postId && (context.hiddenPosts ? context.hiddenPosts.has(quote.postId) : await hiddenPost(env, quote.postId));
  const commentRows = comments || await env.DB.prepare("select * from comments where post_id = ? and deleted_at is null order by created_at asc").bind(row.id).all();
  const shouldShowAuthor = !row.anonymous || authUser?.role === "admin";
  const author = shouldShowAuthor
    ? (context.authorsById?.get(row.author_id) || await getUserById(env, row.author_id))
    : null;
  const visibleAuthor = shouldShowAuthor ? await userView(env, author, authUser, { includeSocialCounts: false }) : null;
  return {
    ...privateBoardItem(fromDbPost(row), authUser),
    ...(quoteHidden && authUser?.role !== 'admin' ? { quoteRef: null } : {}),
    hidden: Boolean(visibility),
    ...(authUser?.role === 'admin' && visibility ? { hiddenAt: visibility.hidden_at, hiddenBy: visibility.hidden_by } : {}),
    canHide: canHidePosts(authUser),
    anonymousLabel: await anonymousAccountLabelForBoardRow(env, row, context),
    canDelete: canDeleteDbItem(authUser, row, ownerDigest),
    comments: await Promise.all((commentRows.results || []).map((comment) => boardCommentView(env, comment, authUser, ownerDigest, context))),
    author: visibleAuthor,
    adminAuthor: authUser?.role === "admin" ? visibleAuthor : undefined
  };
}

async function adminAnonymousNumbersView(env) {
  await hasPostsAdminAnonymousNumberColumn(env);
  await hasCommentsAdminAnonymousNumberColumn(env);
  const [postRows, commentRows] = await Promise.all([
    env.DB.prepare("select admin_anonymous_account_number as number from posts where admin_anonymous_account_number is not null").all(),
    env.DB.prepare("select admin_anonymous_account_number as number from comments where admin_anonymous_account_number is not null").all()
  ]);
  const numbers = new Set([...(postRows.results || []), ...(commentRows.results || [])]
    .map((row) => Number(row.number))
    .filter((number) => Number.isInteger(number) && number >= 1000 && number <= 9999));
  return [...numbers].sort((left, right) => left - right);
}

async function maybeAuthUser(request, env) {
  const token = getBearerToken(request);
  if (!token) return null;
  const digest = await sha256Hex(token);
  const userId = await env.SESSIONS.get(`session:${digest}`);
  if (!userId || userId === 'usr_12996ce2-2ca5-45c5-95d3-0b7b5151fb45') return null;
  const user = await getUserById(env, userId);
  if (user?.status === 'banned') throw Object.assign(new Error('Account banned'), { status: 403 });
  return user?.email?.toLowerCase() === 'admin-2@shsid.online' ? null : withModeratorRole(env, user);
}

function getBearerToken(request) {
  const auth = request.headers.get("authorization") || "";
  const [scheme, token] = auth.split(" ");
  if (scheme !== "Bearer" || !token) return null;
  return token.trim();
}

async function createSession(env, userId) {
  const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  const digest = await sha256Hex(token);
  await env.SESSIONS.put(`session:${digest}`, userId, { expirationTtl: SESSION_TTL_SECONDS });
  return { token, expiresAt };
}

async function getUserByEmail(env, email) {
  return env.DB.prepare("select * from users where email = ? limit 1").bind(email).first();
}

async function getUserByLoginIdentifier(env, identifier) {
  const value = String(identifier || '').trim().toLowerCase();
  if (isEmailAddress(value)) {
    if (value.endsWith('@system.local')) return null;
    return getUserByEmail(env, value);
  }
  if (!value || value.includes('@') || value.length > MAX_NAME_LEN) return null;
  const rows = await env.DB.prepare("select * from users where lower(trim(coalesce(english_name, ''))) = ? limit 2").bind(value).all();
  return (rows.results || []).length === 1 ? rows.results[0] : null;
}

async function getUserById(env, idValue) {
  return env.DB.prepare("select * from users where id = ? limit 1").bind(idValue).first();
}

async function ensureBoardGuestUser(env) {
  const existing = await getUserByEmail(env, PUBLIC_BOARD_USER_EMAIL);
  if (existing) return existing;
  const user = {
    id: id("usr"),
    email: PUBLIC_BOARD_USER_EMAIL,
    password_hash: null,
    role: "student",
    status: "verified",
    english_name: "Board Guest",
    chinese_name: "",
    grade: null,
    class_no: null,
    bio: "System guest account for public board posts.",
    profile_photo: "",
    verification_video: "",
    created_at: now(),
    updated_at: now()
  };
  if (await hasUsersProfilePhotoColumn(env)) {
    await env.DB.prepare(`insert into users (id, email, password_hash, role, status, english_name, chinese_name, grade, class_no, bio, profile_photo, verification_video, created_at, updated_at)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(user.id, user.email, user.password_hash, user.role, user.status, user.english_name, user.chinese_name, user.grade, user.class_no, user.bio, user.profile_photo, user.verification_video, user.created_at, user.updated_at)
      .run();
  } else {
    await env.DB.prepare(`insert into users (id, email, password_hash, role, status, english_name, chinese_name, grade, class_no, bio, verification_video, created_at, updated_at)
      values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(user.id, user.email, user.password_hash, user.role, user.status, user.english_name, user.chinese_name, user.grade, user.class_no, user.bio, user.verification_video, user.created_at, user.updated_at)
      .run();
  }
  await ensureAnonymousAccountForUser(env, user);
  return user;
}

async function runAutopostCron(env, scheduledTime = Date.now()) {
  await hasAutopostJobsTable(env);
  const job = await ensureAutopostJob(env, scheduledTime);
  if (!job || !Number(job.active)) return;
  if (job.finished_at) return;
  if (isAutopostQuietTime(scheduledTime)) {
    const resumeAt = isoFromMs(nextAllowedAutopostTime(scheduledTime));
    await env.DB.prepare("update autopost_jobs set next_post_at=?, updated_at=? where id=?")
      .bind(resumeAt, now(), job.id)
      .run();
    return;
  }
  const queue = autopostEntriesFromJob(job);
  const nextIndex = Number(job.next_index || 0);
  if (nextIndex >= queue.length) {
    await markAutopostFinished(env, job.id, scheduledTime);
    return;
  }
  const dueAt = Date.parse(String(job.next_post_at || ""));
  if (Number.isFinite(dueAt) && dueAt > scheduledTime) return;

  const entry = queue[nextIndex] || null;
  const postTitle = String(entry?.title || "").trim();
  const postText = String(entry?.text || "").trim();
  const postMedia = sanitizeMediaItems(entry?.media, 9);
  if (!postTitle && !postText && postMedia.length === 0) {
    await advanceAutopostJob(env, job, null, null, null, scheduledTime);
    return;
  }

  const post = await createAutopostBoardThread(env, {
    category: String(entry?.category || job.category || AUTPOST_CATEGORY).trim().toLowerCase() || AUTPOST_CATEGORY,
    ownerTokenDigest: String(job.owner_token_digest || ""),
    title: postTitle,
    text: postText,
    media: postMedia,
    requestedAnonymousNumber: entry?.requestedAnonymousNumber
  });
  await advanceAutopostJob(
    env,
    job,
    post?.id || null,
    Number.isInteger(Number(post?.post_number)) ? Number(post.post_number) : null,
    Number.isInteger(Number(post?.admin_anonymous_account_number)) ? Number(post.admin_anonymous_account_number) : null,
    scheduledTime
  );
}

async function createAutopostBoardThread(env, { category, ownerTokenDigest, title, text, media, requestedAnonymousNumber }) {
  const actor = await ensureBoardGuestUser(env);
  await hasPostsTitleColumn(env);
  await hasPostsNumberColumn(env);
  await hasPostsAdminAnonymousNumberColumn(env);
  await hasPostsQuoteRefColumn(env);
  await hasPostsOwnerTokenColumn(env);
  await hasPostsEngagementColumns(env);
  const postNumber = await createPostNumber(env);
  const adminAnonymousNumber = requestedAnonymousNumber || await createRandomAdminAnonymousAccountNumber(env);
  const post = {
    id: id("pst"),
    author_id: actor.id,
    title: String(title || "").trim().slice(0, MAX_TITLE_LEN),
    post_number: postNumber,
    admin_anonymous_account_number: adminAnonymousNumber,
    category: sanitizeCategory(category),
    text: String(text || "").trim().slice(0, MAX_TEXT_LEN),
    media: JSON.stringify(sanitizeMediaItems(media, 9)),
    quote_ref: "",
    owner_token_digest: ownerTokenDigest,
    likes: "[]",
    hearts: "[]",
    saved_by: "[]",
    anonymous: 1,
    sticky: 0,
    deleted_at: null,
    created_at: now()
  };
  await env.DB.prepare("insert into posts (id, author_id, title, post_number, admin_anonymous_account_number, category, text, media, quote_ref, owner_token_digest, likes, hearts, saved_by, anonymous, sticky, deleted_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(post.id, post.author_id, post.title, post.post_number, post.admin_anonymous_account_number, post.category, post.text, post.media, post.quote_ref, post.owner_token_digest, post.likes, post.hearts, post.saved_by, post.anonymous, post.sticky, post.deleted_at, post.created_at)
    .run();
  await audit(env, actor.id, "autopost_created", {
    autopostJobId: AUTPOST_JOB_ID,
    postId: post.id,
    postNumber,
    category: post.category,
    postText: post.text.slice(0, 240)
  });
  return post;
}

async function ensureAutopostJob(env, scheduledTime = Date.now()) {
  await hasAutopostJobsTable(env);
  const existing = await env.DB.prepare("select * from autopost_jobs where id=? limit 1").bind(AUTPOST_JOB_ID).first();
  if (existing) {
    const entries = autopostEntriesFromJob(existing);
    const pendingEntries = entries.filter((entry) => !entry.postedAt);
    if (pendingEntries.length !== entries.length || Number(existing.next_index || 0) !== 0) {
      const updatedAt = now();
      const active = pendingEntries.length ? Number(existing.active || 0) : 0;
      await env.DB.prepare("update autopost_jobs set queue_json=?, next_index=0, next_post_at=?, active=?, updated_at=?, finished_at=? where id=?")
        .bind(
          JSON.stringify(pendingEntries),
          active ? existing.next_post_at : null,
          active,
          updatedAt,
          pendingEntries.length ? null : (existing.finished_at || updatedAt),
          existing.id
        )
        .run();
      return env.DB.prepare("select * from autopost_jobs where id=? limit 1").bind(existing.id).first();
    }
    return existing;
  }
  const createdAt = now();
  const ownerTokenDigest = await sha256Hex(crypto.randomUUID() + crypto.randomUUID());
  await env.DB.prepare("insert into autopost_jobs (id, category, queue_json, next_index, next_post_at, owner_token_digest, active, min_delay_minutes, max_delay_minutes, last_post_id, created_at, updated_at, finished_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(
      AUTPOST_JOB_ID,
      AUTPOST_CATEGORY,
      JSON.stringify(defaultAutopostQueueEntries()),
      0,
      null,
      ownerTokenDigest,
      0,
      AUTPOST_MIN_DELAY_MINUTES,
      AUTPOST_MAX_DELAY_MINUTES,
      null,
      createdAt,
      createdAt,
      null
    )
    .run();
  return env.DB.prepare("select * from autopost_jobs where id=? limit 1").bind(AUTPOST_JOB_ID).first();
}

async function advanceAutopostJob(env, job, lastPostId, postNumber, anonymousNumber, scheduledTime = Date.now()) {
  const queue = autopostEntriesFromJob(job);
  queue.shift();
  const nextIndex = 0;
  const finished = queue.length === 0;
  const updatedAt = now();
  const nextPostAt = finished
    ? null
    : isoFromMs(scheduledAutopostTime(scheduledTime, Number(job.min_delay_minutes || AUTPOST_MIN_DELAY_MINUTES), Number(job.max_delay_minutes || AUTPOST_MAX_DELAY_MINUTES)));
  await env.DB.prepare("update autopost_jobs set queue_json=?, next_index=?, next_post_at=?, last_post_id=?, updated_at=?, finished_at=?, active=? where id=?")
    .bind(JSON.stringify(queue), nextIndex, nextPostAt, lastPostId, updatedAt, finished ? updatedAt : null, finished ? 0 : Number(job.active || 1), job.id)
    .run();
}

async function markAutopostFinished(env, jobId, scheduledTime = Date.now()) {
  const finishedAt = isoFromMs(scheduledTime);
  await env.DB.prepare("update autopost_jobs set active=0, next_post_at=null, finished_at=?, updated_at=? where id=?")
    .bind(finishedAt, finishedAt, jobId)
    .run();
}

function randomDelayMs(minMinutes, maxMinutes) {
  const min = Math.max(1, Number(minMinutes || AUTPOST_MIN_DELAY_MINUTES));
  const max = Math.max(min, Number(maxMinutes || AUTPOST_MAX_DELAY_MINUTES));
  const span = max - min + 1;
  const value = Math.floor(Math.random() * span) + min;
  return value * 60 * 1000;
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

function isoFromMs(ms) {
  return new Date(ms).toISOString();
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
  return jsonArray(job?.queue_json).map((entry, index) => ({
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
  }));
}

function autopostJobView(job, nowMs = Date.now()) {
  const entries = autopostEntriesFromJob(job);
  const nextPostAt = String(job?.next_post_at || "").trim() || null;
  const countdownMs = nextPostAt ? Math.max(0, Date.parse(nextPostAt) - nowMs) : null;
  return {
    id: String(job?.id || AUTPOST_JOB_ID),
    category: String(job?.category || AUTPOST_CATEGORY),
    active: Boolean(job?.active),
    nextIndex: Number(job?.next_index || 0),
    nextPostAt,
    countdownMs,
    minDelayMinutes: Number(job?.min_delay_minutes || AUTPOST_MIN_DELAY_MINUTES),
    maxDelayMinutes: Number(job?.max_delay_minutes || AUTPOST_MAX_DELAY_MINUTES),
    finishedAt: job?.finished_at ? String(job.finished_at) : null,
    lastPostId: job?.last_post_id ? String(job.last_post_id) : null,
    pendingCount: entries.filter((entry) => !entry.postedAt).length,
    postedCount: entries.filter((entry) => entry.postedAt).length,
    entries,
    defaultEntries: defaultAutopostQueueEntries(job?.category || AUTPOST_CATEGORY)
  };
}

function sanitizeAutopostDraftEntries(input) {
  const items = Array.isArray(input) ? input : [];
  return items
    .map((entry, index) => ({
      id: String(entry?.id || `apq_${index + 1}`).trim() || `apq_${index + 1}`,
      category: sanitizeCategory(entry?.category || AUTPOST_CATEGORY),
      title: String(entry?.title || "").trim().slice(0, MAX_TITLE_LEN),
      text: String(entry?.text || "").trim().slice(0, MAX_TEXT_LEN),
      media: sanitizeMediaItems(entry?.media, 9),
      requestedAnonymousNumber: entry?.requestedAnonymousNumber == null || String(entry.requestedAnonymousNumber).trim() === "" ? null : Number(entry.requestedAnonymousNumber),
      postedAt: entry?.postedAt ? String(entry.postedAt) : null,
      postId: entry?.postId ? String(entry.postId) : null,
      postNumber: Number.isInteger(Number(entry?.postNumber)) ? Number(entry.postNumber) : null,
      anonymousNumber: Number.isInteger(Number(entry?.anonymousNumber)) ? Number(entry.anonymousNumber) : null
    }));
}

async function saveAutopostJob(env, job, body) {
  const pendingIds = new Set(autopostEntriesFromJob(job).filter((entry) => !entry.postedAt).map((entry) => entry.id));
  const submittedEntries = await Promise.all(sanitizeAutopostDraftEntries(body.entries).map(async (entry) => ({
    ...entry,
    requestedAnonymousNumber: await ensureUsableAdminAnonymousAccountNumber(env, entry.requestedAnonymousNumber)
  })));
  const pendingEntries = submittedEntries.filter((entry) => (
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
  const queue = pendingEntries;
  const minDelayMinutes = clampAutopostDelay(body.minDelayMinutes, AUTPOST_MIN_DELAY_MINUTES);
  const maxDelayMinutes = Math.max(minDelayMinutes, clampAutopostDelay(body.maxDelayMinutes, AUTPOST_MAX_DELAY_MINUTES));
  const category = sanitizeCategory(body.category || job.category || AUTPOST_CATEGORY);
  const nextIndex = 0;
  const finished = queue.length === 0;
  const active = finished ? 0 : Number(job.active || 0);
  const nextPostAt = active && !finished
    ? String(job.next_post_at || "").trim() || isoFromMs(scheduledAutopostTime(Date.now(), minDelayMinutes, maxDelayMinutes))
    : null;
  await env.DB.prepare("update autopost_jobs set category=?, queue_json=?, next_index=?, next_post_at=?, active=?, min_delay_minutes=?, max_delay_minutes=?, updated_at=?, finished_at=?, last_post_id=? where id=?")
    .bind(
      category,
      JSON.stringify(queue),
      nextIndex,
      nextPostAt,
      active,
      minDelayMinutes,
      maxDelayMinutes,
      now(),
      finished ? now() : null,
      finished ? String(job.last_post_id || "") : null,
      job.id
    )
    .run();
  return env.DB.prepare("select * from autopost_jobs where id=? limit 1").bind(job.id).first();
}

function clampAutopostDelay(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(1, Math.min(7 * 24 * 60, Math.round(number)));
}

async function startAutopostJob(env, job) {
  const queue = autopostEntriesFromJob(job);
  const finished = queue.length === 0;
  const nextPostAt = finished ? null : isoFromMs(scheduledAutopostTime(Date.now(), Number(job.min_delay_minutes || AUTPOST_MIN_DELAY_MINUTES), Number(job.max_delay_minutes || AUTPOST_MAX_DELAY_MINUTES)));
  await env.DB.prepare("update autopost_jobs set active=?, next_post_at=?, finished_at=?, updated_at=? where id=?")
    .bind(finished ? 0 : 1, nextPostAt, finished ? now() : null, now(), job.id)
    .run();
  return env.DB.prepare("select * from autopost_jobs where id=? limit 1").bind(job.id).first();
}

async function pauseAutopostJob(env, job) {
  await env.DB.prepare("update autopost_jobs set active=0, next_post_at=null, updated_at=? where id=?").bind(now(), job.id).run();
  return env.DB.prepare("select * from autopost_jobs where id=? limit 1").bind(job.id).first();
}

async function resetAutopostJob(env, job) {
  const queue = autopostEntriesFromJob(job).map((entry, index) => ({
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
  await env.DB.prepare("update autopost_jobs set queue_json=?, next_index=0, next_post_at=null, active=0, updated_at=?, finished_at=null, last_post_id=null where id=?")
    .bind(JSON.stringify(queue), now(), job.id)
    .run();
  return env.DB.prepare("select * from autopost_jobs where id=? limit 1").bind(job.id).first();
}

function moderatorEmails(env) {
  const raw = String(env.MODERATOR_EMAILS || "").trim().toLowerCase();
  const list = raw
    ? raw.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean)
    : DEFAULT_REPORT_MODERATOR_EMAILS;
  return new Set(list);
}

function canViewFlaggedReports(user, env) {
  if (!user) return false;
  if (user.role === "admin") return true;
  const email = String(user.email || "").trim().toLowerCase();
  return moderatorEmails(env).has(email);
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

function hasReviewableVerificationSubmission(user) {
  const englishName = String(user?.english_name ?? user?.englishName ?? "").trim();
  const grade = Number(user?.grade);
  const classNo = Number(user?.class_no ?? user?.classNo);
  const verificationVideo = String(user?.verification_video ?? user?.verificationVideo ?? "").trim();
  if (!englishName) return false;
  if (!Number.isInteger(grade) || grade < 1 || grade > 12) return false;
  if (!Number.isInteger(classNo) || classNo < 1 || classNo > 13) return false;
  if (!verificationVideo || verificationVideo === "pending-upload") return false;
  return true;
}

function hasAnonymousFeatureAccess(user) {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.status !== "verified") return false;
  const verificationVideo = String(user?.verification_video ?? user?.verificationVideo ?? "").trim();
  return Boolean(verificationVideo && verificationVideo !== "pending-upload");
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

async function usernameTakenByAnotherUser(env, username, userId) {
  return env.DB.prepare("select id from users where id != ? and lower(trim(coalesce(english_name, ''))) = lower(?) limit 1")
    .bind(userId, normalizeUsername(username))
    .first();
}

async function validateStudentUsername(env, username, user) {
  if (!username) return { error: "Please choose a username", status: 400 };
  if (user?.role !== "admin" && isReservedStudentUsername(username)) {
    return { error: "Please choose a username that is different from admin or system labels", status: 400 };
  }
  const duplicate = await usernameTakenByAnotherUser(env, username, user?.id);
  if (duplicate) return { error: "That username is already taken", status: 409, duplicate };
  return null;
}

async function userView(env, target, viewer, { includeSocialCounts = true, roleResolved = false } = {}) {
  if (!target) return null;
  if (!roleResolved && viewer?.id === target.id) target = await withModeratorRole(env, target);
  const safe = {
    id: target.id,
    email: target.email,
    role: target.role,
    canModerateReports: canViewFlaggedReports(target, env),
    status: target.status,
    englishName: target.english_name,
    chineseName: target.chinese_name,
    grade: target.grade,
    classNo: target.class_no,
    bio: target.bio || "",
    profilePhoto: target.profile_photo || "",
    verificationVideo: target.verification_video || "",
    createdAt: target.created_at,
    updatedAt: target.updated_at
  };

  const canSeePrivate = viewer?.role === "admin" || viewer?.id === target.id;
  if (String(target.email || '').toLowerCase().endsWith('@system.local')) delete safe.email;
  if (!canSeePrivate) {
    delete safe.email;
    delete safe.verificationVideo;
    if (target.role === 'admin') {
      safe.englishName = 'Administrator';
      safe.chineseName = '';
      safe.grade = null;
      safe.classNo = null;
      safe.bio = '';
      safe.profilePhoto = '';
    }
  }

  if (!includeSocialCounts) {
    return safe;
  }

  const followingCountRow = await env.DB.prepare("select count(*) as count from follows where follower_id=?").bind(target.id).first();
  const followerCountRow = await env.DB.prepare("select count(*) as count from follows where following_id=?").bind(target.id).first();
  safe.followingCount = Number(followingCountRow?.count || 0);
  safe.followerCount = Number(followerCountRow?.count || 0);

  if (viewer?.id === target.id) {
    const followingRows = await env.DB.prepare("select following_id from follows where follower_id=?").bind(target.id).all();
    const followerRows = await env.DB.prepare("select follower_id from follows where following_id=?").bind(target.id).all();
    safe.following = (followingRows.results || []).map((row) => row.following_id);
    safe.followers = (followerRows.results || []).map((row) => row.follower_id);
  }

  return safe;
}

async function hasUsersProfilePhotoColumn(env) {
  if (hasUsersProfilePhotoColumnCache !== null) return hasUsersProfilePhotoColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(users)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("profile_photo")) {
      hasUsersProfilePhotoColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table users add column profile_photo text default ''").run();
    hasUsersProfilePhotoColumnCache = true;
    return true;
  } catch {
    hasUsersProfilePhotoColumnCache = false;
    return false;
  }
}

async function hasUsersAnonymousAccountColumn(env) {
  if (hasUsersAnonymousAccountColumnCache !== null) return hasUsersAnonymousAccountColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(users)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("anonymous_account_number")) {
      await env.DB.prepare("create unique index if not exists idx_users_anonymous_account_number on users(anonymous_account_number)").run();
      hasUsersAnonymousAccountColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table users add column anonymous_account_number integer").run();
    await env.DB.prepare("create unique index if not exists idx_users_anonymous_account_number on users(anonymous_account_number)").run();
    hasUsersAnonymousAccountColumnCache = true;
    return true;
  } catch {
    hasUsersAnonymousAccountColumnCache = false;
    return false;
  }
}

async function createAnonymousAccountNumber(env, preferredUserId = "") {
  await hasUsersAnonymousAccountColumn(env);
  const rows = await env.DB.prepare("select id, anonymous_account_number from users where anonymous_account_number is not null").all();
  const used = new Set((rows.results || [])
    .filter((row) => row.id !== preferredUserId)
    .map((row) => Number(row.anonymous_account_number))
    .filter((value) => Number.isInteger(value) && value >= 1000 && value <= 9999));
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const candidate = randomFourDigitNumber();
    if (!used.has(candidate)) return candidate;
  }
  throw new Error("No unused anonymous account numbers are available");
}

async function ensureAnonymousAccountForUser(env, user) {
  if (!user) return null;
  const current = Number(user.anonymous_account_number);
  if (Number.isInteger(current) && current >= 1000 && current <= 9999) return current;
  const nextNumber = await createAnonymousAccountNumber(env, user.id);
  await env.DB.prepare("update users set anonymous_account_number = ?, updated_at = ? where id = ?")
    .bind(nextNumber, now(), user.id)
    .run();
  user.anonymous_account_number = nextNumber;
  return nextNumber;
}

async function anonymousAccountLabelForUserId(env, userId) {
  const number = await ensureAnonymousAccountForUser(env, await getUserById(env, userId));
  return number ? `Anonymous ${number}` : "Anonymous";
}

async function boardViewContext(env) {
  await hasBoardGuestAliasesTable(env);
  const boardGuest = await cachedRead(env.DB, 'board-guest', () => getUserByEmail(env, PUBLIC_BOARD_USER_EMAIL));
  const aliasRows = await cachedRead(env.DB, 'guest-aliases', () => env.DB.prepare("select owner_token_digest, anonymous_account_number from board_guest_aliases").all());
  const rows = await cachedRead(env.DB, 'anonymous-numbers', () => env.DB.prepare("select anonymous_account_number from users where anonymous_account_number is not null").all());
  const guestAliases = new Map((aliasRows.results || [])
    .map((row) => [String(row.owner_token_digest || ""), Number(row.anonymous_account_number)]));
  const reservedAnonymousNumbers = new Set([
    ...(rows.results || []).map((row) => Number(row.anonymous_account_number)),
    ...(aliasRows.results || []).map((row) => Number(row.anonymous_account_number))
  ]
    .filter((number) => Number.isInteger(number) && number >= 1000 && number <= 9999));
  return {
    boardGuestId: boardGuest?.id || "",
    guestAliases,
    reservedAnonymousNumbers
  };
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

async function ensureGuestAliasForOwnerDigest(env, ownerDigest, viewContext = null) {
  const digest = String(ownerDigest || "").trim();
  if (!digest) return null;
  await hasBoardGuestAliasesTable(env);
  const context = viewContext || await boardViewContext(env);
  const existingNumber = context.guestAliases?.get(digest);
  if (existingNumber) return existingNumber;
  for (let attempt = 0; attempt < 9000; attempt += 1) {
    const number = Number(anonymousAccountLabelForOwnerDigest(digest, context.reservedAnonymousNumbers).replace(/\D/g, ""));
    if (!Number.isInteger(number) || number < 1000 || number > 9999) return null;
    await env.DB.prepare("insert or ignore into board_guest_aliases (owner_token_digest, anonymous_account_number, created_at, updated_at) values (?, ?, ?, ?)")
      .bind(digest, number, now(), now())
      .run();
    const row = await env.DB.prepare("select anonymous_account_number from board_guest_aliases where owner_token_digest=?").bind(digest).first();
    const savedNumber = Number(row?.anonymous_account_number);
    if (Number.isInteger(savedNumber) && savedNumber >= 1000 && savedNumber <= 9999) {
      context.guestAliases?.set(digest, savedNumber);
      context.reservedAnonymousNumbers?.add(savedNumber);
      return savedNumber;
    }
    context.reservedAnonymousNumbers?.add(number);
  }
  return null;
}

async function anonymousAccountLabelForBoardRow(env, row, viewContext = null) {
  if (!row?.anonymous) return null;
  const adminNumber = Number(row.admin_anonymous_account_number);
  if (Number.isInteger(adminNumber) && adminNumber >= 1000 && adminNumber <= 9999) return `Anonymous ${adminNumber}`;
  const context = viewContext || await boardViewContext(env);
  if (context.boardGuestId && row.author_id === context.boardGuestId && row.owner_token_digest) {
    const number = await ensureGuestAliasForOwnerDigest(env, row.owner_token_digest, context);
    return number ? `Anonymous ${number}` : anonymousAccountLabelForOwnerDigest(row.owner_token_digest, context.reservedAnonymousNumbers);
  }
  const author = context.authorsById?.get(row.author_id) || await getUserById(env, row.author_id);
  const number = await ensureAnonymousAccountForUser(env, author);
  return number ? `Anonymous ${number}` : "Anonymous";
}

async function boardOwnerDigest(request) {
  const raw = String(request.headers.get("x-board-owner-token") || "").trim();
  // Legacy synthetic-job tokens were derived from a public job ID. Never
  // accept them as user capabilities, including for already-created posts.
  if (raw === `autopost:${AUTPOST_JOB_ID}`) return '';
  return raw ? sha256Hex(raw) : "";
}

function canDeleteDbItem(user, item, ownerDigest = "") {
  if (!item) return false;
  if (user?.role === 'moderator') return false;
  if (user?.role === "admin") return true;
  if (user?.id && item.author_id === user.id) return true;
  return Boolean(ownerDigest && item.owner_token_digest && item.owner_token_digest === ownerDigest);
}

async function hasPostsTitleColumn(env) {
  if (hasPostsTitleColumnCache !== null) return hasPostsTitleColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(posts)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("title")) {
      hasPostsTitleColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table posts add column title text default ''").run();
    hasPostsTitleColumnCache = true;
    return true;
  } catch {
    hasPostsTitleColumnCache = false;
    return false;
  }
}

async function hasPostsNumberColumn(env) {
  if (hasPostsNumberColumnCache !== null) return hasPostsNumberColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(posts)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("post_number")) {
      await env.DB.prepare("create unique index if not exists idx_posts_post_number on posts(post_number)").run();
      hasPostsNumberColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table posts add column post_number integer").run();
    await env.DB.prepare("create unique index if not exists idx_posts_post_number on posts(post_number)").run();
    hasPostsNumberColumnCache = true;
    return true;
  } catch {
    hasPostsNumberColumnCache = false;
    return false;
  }
}

async function hasPostsAdminAnonymousNumberColumn(env) {
  if (hasPostsAdminAnonymousNumberColumnCache !== null) return hasPostsAdminAnonymousNumberColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(posts)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("admin_anonymous_account_number")) {
      await env.DB.prepare("drop index if exists idx_posts_admin_anonymous_account_number").run();
      hasPostsAdminAnonymousNumberColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table posts add column admin_anonymous_account_number integer").run();
    await env.DB.prepare("drop index if exists idx_posts_admin_anonymous_account_number").run();
    hasPostsAdminAnonymousNumberColumnCache = true;
    return true;
  } catch {
    hasPostsAdminAnonymousNumberColumnCache = false;
    return false;
  }
}

async function hasPostsQuoteRefColumn(env) {
  if (hasPostsQuoteRefColumnCache !== null) return hasPostsQuoteRefColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(posts)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("quote_ref")) {
      hasPostsQuoteRefColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table posts add column quote_ref text default ''").run();
    hasPostsQuoteRefColumnCache = true;
    return true;
  } catch {
    hasPostsQuoteRefColumnCache = false;
    return false;
  }
}

async function hasPostsOwnerTokenColumn(env) {
  if (hasPostsOwnerTokenColumnCache !== null) return hasPostsOwnerTokenColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(posts)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("owner_token_digest")) {
      hasPostsOwnerTokenColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table posts add column owner_token_digest text default ''").run();
    hasPostsOwnerTokenColumnCache = true;
    return true;
  } catch {
    hasPostsOwnerTokenColumnCache = false;
    return false;
  }
}

async function hasCommentsReplyToColumn(env) {
  if (hasCommentsReplyToColumnCache !== null) return hasCommentsReplyToColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(comments)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("reply_to")) {
      hasCommentsReplyToColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table comments add column reply_to text").run();
    hasCommentsReplyToColumnCache = true;
    return true;
  } catch {
    hasCommentsReplyToColumnCache = false;
    return false;
  }
}

async function hasCommentsMediaColumn(env) {
  if (hasCommentsMediaColumnCache !== null) return hasCommentsMediaColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(comments)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("media")) {
      hasCommentsMediaColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table comments add column media text default '[]'").run();
    hasCommentsMediaColumnCache = true;
    return true;
  } catch {
    hasCommentsMediaColumnCache = false;
    return false;
  }
}

async function hasCommentsOwnerTokenColumn(env) {
  if (hasCommentsOwnerTokenColumnCache !== null) return hasCommentsOwnerTokenColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(comments)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("owner_token_digest")) {
      hasCommentsOwnerTokenColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table comments add column owner_token_digest text default ''").run();
    hasCommentsOwnerTokenColumnCache = true;
    return true;
  } catch {
    hasCommentsOwnerTokenColumnCache = false;
    return false;
  }
}

async function hasCommentsAdminAnonymousNumberColumn(env) {
  if (hasCommentsAdminAnonymousNumberColumnCache !== null) return hasCommentsAdminAnonymousNumberColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(comments)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("admin_anonymous_account_number")) {
      hasCommentsAdminAnonymousNumberColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table comments add column admin_anonymous_account_number integer").run();
    hasCommentsAdminAnonymousNumberColumnCache = true;
    return true;
  } catch {
    hasCommentsAdminAnonymousNumberColumnCache = false;
    return false;
  }
}

async function hasBoardGuestAliasesTable(env) {
  if (hasBoardGuestAliasesTableCache !== null) return hasBoardGuestAliasesTableCache;
  try {
    await env.DB.prepare(`
      create table if not exists board_guest_aliases (
        owner_token_digest text primary key,
        anonymous_account_number integer not null unique,
        created_at text not null,
        updated_at text not null
      )
    `).run();
    await env.DB.prepare("create unique index if not exists idx_board_guest_aliases_number on board_guest_aliases(anonymous_account_number)").run();
    hasBoardGuestAliasesTableCache = true;
    return true;
  } catch {
    hasBoardGuestAliasesTableCache = false;
    return false;
  }
}

async function hasCommentsLikesColumn(env) {
  if (hasCommentsLikesColumnCache !== null) return hasCommentsLikesColumnCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(comments)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (names.includes("likes")) {
      hasCommentsLikesColumnCache = true;
      return true;
    }
    await env.DB.prepare("alter table comments add column likes text default '[]'").run();
    hasCommentsLikesColumnCache = true;
    return true;
  } catch {
    hasCommentsLikesColumnCache = false;
    return false;
  }
}

async function hasPostsEngagementColumns(env) {
  if (hasPostsEngagementColumnsCache !== null) return hasPostsEngagementColumnsCache;
  try {
    const rows = await env.DB.prepare("pragma table_info(posts)").all();
    const names = (rows.results || []).map((row) => String(row.name || "").toLowerCase());
    if (!names.includes("hearts")) await env.DB.prepare("alter table posts add column hearts text default '[]'").run();
    if (!names.includes("saved_by")) await env.DB.prepare("alter table posts add column saved_by text default '[]'").run();
    hasPostsEngagementColumnsCache = true;
    return true;
  } catch {
    hasPostsEngagementColumnsCache = false;
    return false;
  }
}

async function ensureAdsTable(env) {
  if (hasAdsTableCache) return true;
  try {
    await env.DB.prepare("create table if not exists ads (id text primary key, slot text not null, title text not null, body text not null default '', url text not null default '', active integer not null default 1, created_at text not null)").run();
    hasAdsTableCache = true;
    return true;
  } catch {
    return false;
  }
}

async function hasAutopostJobsTable(env) {
  if (hasAutopostJobsTableCache !== null) return hasAutopostJobsTableCache;
  try {
    await env.DB.prepare(`
      create table if not exists autopost_jobs (
        id text primary key,
        category text not null default 'school',
        queue_json text not null default '[]',
        next_index integer not null default 0,
        next_post_at text,
        owner_token_digest text not null default '',
        active integer not null default 1,
        min_delay_minutes integer not null default 60,
        max_delay_minutes integer not null default 360,
        last_post_id text,
        created_at text not null,
        updated_at text not null,
        finished_at text
      )
    `).run();
    await env.DB.prepare("create index if not exists idx_autopost_jobs_active on autopost_jobs(active, next_post_at)").run();
    hasAutopostJobsTableCache = true;
    return true;
  } catch {
    hasAutopostJobsTableCache = false;
    return false;
  }
}

function getAllowedOrigin(origin) {
  if (!origin) return null;
  return ALLOWED_ORIGINS.includes(origin) ? origin : null;
}

function getClientIp(request) {
  const cfIp = String(request.headers.get("cf-connecting-ip") || "").trim();
  if (cfIp) return cfIp;
  const xff = String(request.headers.get("x-forwarded-for") || "").trim();
  if (!xff) return "unknown";
  return xff.split(",")[0].trim() || "unknown";
}

function safeAuthKeyPart(value, maxLen = 180) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9@._:-]/g, "_")
    .slice(0, maxLen) || "unknown";
}

async function trackAuthStartEmailThrottle(env, email) {
  const key = `auth_start_email:${safeAuthKeyPart(email)}`;
  const nowMs = Date.now();
  let record = { count: 0, windowStart: nowMs };
  const raw = await env.SESSIONS.get(key);
  if (raw) {
    try {
      record = JSON.parse(raw) || record;
    } catch {
      record = { count: 0, windowStart: nowMs };
    }
  }

  if (nowMs - Number(record.windowStart || 0) > AUTH_START_EMAIL_WINDOW_SECONDS * 1000) {
    record = { count: 0, windowStart: nowMs };
  }
  record.count = Number(record.count || 0) + 1;
  await env.SESSIONS.put(key, JSON.stringify(record), { expirationTtl: AUTH_START_EMAIL_WINDOW_SECONDS });

  if (record.count <= AUTH_START_EMAIL_MAX) return { limited: false, retryAfterSeconds: 0 };
  const elapsedMs = Math.max(0, nowMs - Number(record.windowStart || nowMs));
  const retryAfterSeconds = Math.max(1, AUTH_START_EMAIL_WINDOW_SECONDS - Math.floor(elapsedMs / 1000));
  return { limited: true, retryAfterSeconds };
}

async function loginFailureKey(request, email) {
  const ip = safeAuthKeyPart(getClientIp(request), 80);
  const digest = await sha256Hex(`${String(email || "").toLowerCase()}|${ip}`);
  return `auth_login_fail:${digest}`;
}

async function loadLoginFailureRecord(env, key) {
  const nowMs = Date.now();
  let record = { failures: 0, windowStart: nowMs, lockedUntil: 0 };
  const raw = await env.SESSIONS.get(key);
  if (raw) {
    try {
      record = JSON.parse(raw) || record;
    } catch {
      record = { failures: 0, windowStart: nowMs, lockedUntil: 0 };
    }
  }
  if (nowMs - Number(record.windowStart || 0) > LOGIN_FAIL_WINDOW_SECONDS * 1000) {
    record = { failures: 0, windowStart: nowMs, lockedUntil: 0 };
  }
  return { nowMs, record };
}

async function getLoginFailureLockState(env, request, email) {
  const key = await loginFailureKey(request, email);
  const { nowMs, record } = await loadLoginFailureRecord(env, key);
  const lockedUntil = Number(record.lockedUntil || 0);
  if (lockedUntil <= nowMs) return { locked: false, retryAfterSeconds: 0 };
  return { locked: true, retryAfterSeconds: Math.max(1, Math.ceil((lockedUntil - nowMs) / 1000)) };
}

async function recordFailedLoginAttempt(env, request, email) {
  const key = await loginFailureKey(request, email);
  const { nowMs, record } = await loadLoginFailureRecord(env, key);
  record.failures = Number(record.failures || 0) + 1;
  if (record.failures >= LOGIN_FAIL_MAX) {
    record.lockedUntil = nowMs + LOGIN_FAIL_LOCK_SECONDS * 1000;
  }
  const ttl = Math.max(LOGIN_FAIL_WINDOW_SECONDS, LOGIN_FAIL_LOCK_SECONDS) + 60;
  await env.SESSIONS.put(key, JSON.stringify(record), { expirationTtl: ttl });
}

async function clearFailedLoginAttempts(env, request, email) {
  const key = await loginFailureKey(request, email);
  await env.SESSIONS.delete(key);
}

function isAuthRateLimited(request, scope = "auth") {
  const nowMs = Date.now();
  if (nowMs - authRateLastSweepAt > AUTH_RATE_WINDOW_MS) {
    for (const [k, row] of authRateMap.entries()) {
      if (nowMs - Number(row?.start || 0) > AUTH_RATE_WINDOW_MS) authRateMap.delete(k);
    }
    authRateLastSweepAt = nowMs;
  }
  const key = `${scope}:${getClientIp(request)}`;
  const row = authRateMap.get(key) || { count: 0, start: nowMs };
  if (nowMs - row.start > AUTH_RATE_WINDOW_MS) {
    authRateMap.set(key, { count: 1, start: nowMs });
    return false;
  }
  row.count += 1;
  authRateMap.set(key, row);
  return row.count > AUTH_RATE_MAX;
}

function safeName(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file.bin";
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

function parseRangeHeader(rangeHeader, size) {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
  if (!match || !Number.isFinite(size) || size <= 0) return { invalid: true };

  let start;
  let end;
  const rawStart = match[1];
  const rawEnd = match[2];

  if (rawStart === "" && rawEnd === "") return { invalid: true };
  if (rawStart === "") {
    const suffixLength = Number(rawEnd);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return { invalid: true };
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === "" ? size - 1 : Number(rawEnd);
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= size) {
    return { invalid: true };
  }

  return { start, end: Math.min(end, size - 1) };
}

function withCors(response, origin) {
  const headers = new Headers(response.headers);
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-credentials", "true");
  }
  headers.set("access-control-allow-methods", "GET,HEAD,POST,PATCH,DELETE,OPTIONS");
  headers.set("access-control-allow-headers", "Content-Type, Authorization, Range, X-Board-Owner-Token, X-Submission-Token");
  headers.set("vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
}

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...getSecurityHeaders(),
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function html(payload, status = 200, options = {}) {
  return new Response(payload, {
    status,
    headers: {
      ...getSecurityHeaders(options),
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

async function readJson(request) {
  // Enforce the actual streamed size too: Content-Length can be absent or forged.
  const reader = request.body?.getReader();
  if (!reader) return {};
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 256 * 1024) {
      await reader.cancel();
      throw Object.assign(new Error('Request is too large'), { status: 413 });
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function jsonArray(value) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function jsonObject(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isEmailAddress(email) {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function createVerificationCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  const num = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  return String(num % 10 ** OTP_LENGTH).padStart(OTP_LENGTH, "0");
}

function id(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}

function now() {
  return new Date().toISOString();
}

function normalizePostNumber(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!/^\d{4}$/.test(raw)) {
    const error = new Error("Post number must be an unused 4-digit number");
    error.status = 400;
    throw error;
  }
  return Number(raw);
}

function normalizeAnonymousAccountNumber(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!/^\d{4}$/.test(raw)) {
    const error = new Error("Anonymous number must be an unused 4-digit number");
    error.status = 400;
    throw error;
  }
  return Number(raw);
}

function randomFourDigitNumber() {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return 1000 + (bytes[0] % 9000);
}

async function createPostNumber(env, preferredValue = null) {
  await hasPostsNumberColumn(env);
  await ensureReadIndexes(env.DB);
  const preferredNumber = normalizePostNumber(preferredValue);
  const isUsed = async number => Boolean(await env.DB.prepare("select 1 as found from posts where post_number=? limit 1").bind(number).first());
  if (preferredNumber !== null) {
    if (await isUsed(preferredNumber)) {
      const error = new Error("That post number is already used");
      error.status = 409;
      throw error;
    }
    return preferredNumber;
  }
  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidate = randomFourDigitNumber();
    if (!(await isUsed(candidate))) return candidate;
  }
  throw new Error("No unused post numbers are available");
}

async function createRandomAdminAnonymousAccountNumber(env) {
  await hasPostsAdminAnonymousNumberColumn(env);
  await hasCommentsAdminAnonymousNumberColumn(env);
  const [postRows, commentRows] = await Promise.all([
    env.DB.prepare("select admin_anonymous_account_number as number from posts where admin_anonymous_account_number is not null").all(),
    env.DB.prepare("select admin_anonymous_account_number as number from comments where admin_anonymous_account_number is not null").all()
  ]);
  const used = new Set([...(postRows.results || []), ...(commentRows.results || [])]
    .map((row) => Number(row.number))
    .filter((value) => Number.isInteger(value) && value >= 1000 && value <= 9999));
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const candidate = randomFourDigitNumber();
    if (!used.has(candidate)) return candidate;
  }
  throw new Error("No unused anonymous numbers are available");
}

async function ensureUsableAdminAnonymousAccountNumber(env, value) {
  const number = normalizeAnonymousAccountNumber(value);
  if (number === null) return null;
  await hasUsersAnonymousAccountColumn(env);
  await hasBoardGuestAliasesTable(env);
  await hasPostsAdminAnonymousNumberColumn(env);
  const userRow = await env.DB.prepare("select id from users where anonymous_account_number=? limit 1").bind(number).first();
  const guestRow = await env.DB.prepare("select owner_token_digest from board_guest_aliases where anonymous_account_number=? limit 1").bind(number).first();
  if (userRow || guestRow) {
    const error = new Error("That anonymous number belongs to another user");
    error.status = 409;
    throw error;
  }
  return number;
}

async function sha256Hex(input) {
  const data = new TextEncoder().encode(String(input));
  const digest = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function signToken(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sendVerificationEmail(env, to, code) {
  const apiKey = String(env.RESEND_API_KEY || "").trim();
  const from = String(env.EMAIL_FROM || "").trim();
  if (!apiKey || !from) {
    throw new Error("Email provider is not configured.");
  }

  const payload = {
    from,
    to: [to],
    subject: "Your SHSID Social verification code",
    text: `Your verification code is: ${code}\n\nThis code expires in 15 minutes.`,
    html: `<p>Your verification code is: <strong>${code}</strong></p><p>This code expires in 15 minutes.</p>`
  };

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Email send failed: ${response.status} ${detail}`);
  }

  return { transport: "resend" };
}

async function audit(env, actorId, action, metadata = {}, request = null) {
  try {
    const ip = request?.headers?.get("cf-connecting-ip") || request?.headers?.get("x-forwarded-for") || null;
    await env.DB.prepare("insert into audit_logs (id, actor_id, action, metadata, ip_address, created_at) values (?, ?, ?, ?, ?, ?)")
      .bind(id("aud"), actorId || null, action, JSON.stringify(metadata || {}), ip, now())
      .run();
  } catch {
    // Best-effort logging only.
  }
}

async function createNotification(env, userId, type, body, target = {}) {
  if (!userId) return false;
  const values = [id("ntf"), userId, String(type || "notice").slice(0, 50), String(body || "").slice(0, 500)];
  try {
    if (await hasNotificationTargetColumns(env)) {
      await env.DB.prepare("insert into notifications (id, user_id, type, body, post_id, comment_id, read_at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(...values, String(target.postId || "") || null, String(target.commentId || "") || null, null, now()).run();
    } else {
      await env.DB.prepare("insert into notifications (id, user_id, type, body, read_at, created_at) values (?, ?, ?, ?, ?, ?)")
        .bind(...values, null, now()).run();
    }
    return true;
  } catch (error) {
    console.error("Notification delivery failed", error);
    return false;
  }
}

async function createNotifications(env, userIds, type, body) {
  const uniqueUserIds = [...new Set(userIds.filter(Boolean))];
  for (const userId of uniqueUserIds) {
    await createNotification(env, userId, type, body);
  }
}

async function notifyBoardComment(env, post, comment, targetComment, actorUser) {
  const actorId = comment.author_id;
  const actorLabel = await anonymousAccountLabelForBoardRow(env, comment);
  const postLabel = notificationPostLabel(post);
  const directRecipients = new Set();
  if (post.author_id && post.author_id !== actorId) directRecipients.add(post.author_id);
  if (targetComment?.author_id && targetComment.author_id !== actorId) directRecipients.add(targetComment.author_id);

  for (const userId of directRecipients) {
    const isReplyToComment = targetComment?.author_id === userId;
    await createNotification(
      env,
      userId,
      isReplyToComment ? "comment_reply_direct" : "post_reply_direct",
      isReplyToComment ? `${actorLabel} replied to your reply on ${postLabel}.` : `${actorLabel} replied to your post ${postLabel}.`,
      { postId: post.id, commentId: comment.id }
    );
  }

  const postLikes = jsonArray(post.likes);
  const comments = await env.DB.prepare("select author_id from comments where post_id=? and deleted_at is null").bind(post.id).all();
  const activityRecipients = new Set([
    ...postLikes,
    ...(comments.results || []).map((row) => row.author_id)
  ]);
  const notifyUserIds = [...activityRecipients].filter((userId) => userId && userId !== actorId && !directRecipients.has(userId));
  for (const userId of notifyUserIds) {
    await createNotification(env, userId, "thread_activity", `${actorLabel} replied to ${postLabel}, a thread you bumped or joined.`, { postId: post.id, commentId: comment.id });
  }
}

async function hasNotificationTargetColumns(env) {
  if (hasNotificationTargetColumnsCache === true) return true;
  try {
    let rows = await env.DB.prepare("pragma table_info(notifications)").all();
    let names = new Set((rows.results || []).map((row) => String(row.name || "").toLowerCase()));
    for (const column of ["post_id", "comment_id"]) {
      if (names.has(column)) continue;
      try { await env.DB.prepare(`alter table notifications add column ${column} text`).run(); }
      catch { /* Another request may have added it concurrently. */ }
    }
    rows = await env.DB.prepare("pragma table_info(notifications)").all();
    names = new Set((rows.results || []).map((row) => String(row.name || "").toLowerCase()));
    if (!names.has("post_id") || !names.has("comment_id")) return false;
    hasNotificationTargetColumnsCache = true;
    return true;
  } catch {
    hasNotificationTargetColumnsCache = null;
    return false;
  }
}

function notificationActorName(user) {
  const raw = String(user?.english_name || user?.email || "Anonymous").trim();
  return raw.slice(0, 80) || "Anonymous";
}

function requireUploadSigningSecret(env) {
  const secret = String(env.UPLOAD_SIGNING_SECRET || "").trim();
  if (!secret) {
    throw new Error("UPLOAD_SIGNING_SECRET is not configured");
  }
  return secret;
}

function pageParams(url, defaultLimit = 10, maxLimit = 30) {
  const limitRaw = Number(url.searchParams.get("limit") || defaultLimit);
  const offsetRaw = Number(url.searchParams.get("offset") || 0);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(maxLimit, Math.floor(limitRaw))) : defaultLimit;
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.floor(offsetRaw)) : 0;
  return { limit, offset };
}

function normalizeVerificationCode(value) {
  return String(value || "").replace(/[\s-]+/g, "");
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
