const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const fcm = require("../fcm");
const notifications = require("../notifications");
const reminders = require("../reminders");
const office = require("../office");
const staff = require("../staff");
const homework = require("../homework");

const serviceAccount = () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  return {
    publicKey,
    account: {
      projectId: "vellora-test",
      clientEmail: "push@vellora-test.iam.gserviceaccount.com",
      privateKey: privateKey.export({ type: "pkcs8", format: "pem" }),
      tokenUri: "https://oauth2.googleapis.com/token",
    },
  };
};

test("the Firebase sign-in JWT is signed with the service account key", () => {
  const { account, publicKey } = serviceAccount();
  const jwt = fcm.signedAssertion(account, 1_800_000_000);
  const [header, claims, signature] = jwt.split(".");
  assert.ok(crypto.verify("RSA-SHA256", Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, "base64url")));
  const payload = JSON.parse(Buffer.from(claims, "base64url").toString());
  assert.equal(payload.iss, account.clientEmail);
  assert.equal(payload.scope, "https://www.googleapis.com/auth/firebase.messaging");
  assert.equal(payload.exp - payload.iat, 3600);
});

test("push messages carry string data and the default Android channel", () => {
  const message = fcm.buildMessage("tok", { title: "Hi", body: "There", data: { studentId: "s1", homeworkIds: ["a", "b"] } });
  assert.deepEqual(message.message.data, { studentId: "s1", homeworkIds: '["a","b"]' });
  assert.equal(message.message.android.notification.channel_id, "default");
  assert.equal(fcm.isDeadToken(404, {}), true);
  assert.equal(fcm.isDeadToken(400, { details: [{ errorCode: "UNREGISTERED" }] }), true);
  assert.equal(fcm.isDeadToken(500, {}), false);
});

test("sendToTokens signs in once, sends to each phone and reports dead tokens", async () => {
  const { account } = serviceAccount();
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.includes("oauth2")) return { ok: true, status: 200, json: async () => ({ access_token: "abc", expires_in: 3600 }) };
    const token = JSON.parse(options.body).message.token;
    if (token === "gone") return { ok: false, status: 404, json: async () => ({ error: { status: "NOT_FOUND" } }) };
    return { ok: true, status: 200, json: async () => ({ name: "m1" }) };
  };
  const result = await fcm.sendToTokens(["t1", "t2", "gone", "t1"], { title: "A", body: "B" }, { serviceAccount: account, fetchImpl });
  assert.deepEqual(result, { sent: 2, failed: 1, deadTokens: ["gone"] });
  assert.equal(calls.filter((call) => call.url.includes("oauth2")).length, 1);
  const send = calls.find((call) => call.url.includes("fcm.googleapis.com"));
  assert.equal(send.url, "https://fcm.googleapis.com/v1/projects/vellora-test/messages:send");
  assert.equal(send.options.headers.Authorization, "Bearer abc");
  assert.deepEqual(await fcm.sendToTokens([], { title: "A", body: "B" }, { serviceAccount: account, fetchImpl }), { sent: 0, failed: 0, deadTokens: [] });
});

test("teachers can only notify their own class; others cannot send", async () => {
  const pool = { query: async () => [[{ id: "x" }]] };
  const teacher = { id: "t", role: "teacher", assigned_class: "Nursery" };
  await assert.rejects(notifications.send(pool, teacher, { audience: "all", title: "a", message: "b" }), /own class only/);
  await assert.rejects(notifications.send(pool, { ...teacher, assigned_class: null }, { audience: "class", title: "a", message: "b" }), /no class assigned/);
  await assert.rejects(notifications.send(pool, { id: "p", role: "parent" }, { audience: "class", title: "a", message: "b" }), /Only the principal/);
  await assert.rejects(notifications.send(pool, { id: "o", role: "principal" }, { audience: "everyone", title: "a", message: "b" }), /Choose who/);
  await assert.rejects(notifications.send(pool, { id: "o", role: "principal" }, { audience: "all", title: " ", message: "b" }), /title/);
  await assert.rejects(notifications.send(pool, { id: "o", role: "principal" }, { audience: "all", title: "a", message: "x".repeat(1001) }), /at most 1000/);
});

test("push tokens are validated", async () => {
  const pool = { query: async () => [{ affectedRows: 1 }] };
  await assert.rejects(notifications.registerToken(pool, { id: "u" }, { token: "short" }), /Invalid push token/);
  await assert.rejects(notifications.registerToken(pool, { id: "u" }, { token: "a".repeat(40), platform: "web" }), /Invalid platform/);
  assert.deepEqual(await notifications.registerToken(pool, { id: "u" }, { token: `fcm:${"a".repeat(40)}` }), { registered: true });
});

test("the homework reminder runs between 8 and 11 PM India time, once a day", async () => {
  assert.deepEqual(reminders.indiaClock(new Date("2026-12-21T14:30:00Z")), { date: "2026-12-21", hour: 20 });
  assert.deepEqual(reminders.indiaClock(new Date("2026-12-21T19:00:00Z")), { date: "2026-12-22", hour: 0 });
  const claims = [];
  const pool = {
    query: async (sql, params) => {
      if (sql.startsWith("INSERT IGNORE INTO scheduled_runs")) {
        claims.push(params);
        return [{ affectedRows: claims.length === 1 ? 1 : 0 }];
      }
      return [[]];
    },
  };
  assert.equal(await reminders.tick(pool, new Date("2026-12-21T12:00:00Z")), null); // 5:30 PM
  assert.deepEqual(await reminders.tick(pool, new Date("2026-12-21T14:31:00Z")), { children: 0, notified: 0 });
  assert.equal(await reminders.tick(pool, new Date("2026-12-21T14:32:00Z")), null);
  assert.deepEqual(claims[0], ["homework-reminder", "2026-12-21"]);
  assert.deepEqual(reminders.reminderFor({ name: "Parth Jadhav", homework: [{ title: "Colouring" }] }), {
    title: "Is Parth's homework done?",
    body: "Colouring. Tap to mark it Done or Not yet.",
  });
});

test("a Principal designation gives the principal role", () => {
  assert.equal(staff.accountRole({ designation: "Principle" }, "staff"), "principal");
  assert.equal(staff.accountRole({ designation: "Principal", assignedClass: "Sr.KG" }, "teacher"), "principal");
  assert.equal(staff.accountRole({ designation: "Teacher", assignedClass: "Sr.KG" }, "principal"), "teacher");
  assert.equal(staff.accountRole({ designation: "Helper" }, "principal"), "staff");
});

test("office fee slots and academic year follow the portal", () => {
  const slots = office.feeSlotsFor("Jr.KG");
  assert.deepEqual(Object.keys(slots), ["kit", "installment1", "installment2", "installment3", "sportsAnnual"]);
  assert.equal(Object.values(slots).reduce((sum, slot) => sum + slot.amount, 0), 43200);
  assert.equal(slots.installment3.name, "4. 3rd Installment");
  assert.equal(office.academicYear("2026-12-21"), "2026-2027");
  assert.equal(office.academicYear("2027-03-01"), "2026-2027");
  assert.equal(office.academicYear("2027-06-10"), "2027-2028");
});

test("office actions are refused for teachers and parents", async () => {
  const pool = { query: async () => [[]] };
  for (const role of ["teacher", "parent", "staff"]) {
    await assert.rejects(office.summary(pool, { id: "u", role }), /Only the principal/);
    await assert.rejects(office.recordPayment(pool, { id: "u", role }, {}), /Only the principal/);
  }
});

test("homework dates: next day and DATE columns read in local time", () => {
  assert.equal(homework.nextDay("2026-12-31"), "2027-01-01");
  assert.equal(homework.dateText(new Date(2026, 11, 21)), "2026-12-21");
  assert.equal(homework.dateText(null), null);
});
