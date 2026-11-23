// ledger.js — where receipts are stored.
//
// LocalLedger keeps the chain in memory and (optionally) mirrors every receipt
// to a sink: a file on disk, and/or a remote "public ledger" endpoint. The remote
// transport is a thin stub here — point it at your Acta service when it exists.

import { appendFileSync } from "node:fs";

export class LocalLedger {
  /**
   * @param {object} [opts]
   * @param {string} [opts.file]     Append each receipt as a JSON line to this path.
   * @param {string} [opts.endpoint] POST each receipt here (the public ledger).
   * @param {(receipt:object)=>void} [opts.onAppend] Custom sink.
   */
  constructor(opts = {}) {
    this.receipts = [];
    this.file = opts.file || null;
    this.endpoint = opts.endpoint || null;
    this.apiKey = opts.apiKey || null;
    this.onAppend = opts.onAppend || null;
  }

  #headers() {
    const h = { "content-type": "application/json" };
    if (this.apiKey) h["authorization"] = "Bearer " + this.apiKey;
    return h;
  }

  /** Publish an agent's public passport to the ledger (needed before receipts). */
  async publishPassport(passport) {
    if (!this.endpoint || typeof fetch !== "function") return;
    try {
      await fetch(this.endpoint + "/v1/passports", {
        method: "POST", headers: this.#headers(), body: JSON.stringify(passport),
      });
    } catch { /* offline-first */ }
  }

  append(receipt) {
    this.receipts.push(receipt);
    if (this.file) {
      try { appendFileSync(this.file, JSON.stringify(receipt) + "\n"); } catch { /* best effort */ }
    }
    if (this.onAppend) {
      try { this.onAppend(receipt); } catch { /* best effort */ }
    }
    if (this.endpoint) this.#mirror(receipt);
    return receipt;
  }

  async #mirror(receipt) {
    // Fire-and-forget to the public ledger. No-op if fetch/endpoint unavailable.
    try {
      if (typeof fetch !== "function") return;
      await fetch(this.endpoint + "/v1/receipts", {
        method: "POST",
        headers: this.#headers(),
        body: JSON.stringify(receipt),
      });
    } catch { /* offline-first: never block the agent on the ledger */ }
  }

  all() {
    return [...this.receipts];
  }

  byPassport(passportId) {
    return this.receipts.filter((r) => r.passportId === passportId);
  }

  get lastHash() {
    return this.receipts.length ? this.receipts[this.receipts.length - 1].hash : null;
  }
}
