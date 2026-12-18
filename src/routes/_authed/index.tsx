import { GearSixIcon } from "@phosphor-icons/react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { buttonVariants } from "@/components/ui/button"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/_authed/")({ component: App })

function App() {
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col gap-6 p-5">
      <div className="flex flex-col gap-2">
        <h1 className="text-[32px] font-bold tracking-[-0.02em]">
          {m.home_title()}
        </h1>
        <p className="text-muted-foreground">{m.home_description()}</p>
      </div>
      <Link
        to="/settings"
        className={buttonVariants({ variant: "outline", size: "lg" })}
      >
        <GearSixIcon aria-hidden="true" />
        {m.settings_title()}
      </Link>
    </main>
  )
}
