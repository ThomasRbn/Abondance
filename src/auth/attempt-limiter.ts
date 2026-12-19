const MAX_FAILURES = 10
const WINDOW_MS = 5 * 60 * 1000
const MAX_KEYS = 10_000

export type AttemptLimiter = ReturnType<typeof createAttemptLimiter>

/**
 * Slows down password guessing: 10 failures per key, then nothing until
 * 5 minutes after the first one. Kept in memory: there is one server process,
 * and a restart only gives a guesser 10 more tries.
 */
export function createAttemptLimiter({
  maxFailures = MAX_FAILURES,
  windowMs = WINDOW_MS,
  maxKeys = MAX_KEYS,
  now = Date.now,
} = {}) {
  const entries = new Map<string, { count: number; resetAt: number }>()

  function makeRoom() {
    if (entries.size < maxKeys) return
    for (const [key, entry] of entries) {
      if (entry.resetAt <= now()) entries.delete(key)
    }
    // Still full: drop the oldest, so made-up names cannot fill the memory.
    for (const key of entries.keys()) {
      if (entries.size < maxKeys) break
      entries.delete(key)
    }
  }

  return {
    /**
     * Counts an attempt before it runs, so that simultaneous guesses cannot
     * slip through. Returns null when the limit is reached.
     */
    reserve(key: string) {
      let entry = entries.get(key)
      if (!entry || entry.resetAt <= now()) {
        entries.delete(key)
        makeRoom()
        entry = { count: 0, resetAt: now() + windowMs }
        entries.set(key, entry)
      }
      if (entry.count >= maxFailures) return null
      entry.count++
      const reserved = entry
      return {
        /** The password was right: forget earlier failures. */
        succeed() {
          if (entries.get(key) === reserved) entries.delete(key)
        },
        /** The attempt proved nothing about the password: do not count it. */
        cancel() {
          reserved.count--
        },
      }
    },
    size: () => entries.size,
  }
}
