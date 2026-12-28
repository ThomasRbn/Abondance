import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { StoreSettingsForm } from "@/components/store-settings-form"
import { m } from "@/paraglide/messages"
import { getStoreSettings, saveStoreSettingsFn } from "@/store/store.functions"

export const Route = createFileRoute("/_authed/settings_/store")({
  loader: () => getStoreSettings(),
  head: () => ({ meta: [{ title: `${m.store_title()} · Abondance` }] }),
  component: StoreSettingsPage,
})

function StoreSettingsPage() {
  const router = useRouter()
  const save = useServerFn(saveStoreSettingsFn)
  return (
    <EditPage
      title={m.store_title()}
      back={
        <Link to="/settings" className={backLinkClass}>
          <BackLabel>{m.settings_title()}</BackLabel>
        </Link>
      }
    >
      <p className="text-sm text-muted-foreground">{m.store_description()}</p>
      <StoreSettingsForm
        initial={Route.useLoaderData()}
        save={async (data) => {
          await save({ data })
          // Another visit must not start from what was there before.
          await router.invalidate()
        }}
      />
    </EditPage>
  )
}
