import test from "node:test";
import assert from "node:assert/strict";
import { encryptToken, decryptToken } from "../src/lib/token-crypto.ts";
import { verifyGitHubToken } from "../src/lib/github-scan.ts";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

test("encryptToken and decryptToken round-trip with unique nonces", () => {
  const token = "github_pat_example_secret_value";
  const a = encryptToken(token, TEST_KEY);
  const b = encryptToken(token, TEST_KEY);

  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.ciphertext, b.ciphertext);
  assert.equal(decryptToken(a, TEST_KEY), token);
  assert.equal(decryptToken(b, TEST_KEY), token);
});

test("decryptToken fails with wrong key", () => {
  const token = "github_pat_example_secret_value";
  const encrypted = encryptToken(token, TEST_KEY);
  const wrongKey = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
  assert.throws(() => decryptToken(encrypted, wrongKey));
});

test("verifyGitHubToken validates login and rejects mismatched username", async () => {
  const mockFetch = async () =>
    new Response(JSON.stringify({ login: "sommayadeep" }), { status: 200 });

  const ok = await verifyGitHubToken("test-token", "sommayadeep", mockFetch);
  assert.equal(ok.ok, true);

  const mismatch = await verifyGitHubToken("test-token", "otheruser", mockFetch);
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) assert.equal(mismatch.status, 400);
});
