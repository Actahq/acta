// signer.js — the server's single ed25519 signing key (managed mode).
//
// In managed mode, agents don't hold keys. The server signs every receipt with
// ONE key, so the key is the ledger's root of trust. In production it MUST come
// from the ACTA_SIGNING_KEY env var (a pkcs8 PEM private key). For local dev,
// if that's unset we generate and persist a key so the chain stays stable across
// restarts (gitignored — never ships to production).

import { generateKeyPairSync, createPrivateKey, createPublicKey, sign as edSign } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEV_PATH = join(__dirname, ".acta-signing-key.pem");

function loadOrCreate() {
  let env = process.env.ACTA_SIGNING_KEY;
  if (env && env.includes("PRIVATE KEY")) {
    if (env.includes("\\n") && !env.includes("\n")) env = env.replace(/\\n/g, "\n"); // single-line env var
    return createPrivateKey(env);
  }
  if (existsSync(DEV_PATH)) return createPrivateKey(readFileSync(DEV_PATH, "utf8"));
  const { privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(DEV_PATH, privateKey.export({ type: "pkcs8", format: "pem" }));
  console.warn("[signer] ACTA_SIGNING_KEY not set — generated a dev key at backend/.acta-signing-key.pem. Set ACTA_SIGNING_KEY in production.");
  return privateKey;
}

const privateKey = loadOrCreate();
export const SERVER_PUBLIC_KEY_PEM = createPublicKey(privateKey).export({ type: "spki", format: "pem" });

/** Sign a hex-encoded receipt hash; returns a base64 signature. */
export function signHashHex(hex) {
  return edSign(null, Buffer.from(hex, "hex"), privateKey).toString("base64");
}
