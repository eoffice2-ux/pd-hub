import { runWithRequestDb } from "../_lib/postgres.js";

/**
 * Request-scoped PostgreSQL/Hyperdrive connection sharing across all /api/* handlers.
 */
export async function onRequest(context) {
  return runWithRequestDb(context, () => context.next());
}
