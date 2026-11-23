// agent.js — the object a developer actually uses.
//
//   const agent = Acta.register({ name, owner, scopes });
//   const { allowed, receipt } = await agent.act("charge:payments", { amount: 420 });
//
// Every call to act() is evaluated against the passport's scopes, recorded as a
// signed, hash-chained receipt (allowed OR blocked), and appended to the ledger.

import { mintPassport, publicKeyOf, publicView } from "./passport.js";
import { evaluate } from "./policy.js";
import { makeReceipt, verifyChain } from "./receipt.js";
import { LocalLedger } from "./ledger.js";

export class ScopeError extends Error {
  constructor(reason, action) {
    super(`Acta blocked "${action}": ${reason}`);
    this.name = "ScopeError";
    this.action = action;
    this.reason = reason;
  }
}

export class Agent {
  constructor({ passport, privateKey, ledger }) {
    this.passport = passport;
    this._privateKey = privateKey;
    this.ledger = ledger || new LocalLedger();
    this._seq = 0;
    // If the ledger mirrors to a public endpoint, publish the passport first
    // so receipts have somewhere to land.
    if (this.ledger.endpoint && typeof this.ledger.publishPassport === "function") {
      this.ledger.publishPassport(this.publicPassport);
    }
  }

  /** Public, shareable identity (no private key). */
  get publicPassport() {
    return publicView(this.passport);
  }

  /**
   * Record (and enforce) one action.
   * @param {string} action e.g. "charge:payments"
   * @param {object} [params] e.g. { amount: 420 }
   * @returns {{allowed:boolean, reason:string, receipt:object}}
   */
  act(action, params = {}) {
    const decision = evaluate(this.passport.scopes, action, params);
    const receipt = makeReceipt({
      seq: this._seq++,
      passportId: this.passport.id,
      action,
      params,
      result: decision.allowed ? "allowed" : "blocked",
      reason: decision.reason,
      prevHash: this.ledger.lastHash,
      privateKey: this._privateKey,
    });
    this.ledger.append(receipt);
    return { allowed: decision.allowed, reason: decision.reason, receipt };
  }

  /**
   * Run `fn` only if the action is in scope; otherwise throw ScopeError.
   * The attempt is logged either way.
   */
  async guard(action, params, fn) {
    const { allowed, reason } = this.act(action, params);
    if (!allowed) throw new ScopeError(reason, action);
    return await fn();
  }

  /**
   * Wrap a tool function so every call is logged and scope-checked.
   * @returns {(params?:object)=>Promise<any>}
   */
  wrap(action, fn) {
    return (params = {}) => this.guard(action, params, () => fn(params));
  }

  /** Verify this agent's own chain is intact and signed by its passport. */
  verify() {
    return verifyChain(this.ledger.byPassport(this.passport.id), publicKeyOf(this.passport));
  }
}

export const Acta = {
  /**
   * Mint a passport and return a ready-to-use agent.
   * @param {object} opts { name, owner, scopes, ledger? }
   */
  register(opts) {
    const { passport, privateKey } = mintPassport(opts);
    return new Agent({ passport, privateKey, ledger: opts.ledger });
  },

  /** Verify any chain against a passport's public view. */
  verifyChain(receipts, passport) {
    return verifyChain(receipts, publicKeyOf(passport));
  },

  LocalLedger,
  ScopeError,
};
