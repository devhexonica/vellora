const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const passwords = require("../password");

test("hashPassword produces a salted scrypt hash that verifies", async () => {
  const first = await passwords.hashPassword("correct horse battery");
  const second = await passwords.hashPassword("correct horse battery");

  assert.match(first, /^scrypt\$32768\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.notEqual(first, second);
  assert.equal(await passwords.verifyPassword("correct horse battery", first), true);
  assert.equal(await passwords.verifyPassword("correct horse batterY", first), false);
  assert.equal(passwords.needsRehash(first), false);
});

test("missing, disabled and malformed hashes never verify", async () => {
  for (const stored of [null, undefined, "", "!", "$2b$10$TEMP_HASH_CHANGE_ME_ADMIN", "scrypt$3$8$1$AAAA$AAAA", "scrypt$32768$8$1$c2FsdHNhbHQ=$c2hvcnQ="]) {
    assert.equal(await passwords.verifyPassword("anything", stored), false, String(stored));
    assert.equal(passwords.needsRehash(stored), true, String(stored));
  }
});

test("legacy unsalted SHA-256 hashes verify once and are flagged for rehash", async () => {
  const legacy = crypto.createHash("sha256").update("old-password").digest("hex");
  assert.equal(await passwords.verifyPassword("old-password", legacy), true);
  assert.equal(await passwords.verifyPassword("wrong-password", legacy), false);
  assert.equal(passwords.needsRehash(legacy), true);
});

test("overlong passwords are rejected without hashing", async () => {
  const stored = await passwords.hashPassword("short-enough-pw");
  assert.equal(await passwords.verifyPassword("x".repeat(passwords.MAX_PASSWORD_LENGTH + 1), stored), false);
});
