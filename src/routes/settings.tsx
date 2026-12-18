import { ArrowLeftIcon } from "@phosphor-icons/react"
import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router"
import { LanguageSelect } from "@/components/language-select"
import { RegionalSettingsForm } from "@/components/regional-settings-form"
import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field"
import { m } from "@/paraglide/messages"
import { getRegionalChoices } from "@/settings/settings.functions"

export const Route = createFileRoute("/settings")({
  loader: () => getRegionalChoices(),
  head: () => ({ meta: [{ title: `${m.settings_title()} · Abondance` }] }),
  component: SettingsPage,
})

const rootRoute = getRouteApi("__root__")

function SettingsPage() {
  const { region, currency } = rootRoute.useLoaderData()
  const { regions, currencies, preview } = Route.useLoaderData()

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col gap-8 p-5">
      <div className="flex flex-col gap-3">
        <Link
          to="/"
          className="-ml-2 flex h-11 w-fit items-center gap-1.5 rounded-xl px-2 text-sm text-muted-foreground"
        >
          <ArrowLeftIcon aria-hidden="true" />
          {m.back_home()}
        </Link>
        <h1 className="text-[32px] font-bold tracking-[-0.02em]">
          {m.settings_title()}
        </h1>
      </div>

      <FieldSet>
        <FieldLegend className="font-semibold data-[variant=legend]:text-lg">
          {m.settings_personal_title()}
        </FieldLegend>
        <LanguageSelect />
      </FieldSet>

      <FieldSet>
        <FieldLegend className="font-semibold data-[variant=legend]:text-lg">
          {m.settings_household_title()}
        </FieldLegend>
        <FieldDescription>
          {m.settings_household_description()}
        </FieldDescription>
        <RegionalSettingsForm
          initial={{ region, currency }}
          regions={regions}
          currencies={currencies}
          preview={preview}
        />
      </FieldSet>
    </main>
  )
}
