// Type definitions for @actahq/agent

export interface Passport {
  id: string;
  name: string;
  owner: string;
  scopes: string[];
  publicKey: string;
  createdAt: string;
  version: number;
}

export interface Receipt {
  seq: number;
  passportId: string;
  action: string;
  params: Record<string, unknown> | null;
  result: "allowed" | "blocked";
  reason: string;
  prevHash: string;
  ts: string;
  hash: string;
  sig: string;
}

export interface ActResult {
  allowed: boolean;
  reason: string;
  receipt: Receipt;
}

export interface ChainResult {
  ok: boolean;
  brokenAt: number | null;
  reason: string;
}

export interface LedgerOptions {
  file?: string;
  endpoint?: string;
  onAppend?: (receipt: Receipt) => void;
}

export class LocalLedger {
  constructor(opts?: LedgerOptions);
  append(receipt: Receipt): Receipt;
  all(): Receipt[];
  byPassport(passportId: string): Receipt[];
  readonly lastHash: string | null;
}

export class ScopeError extends Error {
  action: string;
  reason: string;
}

export class Agent {
  passport: Passport;
  ledger: LocalLedger;
  readonly publicPassport: Omit<Passport, never>;
  act(action: string, params?: Record<string, unknown>): ActResult;
  guard<T>(action: string, params: Record<string, unknown>, fn: () => Promise<T> | T): Promise<T>;
  wrap<T>(action: string, fn: (params?: Record<string, unknown>) => Promise<T> | T): (params?: Record<string, unknown>) => Promise<T>;
  verify(): ChainResult;
}

export interface RegisterOptions {
  name: string;
  owner: string;
  scopes: string[];
  ledger?: LocalLedger;
}

export const Acta: {
  register(opts: RegisterOptions): Agent;
  verifyChain(receipts: Receipt[], passport: Passport): ChainResult;
  LocalLedger: typeof LocalLedger;
  ScopeError: typeof ScopeError;
};
