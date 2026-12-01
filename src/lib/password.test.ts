import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, verifyPassword } from "./password.js";

test("hashPassword produces a salted scrypt hash and verifies the original password", async () => {
  const hash1 = await hashPassword("MonMotDePasse2026!");
  const hash2 = await hashPassword("MonMotDePasse2026!");

  assert.notEqual(hash1, hash2);
  assert.ok(hash1.startsWith("scrypt$"));
  assert.equal(await verifyPassword("MonMotDePasse2026!", hash1), true);
  assert.equal(await verifyPassword("MauvaisMotDePasse", hash1), false);
});

test("verifyPassword rejects malformed stored hashes safely", async () => {
  assert.equal(await verifyPassword("secret", ""), false);
  assert.equal(await verifyPassword("secret", "bcrypt$abc$def"), false);
  assert.equal(await verifyPassword("secret", "scrypt$short$short"), false);
});
