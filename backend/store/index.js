// store/index.js — pick the store based on the environment.
// DATABASE_URL set -> Postgres (production). Otherwise -> in-memory (dev/demo).

import { createMemoryStore } from "./memory.js";
import { createPostgresStore } from "./postgres.js";

export function createStore() {
  if (process.env.DATABASE_URL) {
    return createPostgresStore(process.env.DATABASE_URL);
  }
  return createMemoryStore();
}
