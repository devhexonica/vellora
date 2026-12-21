const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const auth = require("../auth");

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

// Minimal stand-in for a mysql2 pool: records queries and answers SELECTs
// with the given rows.
const fakePool = (rows = []) => {
  const calls = [];
  return {
    calls,
    query: async (sql, params) => {
      calls.push({ sql, params });
      return [sql.trim().startsWith("SELECT") ? rows : { affectedRows: 1 }];
    },
  };
};

const requestWithCookie = (cookie) => ({ headers: cookie ? { cookie } : {} });

test("parseCookies reads values, keeps the first duplicate and ignores malformed parts", () => {
  const cookies = auth.parseCookies("a=1; vellora_session=abc%2Fdef; junk; a=2; bad=%E0%A4%A");
  assert.equal(cookies.a, "1");
  assert.equal(cookies.vellora_session, "abc/def");
  assert.equal(cookies.bad, undefined);
  assert.deepEqual(Object.keys(auth.parseCookies(undefined)), []);
});

test("session cookies are HttpOnly and SameSite=Strict, Secure only when asked", () => {
  const cookie = auth.sessionCookie("tok");
  assert.match(cookie, /^vellora_session=tok; /);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, new RegExp(`Max-Age=${auth.SESSION_TTL_SECONDS}`));
  assert.doesNotMatch(cookie, /Secure/);
  assert.match(auth.sessionCookie("tok", { secure: true }), /; Secure$/);
  assert.match(auth.clearedSessionCookie(), /^vellora_session=; .*Max-Age=0/);
});

test("createSession stores only a hash of the token it returns", async () => {
  const pool = fakePool();
  const token = await auth.createSession(pool, "user-1");
  const insert = pool.calls.find((call) => call.sql.startsWith("INSERT INTO sessions"));
  assert.ok(token.length >= 40);
  assert.deepEqual(insert.params, ["user-1", sha256(token), auth.SESSION_TTL_SECONDS]);
  assert.ok(!JSON.stringify(pool.calls).includes(token));
});

test("authorize refuses a request with no session cookie without querying", async () => {
  const pool = fakePool([{ id: "u", role: "admin" }]);
  const result = await auth.authorize(pool, requestWithCookie(), ["admin"]);
  assert.deepEqual(result, { status: 401, error: "Authentication required" });
  assert.equal(pool.calls.length, 0);
});

test("authorize refuses an unknown or expired session", async () => {
  const pool = fakePool([]);
  const result = await auth.authorize(pool, requestWithCookie("vellora_session=nope"), ["admin"]);
  assert.equal(result.status, 401);
  assert.deepEqual(pool.calls[0].params, [sha256("nope")]);
  assert.match(pool.calls[0].sql, /expires_at > NOW\(\)/);
  assert.match(pool.calls[0].sql, /is_active = TRUE/);
});

test("authorize refuses a valid session whose role is not allowed", async () => {
  const pool = fakePool([{ id: "u", role: "teacher" }]);
  const result = await auth.authorize(pool, requestWithCookie("vellora_session=t"), ["superadmin", "admin"]);
  assert.deepEqual(result, { status: 403, error: "Forbidden" });
});

test("authorize returns the user for a valid session with an allowed role", async () => {
  const user = { id: "u", role: "admin", email: "a@b.c", full_name: "A" };
  const pool = fakePool([user]);
  const result = await auth.authorize(pool, requestWithCookie("vellora_session=t"), ["superadmin", "admin"]);
  assert.deepEqual(result, { user: { ...user, must_change_password: false } });
});

const requestWithBearer = (token, cookie) => ({
  headers: { authorization: `Bearer ${token}`, ...(cookie ? { cookie } : {}) },
});

test("a bearer token is looked up by its hash and used instead of any cookie", async () => {
  const token = "a".repeat(43);
  const pool = fakePool([{ id: "u", role: "teacher" }]);
  const result = await auth.authorize(pool, requestWithBearer(token, "vellora_session=cookie"), ["teacher"]);
  assert.equal(result.user.id, "u");
  assert.deepEqual(pool.calls[0].params, [sha256(token)]);
  assert.equal(auth.usesBearer(requestWithBearer(token)), true);
  assert.equal(auth.usesBearer(requestWithCookie("vellora_session=t")), false);
});

test("a malformed Authorization header never falls back to the cookie", async () => {
  const pool = fakePool([{ id: "u", role: "admin" }]);
  const request = { headers: { authorization: "Basic abc", cookie: "vellora_session=t" } };
  assert.equal((await auth.authorize(pool, request, ["admin"])).status, 401);
  assert.equal(pool.calls.length, 0);
});

test("an account on a temporary password may only reach routes that allow it", async () => {
  const pool = fakePool([{ id: "u", role: "teacher", must_change_password: 1 }]);
  const request = requestWithBearer("b".repeat(43));
  const refused = await auth.authorize(pool, request, ["teacher"]);
  assert.equal(refused.status, 403);
  assert.equal(refused.code, "PASSWORD_CHANGE_REQUIRED");
  const allowed = await auth.authorize(pool, request, ["teacher"], { allowPasswordChangePending: true });
  assert.equal(allowed.user.must_change_password, true);
});

test("mobile sessions use the longer lifetime", async () => {
  const pool = fakePool();
  await auth.createSession(pool, "user-1", auth.MOBILE_SESSION_TTL_SECONDS);
  const insert = pool.calls.find((call) => call.sql.startsWith("INSERT INTO sessions"));
  assert.equal(insert.params[2], 30 * 24 * 60 * 60);
});

test("attempt limiter blocks after max failures until the window ends", () => {
  let clock = 0;
  const limiter = auth.createAttemptLimiter({ maxFailures: 3, windowMs: 10_000, now: () => clock });

  limiter.recordFailure("ip");
  limiter.recordFailure("ip");
  assert.equal(limiter.retryAfterSeconds("ip"), 0);
  limiter.recordFailure("ip");
  assert.equal(limiter.retryAfterSeconds("ip"), 10);
  assert.equal(limiter.retryAfterSeconds("other"), 0);

  clock = 10_000;
  assert.equal(limiter.retryAfterSeconds("ip"), 0);
});

test("attempt limiter reset clears failures and the key table stays bounded", () => {
  const limiter = auth.createAttemptLimiter({ maxFailures: 1, maxKeys: 2 });
  limiter.recordFailure("a");
  limiter.reset("a");
  assert.equal(limiter.retryAfterSeconds("a"), 0);

  limiter.recordFailure("b");
  limiter.recordFailure("c");
  limiter.recordFailure("d");
  assert.equal(limiter.retryAfterSeconds("b"), 0);
  assert.ok(limiter.retryAfterSeconds("d") > 0);
});

test("clientAddress ignores forwarding headers unless the proxy is trusted", () => {
  const request = {
    socket: { remoteAddress: "127.0.0.1" },
    headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.9", "x-real-ip": "198.51.100.7" },
  };
  assert.equal(auth.clientAddress(request), "127.0.0.1");
  assert.equal(auth.clientAddress(request, true), "203.0.113.9");
  assert.equal(auth.clientAddress({ ...request, headers: { "x-real-ip": "198.51.100.7" } }, true), "198.51.100.7");
  assert.equal(auth.clientAddress({ ...request, headers: {} }, true), "127.0.0.1");
  assert.equal(auth.clientAddress({ headers: {} }), "unknown");
});

test("destroySession deletes the session by token hash", async () => {
  const pool = fakePool();
  await auth.destroySession(pool, requestWithCookie("vellora_session=t"));
  assert.deepEqual(pool.calls, [{ sql: "DELETE FROM sessions WHERE token_hash = ?", params: [sha256("t")] }]);
});
