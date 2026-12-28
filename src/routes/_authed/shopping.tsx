import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { useEffect, useMemo } from "react"
import { MainPage } from "@/components/main-page"
import { ShoppingList } from "@/components/shopping-list"
import { buttonVariants } from "@/components/ui/button"
import { useFormatter } from "@/lib/use-formatter"
import { useToday } from "@/meals/use-today"
import { today } from "@/meals/week"
import { m } from "@/paraglide/messages"
import { toBuy } from "@/shopping/list"
import {
  saveCheck,
  saveList,
  syncList,
  useSavedList,
  withChecks,
} from "@/shopping/saved-list"
import {
  addExtraFn,
  answerRestockFn,
  answerStockFn,
  editItemFn,
  finishShoppingFn,
  getShoppingList,
  removeExtraFn,
  setStapleFn,
  setToBuyFn,
  undoAnswerFn,
} from "@/shopping/shopping.functions"

export const Route = createFileRoute("/_authed/shopping")({
  // It changes with every meal, recipe and ingredient.
  gcTime: 0,
  loader: () => getShoppingList({ data: { day: today() } }),
  head: () => ({ meta: [{ title: `${m.shopping_title()} · Abondance` }] }),
  component: ShoppingPage,
})

function ShoppingPage() {
  const loaded = Route.useLoaderData()
  const { list, checks, isOffline } = useSavedList()
  useEffect(() => saveList(loaded), [loaded])
  // The page itself may come from the device, with an older list.
  const { day, suggestions, restock, ...latest } =
    list && list.readAt > loaded.readAt ? list : loaded
  const items = useMemo(
    () => withChecks(latest.items, checks),
    [latest.items, checks]
  )
  const router = useRouter()
  async function sync() {
    const result = await syncList()
    // Goes to the sign-in page.
    if (result === "signed-out") await router.invalidate()
    return result
  }
  const format = useFormatter()
  const setToBuy = useServerFn(setToBuyFn)
  const setStaple = useServerFn(setStapleFn)
  const addExtra = useServerFn(addExtraFn)
  const answerRestock = useServerFn(answerRestockFn)
  const removeExtra = useServerFn(removeExtraFn)
  const edit = useServerFn(editItemFn)
  const answer = useServerFn(answerStockFn)
  const undoAnswer = useServerFn(undoAnswerFn)
  const finish = useServerFn(finishShoppingFn)
  const now = useToday(day)
  useEffect(() => {
    if (now !== day) void syncList()
  }, [now, day])
  return (
    <MainPage title={m.shopping_title()} className="max-w-3xl">
      <div className="flex flex-col gap-3 pb-8">
        <p className="text-sm text-muted-foreground">
          {m.shopping_description()}
        </p>
        {isOffline && (
          <p
            role="status"
            className="rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning-ink"
          >
            {m.shopping_offline()}
          </p>
        )}
        <ShoppingList
          items={items}
          suggestions={suggestions}
          restock={restock}
          format={format}
          actions={{
            setToBuy: (ingredientId, toBuy) =>
              setToBuy({ data: { ingredientId, toBuy, day } }),
            setStaple: (ingredientId, staple) =>
              setStaple({ data: { ingredientId, staple } }),
            addExtra: (data) => addExtra({ data }),
            answerRestock: (data) => answerRestock({ data }),
            removeExtra: (id) => removeExtra({ data: { id } }),
            edit: (data) => edit({ data }),
            answer: async (data) => {
              // Something changed in the meantime: the list says what.
              if (!(await answer({ data: { ...data, day } }))) {
                throw new Error("The need changed")
              }
            },
            undoAnswer: (name) => undoAnswer({ data: { name } }),
            check: (item, isChecked) => {
              saveCheck(item, isChecked)
              void sync()
            },
            finish: async () => {
              // What is still unchecked there would stay to buy.
              if ((await sync()) !== "done") throw new Error("Offline")
              await finish({ data: { day } })
            },
            refresh: sync,
          }}
        />
        {!isOffline && toBuy(items).length > 0 && (
          <Link
            to="/shopping/online"
            className={cn(buttonVariants({ variant: "outline" }), "h-13")}
          >
            {m.cart_open()}
          </Link>
        )}
      </div>
      {items.length === 0 && (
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
