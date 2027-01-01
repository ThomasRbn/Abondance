import { createFileRoute, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { MainPage } from "@/components/main-page"
import { Pantry } from "@/components/pantry"
import { useFormatter } from "@/lib/use-formatter"
import { useToday } from "@/meals/use-today"
import { today } from "@/meals/week"
import { readPackageDate } from "@/pantry/package-date"
import {
  addStockFn,
  changeStockFn,
  getPantry,
  setRestockFn,
  undoMovementFn,
} from "@/pantry/pantry.functions"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/_authed/pantry")({
  // Someone else may have changed it.
  gcTime: 0,
  loader: async () => ({ ...(await getPantry()), day: today() }),
  head: () => ({ meta: [{ title: `${m.pantry_title()} · Abondance` }] }),
  component: PantryPage,
})

function PantryPage() {
  const router = useRouter()
  const { items, names, toPutAway, restock, canReadDates, day } =
    Route.useLoaderData()
  const add = useServerFn(addStockFn)
  const change = useServerFn(changeStockFn)
  const setRestock = useServerFn(setRestockFn)
  const undo = useServerFn(undoMovementFn)
  return (
    <MainPage title={m.pantry_title()} className="max-w-3xl">
      <Pantry
        items={items}
        names={names}
        toPutAway={toPutAway}
        restock={restock}
        today={useToday(day)}
        format={useFormatter()}
        readDate={canReadDates ? readPackageDate : null}
        actions={{
          add: (data) => add({ data }),
          change: (data) => change({ data }),
          undo: (id) => undo({ data: { id } }),
          restock: (data) => setRestock({ data }),
          refresh: () => router.invalidate({ sync: true }),
        }}
      />
    </MainPage>
  )
}
