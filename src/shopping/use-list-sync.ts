import { useEffect } from "react"
import {
  hasChecks,
  savePage,
  setOffline,
  syncList,
  useSavedList,
} from "./saved-list"

const retryDelay = 30_000

/** Whatever the page, sends what was checked off as soon as it can. */
export function useListSync() {
  const { isOffline, checks } = useSavedList()
  const isWaiting = isOffline || Object.keys(checks).length > 0

  useEffect(() => {
    void savePage()
    // The page that the service worker kept may be days old.
    if (hasChecks() || "saved" in document.documentElement.dataset) {
      void syncList()
    }
    const sync = () => {
      if (document.visibilityState === "visible") void syncList()
    }
    window.addEventListener("online", sync)
    window.addEventListener("offline", setOffline)
    document.addEventListener("visibilitychange", sync)
    return () => {
      window.removeEventListener("online", sync)
      window.removeEventListener("offline", setOffline)
      document.removeEventListener("visibilitychange", sync)
    }
  }, [])

  // A device can be online without reaching the server: no event says when.
  useEffect(() => {
    if (!isWaiting) return
    const timer = setInterval(() => void syncList(), retryDelay)
    return () => clearInterval(timer)
  }, [isWaiting])
}
