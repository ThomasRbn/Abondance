import { useRouter } from "@tanstack/react-router"
import { cn } from "cn"
import { Button, buttonVariants } from "@/components/ui/button"
import { m } from "@/paraglide/messages"

/** Shown instead of a page that could not be loaded, often out of reception. */
export function LoadError() {
  const router = useRouter()
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col items-center justify-center gap-3 p-5 text-center">
      <h1 className="text-lg font-semibold">{m.load_error_title()}</h1>
      <p className="text-sm text-muted-foreground">
        {m.load_error_description()}
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {/* A real page load: it can come from the device. */}
        <a href="/shopping" className={cn(buttonVariants(), "h-11 px-5")}>
          {m.load_error_list()}
        </a>
        <Button
          variant="outline"
          className="h-11 px-5"
          onClick={() => void router.invalidate()}
        >
          {m.load_error_retry()}
        </Button>
      </div>
    </main>
  )
}
