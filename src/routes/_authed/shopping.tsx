import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { cn } from "cn"
import { useEffect } from "react"
import { MainPage } from "@/components/main-page"
import { ShoppingList } from "@/components/shopping-list"
import { buttonVariants } from "@/components/ui/button"
import { useFormatter } from "@/lib/use-formatter"
import { useToday } from "@/meals/use-today"
import { today } from "@/meals/week"
import { m } from "@/paraglide/messages"
import { getShoppingList } from "@/shopping/shopping.functions"

export const Route = createFileRoute("/_authed/shopping")({
  // It changes with every meal, recipe and ingredient.
  gcTime: 0,
  loader: () => getShoppingList({ data: { day: today() } }),
  head: () => ({ meta: [{ title: `${m.shopping_title()} · Abondance` }] }),
  component: ShoppingPage,
})

function ShoppingPage() {
  const { day, items } = Route.useLoaderData()
  const router = useRouter()
  const format = useFormatter()
  const now = useToday(day)
  useEffect(() => {
    if (now !== day) void router.invalidate()
  }, [now, day, router])
  return (
    <MainPage title={m.shopping_title()} className="max-w-3xl">
      {items.length > 0 ? (
        <div className="flex flex-col gap-3 pb-8">
          <p className="text-sm text-muted-foreground">
            {m.shopping_description()}
          </p>
          <ShoppingList items={items} format={format} />
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <h2 className="text-lg font-semibold">{m.shopping_empty_title()}</h2>
          <p className="max-w-xs text-sm text-muted-foreground">
            {m.shopping_empty_description()}
          </p>
          <Link to="/week" className={cn(buttonVariants(), "mt-2 h-11 px-5")}>
            {m.week_open()}
          </Link>
        </div>
      )}
    </MainPage>
  )
}
