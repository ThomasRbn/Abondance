import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { createPasses } from "@/pantry/barcode"
import { m } from "@/paraglide/messages"

type Problem = "insecure" | "denied" | "failed"

const problems: Record<Problem, () => string> = {
  insecure: m.scan_camera_insecure,
  denied: m.scan_camera_denied,
  failed: m.scan_camera_failed,
}

/** Leaves the phone time to breathe between two images. */
const pause = 100

/** Films, and says which code passes, once per pass. */
export function BarcodeCamera({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const latest = useRef(onCode)
  latest.current = onCode
  // Kept when the camera stops: what is still there was already counted.
  const passes = useRef(createPasses())
  const [isVisible, setIsVisible] = useState(true)
  const [isReady, setIsReady] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [attempt, setAttempt] = useState(0)

  // The camera is off while nobody looks: phones cut it anyway.
  useEffect(() => {
    const follow = () => setIsVisible(!document.hidden)
    follow()
    document.addEventListener("visibilitychange", follow)
    return () => document.removeEventListener("visibilitychange", follow)
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: "attempt" starts it again.
  useEffect(() => {
    if (!isVisible) return
    let isOver = false
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    setProblem(null)
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setProblem(window.isSecureContext ? "failed" : "insecure")
        return
      }
      try {
        // Asked for first: the reader is useless without it.
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: "environment", width: { ideal: 1280 } },
        })
        if (isOver) return stop()
        const element = video.current
        if (!element) return
        element.srcObject = stream
        const { loadReader, readCodes } = await import("@/pantry/reader")
        await Promise.all([element.play(), loadReader()])
        if (isOver) return
        setIsReady(true)
        const canvas = document.createElement("canvas")
        const context = canvas.getContext("2d", { willReadFrequently: true })
        const look = async () => {
          const image = context && visiblePart(element, context)
          const codes = image ? await readCodes(image) : []
          if (isOver) return
          for (const code of passes.current(codes, performance.now())) {
            // Not on iOS, where the list alone says so.
            navigator.vibrate?.(50)
            latest.current(code)
          }
          timer = setTimeout(() => void look().catch(fail), pause)
        }
        await look()
      } catch (error) {
        fail(error)
      }
    }
    function fail(error: unknown) {
      if (isOver) return
      const isDenied =
        error instanceof DOMException && error.name === "NotAllowedError"
      setProblem(isDenied ? "denied" : "failed")
      stop()
    }
    function stop() {
      clearTimeout(timer)
      for (const track of stream?.getTracks() ?? []) track.stop()
      setIsReady(false)
    }
    void start()
    return () => {
      isOver = true
      stop()
    }
  }, [isVisible, attempt])

  return (
    <div className="flex flex-col gap-3">
      <div
        className="relative aspect-4/3 overflow-hidden rounded-2xl bg-foreground/90"
        hidden={problem !== null}
      >
        <video
          ref={video}
          muted
          playsInline
          aria-label={m.scan_camera()}
          className="size-full object-cover"
        />
        {isReady ? (
          <div
            aria-hidden="true"
            className="absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-white/80"
          />
        ) : (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-background">
            {m.scan_starting()}
          </p>
        )}
      </div>
      {problem && (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning-ink"
        >
          <p>{problems[problem]()}</p>
          {problem !== "insecure" && (
            <Button
              variant="outline"
              className="h-11"
              onClick={() => setAttempt(attempt + 1)}
            >
              {m.scan_retry()}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** What the page shows of the image: the rest could hide another product. */
function visiblePart(
  video: HTMLVideoElement,
  context: CanvasRenderingContext2D
): ImageData | null {
  const { videoWidth, videoHeight } = video
  if (!videoWidth || !videoHeight) return null
  const width = Math.round(Math.min(videoWidth, (videoHeight * 4) / 3))
  const height = Math.round(Math.min(videoHeight, (videoWidth * 3) / 4))
  const { canvas } = context
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const [x, y] = [(videoWidth - width) / 2, (videoHeight - height) / 2]
  context.drawImage(video, x, y, width, height, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}
