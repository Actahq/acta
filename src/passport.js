// passport.js — an agent's verifiable identity.
// A passport is a signed record of who owns an agent and what it is allowed to do.
// Each passport carries an ed25519 keypair; every receipt the agent writes is
// signed with the private key, so anyone with the public key can verify the log.

import { generateKeyPairSync, createPublicKey } from "node:crypto";
import { randomBytes } from "node:crypto";

/** Generate a short, human-readable passport id like "AC-7F3A9C". */
function mintId() {
  return "AC-" + randomBytes(3).toString("hex").toUpperCase();
}

/**
 * Mint a new passport (identity + keypair) for an agent.
 * @param {object} opts
 * @param {string} opts.name   Human name of the agent, e.g. "ShopPilot".
 * @param {string} opts.owner  Who is accountable for it, e.g. "Northwind Commerce".
 * @param {string[]} opts.scopes  What it is allowed to do (see policy.js grammar).
 * @returns {{passport: object, privateKey: import('node:crypto').KeyObject}}
 */
export function mintPassport({ name, owner, scopes = [] }) {
  if (!name) throw new Error("passport requires a name");
  if (!owner) throw new Error("passport requires an owner (who is accountable)");

  const { publicKey, privateKey } = generateKeyPairSync("ed25519");

  const passport = {
    id: mintId(),
    name,
    owner,
    scopes,
    // public key is shared openly so the ledger can be verified by anyone
    publicKey: publicKey.export({ type: "spki", format: "pem" }),
    createdAt: new Date().toISOString(),
    version: 1,
  };

  return { passport, privateKey };
}

/** Rebuild a KeyObject from a passport's PEM public key, for verification. */
export function publicKeyOf(passport) {
  return createPublicKey(passport.publicKey);
}

/** The subset of a passport that is safe to publish on the open ledger. */
export function publicView(passport) {
  const { id, name, owner, scopes, publicKey, createdAt, version } = passport;
  return { id, name, owner, scopes, publicKey, createdAt, version };
}
