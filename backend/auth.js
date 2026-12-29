// auth.js — Acta's own session tokens. No external auth provider.
//
// After a user proves their email (via the OTP flow in server.js), we mint a
// compact HS256 JWT signed with SESSION_SECRET. requireUser verifies it. In
// production set SESSION_SECRET; in local dev we persist a generated one so
// sessions survive restarts. No dependencies — just node:crypto.

import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));

function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const f = join(__dirname, ".acta-session-secret");
  if (existsSync(f)) return readFileSync(f, "utf8").trim();
  const s = randomBytes(32).toString("hex");
  try { writeFileSync(f, s); } catch {}
  console.warn("[auth] using a generated dev SESSION_SECRET — set SESSION_SECRET in production");
  return s;
}
const SECRET = sessionSecret();

const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlToBuf = (s) => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");

/** Mint a session token for a verified user. */
export function issueSession({ id, email }, ttlDays = 30) {
  const h = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64url(JSON.stringify({ sub: id, email, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + ttlDays * 86400 }));
  const s = b64url(createHmac("sha256", SECRET).update(`${h}.${p}`).digest());
  return `${h}.${p}.${s}`;
}

/** Verify a session token and return { sub, email }. Throws on any failure. */
export function verifySession(token) {
  const [h, p, s] = String(token).split(".");
  if (!h || !p || !s) throw new Error("malformed token");
  const expected = createHmac("sha256", SECRET).update(`${h}.${p}`).digest();
  const sig = b64urlToBuf(s);
  if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) throw new Error("bad signature");
  const payload = JSON.parse(b64urlToBuf(p).toString("utf8"));
  if (payload.exp && Date.now() / 1000 > payload.exp) throw new Error("session expired");
  return { sub: payload.sub, email: payload.email };
}
