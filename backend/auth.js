// auth.js — verify a Supabase Auth JWT (the logged-in user's session token).
//
// Supabase issues either HS256 tokens (signed with the project JWT secret) or
// asymmetric tokens (RS256/ES256, verified against the project's JWKS). We
// support both: HS256 when SUPABASE_JWT_SECRET is set, otherwise JWKS fetched
// from SUPABASE_JWKS_URL (or derived from SUPABASE_URL). No external deps.

import { createHmac, timingSafeEqual, createPublicKey, verify as cryptoVerify } from "node:crypto";

const b64urlToBuf = (s) => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");

let _jwksCache = { url: null, keys: {}, at: 0 };
async function getJwk(kid) {
  const url = process.env.SUPABASE_JWKS_URL ||
    (process.env.SUPABASE_URL ? `${process.env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1/.well-known/jwks.json` : null);
  if (!url) throw new Error("no JWKS url configured");
  const fresh = Date.now() - _jwksCache.at < 10 * 60 * 1000;
  if (!(_jwksCache.url === url && fresh && _jwksCache.keys[kid])) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`jwks fetch failed (${res.status})`);
    const { keys } = await res.json();
    _jwksCache = { url, keys: Object.fromEntries((keys || []).map((k) => [k.kid, k])), at: Date.now() };
  }
  const jwk = _jwksCache.keys[kid];
  if (!jwk) throw new Error("signing key not found in JWKS");
  return jwk;
}

/** Verify a Supabase JWT and return { sub, email }. Throws on any failure. */
export async function verifyJwt(token) {
  const [h, p, s] = String(token).split(".");
  if (!h || !p || !s) throw new Error("malformed token");
  const header = JSON.parse(b64urlToBuf(h).toString("utf8"));
  const payload = JSON.parse(b64urlToBuf(p).toString("utf8"));
  const signingInput = `${h}.${p}`;
  const sig = b64urlToBuf(s);

  if (header.alg === "HS256") {
    const secret = process.env.SUPABASE_JWT_SECRET;
    if (!secret) throw new Error("HS256 token but SUPABASE_JWT_SECRET not set");
    const expected = createHmac("sha256", secret).update(signingInput).digest();
    if (sig.length !== expected.length || !timingSafeEqual(sig, expected)) throw new Error("bad signature");
  } else if (header.alg === "RS256" || header.alg === "ES256") {
    const key = createPublicKey({ key: await getJwk(header.kid), format: "jwk" });
    const data = Buffer.from(signingInput);
    const ok = header.alg === "RS256"
      ? cryptoVerify("sha256", data, key, sig)
      : cryptoVerify("sha256", data, { key, dsaEncoding: "ieee-p1363" }, sig);
    if (!ok) throw new Error("bad signature");
  } else {
    throw new Error(`unsupported alg ${header.alg}`);
  }

  if (payload.exp && Date.now() / 1000 > payload.exp) throw new Error("token expired");
  const email = payload.email || (payload.user_metadata && payload.user_metadata.email) || null;
  return { sub: payload.sub, email };
}
