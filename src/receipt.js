// receipt.js — tamper-evident receipts, hash-chained per agent.
//
// Every action an agent takes produces a receipt. Each receipt embeds the hash
// of the previous one (prevHash), forming a chain: if any past receipt is edited
// or removed, every hash after it stops matching, so tampering is detectable.
// Each receipt is also signed with the agent's passport key.

import { createHash, sign as edSign, verify as edVerify } from "node:crypto";

const GENESIS = "0".repeat(64);

/** Deterministic hash of a receipt's contents (everything except hash + sig). */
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
 * Build and sign a receipt.
 * @param {object} args
 * @param {number} args.seq
 * @param {string} args.passportId
 * @param {string} args.action
 * @param {object} args.params
 * @param {"allowed"|"blocked"} args.result
 * @param {string} args.reason
 * @param {string} args.prevHash
 * @param {import('node:crypto').KeyObject} args.privateKey
 */
export function makeReceipt({ seq, passportId, action, params, result, reason, prevHash, privateKey }) {
  const core = {
    seq,
    passportId,
    action,
    params: params ?? null,
    result,
    reason: reason ?? "",
    prevHash: prevHash ?? GENESIS,
    ts: new Date().toISOString(),
  };
  const hash = hashReceipt(core);
  const sig = edSign(null, Buffer.from(hash, "hex"), privateKey).toString("base64");
  return { ...core, hash, sig };
}

/**
 * Verify a full chain of receipts against a passport's public key.
 * Checks: hash integrity, chain linkage, and signatures.
 * @returns {{ok: boolean, brokenAt: number|null, reason: string}}
 */
export function verifyChain(receipts, publicKey) {
  let prev = GENESIS;
  for (const r of receipts) {
    const recomputed = hashReceipt(r);
    if (recomputed !== r.hash) {
      return { ok: false, brokenAt: r.seq, reason: "contents were altered (hash mismatch)" };
    }
    if (r.prevHash !== prev) {
      return { ok: false, brokenAt: r.seq, reason: "chain broken (a receipt was removed or reordered)" };
    }
    const sigOk = edVerify(null, Buffer.from(r.hash, "hex"), publicKey, Buffer.from(r.sig, "base64"));
    if (!sigOk) {
      return { ok: false, brokenAt: r.seq, reason: "signature invalid (not signed by this passport)" };
    }
    prev = r.hash;
  }
  return { ok: true, brokenAt: null, reason: "intact" };
}

export { GENESIS };
