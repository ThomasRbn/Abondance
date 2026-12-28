import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useState } from "react"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { PutAway } from "@/components/put-away"
import { useFormatter } from "@/lib/use-formatter"
import { getPurchases, putAwayFn } from "@/pantry/pantry.functions"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/_authed/pantry_/put-away")({
  // Someone else may be putting it away.
  gcTime: 0,
  loader: () => getPurchases(),
  head: () => ({ meta: [{ title: `${m.put_away_title()} · Abondance` }] }),
  component: PutAwayPage,
})

function PutAwayPage() {
  const router = useRouter()
  const purchases = Route.useLoaderData()
  const format = useFormatter()
  const save = useServerFn(putAwayFn)
  const [isDone, setIsDone] = useState(false)
  return (
    <EditPage
      title={m.put_away_title()}
      back={
        <Link to="/pantry" className={backLinkClass}>
          <BackLabel>{m.pantry_title()}</BackLabel>
        </Link>
      }
    >
      <p role="status" className="text-sm text-muted-foreground">
        {purchases.length > 0
          ? m.put_away_description()
          : isDone
            ? m.put_away_done()
            : m.put_away_empty()}
      </p>
      {purchases.length > 0 && (
        <PutAway
          purchases={purchases}
          format={format}
          onSave={async (data) => {
            await save({ data })
            setIsDone(true)
            await router.invalidate({ sync: true })
          }}
        />
      )}
      <p className="text-sm text-muted-foreground">{m.put_away_elsewhere()}</p>
    </EditPage>
  )
}
