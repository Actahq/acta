// verify.js — the backend's integrity check. Mirrors the SDK's receipt hashing
// EXACTLY so the server can independently recompute and reject anything forged.
// This is what makes the ledger trustworthy rather than self-reported.

import { createHash, createPublicKey, verify as edVerify } from "node:crypto";

export const GENESIS = "0".repeat(64);

export function hashReceipt(core) {
  const canonical = JSON.stringify([
    core.seq,
    core.passportId,
    core.action,
    core.params ?? null,
    core.result,
    core.reason ?? "",
    core.prevHash,
    core.ts,
  ]);
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Validate one incoming receipt against a passport and the last stored receipt.
 * @returns {{ok:true} | {ok:false, code:number, reason:string}}
 */
export function checkReceipt(receipt, passport, last) {
  // 1. Contents must hash to the claimed hash.
  if (hashReceipt(receipt) !== receipt.hash) {
    return { ok: false, code: 400, reason: "hash does not match contents" };
  }
  // 2. Signature must be the passport's.
  let publicKey;
  try {
    publicKey = createPublicKey(passport.publicKey);
  } catch {
    return { ok: false, code: 400, reason: "passport public key unreadable" };
  }
  const sigOk = edVerify(null, Buffer.from(receipt.hash, "hex"), publicKey, Buffer.from(receipt.sig, "base64"));
  if (!sigOk) {
    return { ok: false, code: 400, reason: "signature not valid for this passport" };
  }
  // 3. Must extend the chain with no gaps or forks.
  const expectedPrev = last ? last.hash : GENESIS;
  const expectedSeq = last ? last.seq + 1 : 0;
  if (receipt.prevHash !== expectedPrev) {
    return { ok: false, code: 409, reason: `chain fork: prevHash does not match last receipt (expected seq ${expectedSeq})` };
  }
  if (receipt.seq !== expectedSeq) {
    return { ok: false, code: 409, reason: `out-of-order: expected seq ${expectedSeq}, got ${receipt.seq}` };
  }
  return { ok: true };
}

/**
 * Re-verify a whole stored chain (used by the public /verify endpoint).
 * Because receipts are stored as exact bytes, content hashes recompute cleanly.
 * @returns {{ok:boolean, brokenAt:number|null, reason:string}}
 */
export function verifyChain(receipts, passport) {
  let publicKey;
  try {
    publicKey = createPublicKey(passport.publicKey);
  } catch {
    return { ok: false, brokenAt: null, reason: "passport public key unreadable" };
  }
  let prev = GENESIS;
  for (const r of receipts) {
    if (hashReceipt(r) !== r.hash) return { ok: false, brokenAt: r.seq, reason: "contents were altered (hash mismatch)" };
    if (r.prevHash !== prev) return { ok: false, brokenAt: r.seq, reason: "chain broken (a receipt was removed or reordered)" };
    const sigOk = edVerify(null, Buffer.from(r.hash, "hex"), publicKey, Buffer.from(r.sig, "base64"));
    if (!sigOk) return { ok: false, brokenAt: r.seq, reason: "signature invalid (not signed by this passport)" };
    prev = r.hash;
  }
  return { ok: true, brokenAt: null, reason: "intact" };
}
