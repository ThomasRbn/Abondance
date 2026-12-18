import { Pool } from "pg"

// Imported by scripts run with plain Node: keep it free of path aliases.

/**
 * Opens a connection pool that copes with the database going away: a restart,
 * an update, a network cut.
 */
export function createPool(
  connectionString: string,
  options: { queryTimeout?: number } = {}
): Pool {
  const pool = new Pool({
    connectionString,
    // Give up on a database that does not answer, rather than wait forever.
    connectionTimeoutMillis: 5000,
    query_timeout: options.queryTimeout,
    // Notice a dead connection even while nothing is sent on it.
    keepAlive: true,
  })
  // An idle connection that drops is replaced on next use. Without a
  // listener, its error would stop the whole app.
  pool.on("error", (error) => {
    console.error(`Database connection lost: ${error.message}`)
  })
  return pool
}
