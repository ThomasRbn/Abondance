import {
  createFileRoute,
  getRouteApi,
  Link,
  useRouter,
} from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { cn } from "cn"
import { getCart, saveReportFn, startCartRunFn } from "@/cart/cart.functions"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { OnlineCart } from "@/components/online-cart"
import { buttonVariants } from "@/components/ui/button"
import { useFormatter } from "@/lib/use-formatter"
import { today } from "@/meals/week"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/_authed/shopping_/online")({
  // It changes with the list.
  gcTime: 0,
  loader: () => getCart({ data: { day: today() } }),
  head: () => ({ meta: [{ title: `${m.cart_title()} · Abondance` }] }),
  component: OnlineCartPage,
})

const authedRoute = getRouteApi("/_authed")

function OnlineCartPage() {
  const router = useRouter()
  const { run, settings, left } = Route.useLoaderData()
  const { currency } = authedRoute.useLoaderData()
  const format = useFormatter()
  const start = useServerFn(startCartRunFn)
  const save = useServerFn(saveReportFn)
  return (
    <EditPage
      title={m.cart_title()}
      back={
        <Link to="/shopping" className={backLinkClass}>
          <BackLabel>{m.shopping_title()}</BackLabel>
        </Link>
      }
    >
      <p className="text-sm text-muted-foreground">{m.cart_description()}</p>
      {settings.store || run ? (
        <OnlineCart
          run={run}
          settings={settings}
          left={left}
          currency={currency}
          format={format}
          actions={{
            start: async () => {
              await start({ data: { day: today() } })
              await router.invalidate({ sync: true })
            },
            save: async (report) => {
              const isSaved = await save({ data: { ...report, day: today() } })
              if (isSaved) await router.invalidate({ sync: true })
              return isSaved
            },
          }}
        />
      ) : (
        <div className="flex flex-col items-start gap-2 rounded-2xl bg-muted p-4">
          <h2 className="font-semibold">{m.cart_no_store_title()}</h2>
          <p className="text-sm text-muted-foreground">
            {m.cart_no_store_description()}
          </p>
          <Link
            to="/settings/store"
            className={cn(buttonVariants(), "mt-2 h-11 px-5")}
          >
            {m.cart_no_store_open()}
          </Link>
        </div>
      )}
    </EditPage>
  )
}
