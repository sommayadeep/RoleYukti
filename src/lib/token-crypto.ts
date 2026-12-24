import { createHmac, createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function key() {
  const bytes = Buffer.from(process.env.GITHUB_TOKEN_KEY ?? "", "base64");
  if (bytes.length !== 32) throw new Error("Invalid GITHUB_TOKEN_KEY");
  return bytes;
}

export function seal(token: string, user: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(Buffer.from(user));
  const body = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString("base64");
}

export function unseal(value: string, user: string) {
  const bytes = Buffer.from(value, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(user));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8");
}

// Bind the preview response to one account and one immutable resume snapshot.
export function previewReceipt(user: string, resumeId: string, source: string) {
  const signingKey = createHmac("sha256",key()).update("RoleYukti preview v1").digest();
  return createHmac("sha256",signingKey)
    .update(JSON.stringify([user,resumeId,source])).digest("base64url");
}
