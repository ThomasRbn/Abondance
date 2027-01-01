import { useEffect, useRef, useState } from "react"

/** One per step at most. It ends at a time, so nothing can slow it down. */
export type Timer = { step: number; endsAt: number }

/** Seconds left, never below zero. */
export const secondsLeft = ({ endsAt }: Timer, now: number) =>
  Math.max(Math.ceil((endsAt - now) / 1000), 0)

/** "4:05", or "1:04:05" from an hour on. */
export function formatCountdown(seconds: number): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = pad(seconds % 60)
  return hours > 0 ? `${hours}:${pad(minutes)}:${rest}` : `${minutes}:${rest}`
}

/** Three beeps. A browser only allows sound after a tap: see "start". */
function ring(audio: AudioContext | null) {
  navigator.vibrate?.([400, 200, 400, 200, 400])
  if (!audio) return
  for (const delay of [0, 0.5, 1]) {
    const beep = audio.createOscillator()
    const volume = audio.createGain()
    volume.gain.value = 0.3
    beep.frequency.value = 880
    beep.connect(volume).connect(audio.destination)
    beep.start(audio.currentTime + delay)
    beep.stop(audio.currentTime + delay + 0.25)
  }
}

/** The timers of a recipe. They go on whatever step is shown. */
export function useTimers() {
  const [timers, setTimers] = useState<Timer[]>([])
  const [now, setNow] = useState(() => Date.now())
  const audio = useRef<AudioContext | null>(null)
  const rung = useRef(new Set<Timer>())
  const isRunning = timers.some((timer) => secondsLeft(timer, now) > 0)

  useEffect(() => {
    if (!isRunning) return
    const tick = () => setNow(Date.now())
    const interval = setInterval(tick, 250)
    // A phone that slept catches up at once.
    document.addEventListener("visibilitychange", tick)
    return () => {
      clearInterval(interval)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [isRunning])

  useEffect(() => {
    for (const timer of timers) {
      if (secondsLeft(timer, now) > 0 || rung.current.has(timer)) continue
      rung.current.add(timer)
      ring(audio.current)
    }
  }, [timers, now])

  useEffect(() => () => void audio.current?.close(), [])

  return {
    timers: timers.map((timer) => ({
      step: timer.step,
      left: secondsLeft(timer, now),
    })),
    start(step: number, seconds: number) {
      if (typeof AudioContext !== "undefined") {
        audio.current ??= new AudioContext()
        void audio.current.resume()
      }
      const started = Date.now()
      setNow(started)
      setTimers((all) =>
        [
          ...all.filter((timer) => timer.step !== step),
          { step, endsAt: started + seconds * 1000 },
        ].sort((a, b) => a.step - b.step)
      )
    },
    stop(step: number) {
      setTimers((all) => all.filter((timer) => timer.step !== step))
    },
  }
}

/** Keeps the screen on, where the browser can: it needs HTTPS. */
export function useScreenOn() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    let isOver = false
    // The browser lets go of it each time the page is hidden.
    const ask = async () => {
      if (document.visibilityState !== "visible") return
      try {
        const next = await navigator.wakeLock?.request("screen")
        if (isOver) await next?.release()
        else lock = next ?? null
      } catch {
        // Refused, to save the battery for example.
      }
    }
    void ask()
    document.addEventListener("visibilitychange", ask)
    return () => {
      isOver = true
      document.removeEventListener("visibilitychange", ask)
      void lock?.release().catch(() => {})
    }
  }, [])
}
