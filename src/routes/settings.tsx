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
  const { regions, currencies, preview, about } = Route.useLoaderData()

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

      <section
        aria-labelledby="settings-about-title"
        className="flex flex-col gap-3"
      >
        <h2 id="settings-about-title" className="text-lg font-semibold">
          {m.settings_about_title()}
        </h2>
        <dl className="flex flex-col gap-2 rounded-2xl bg-muted p-4 text-sm">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-muted-foreground">
              {m.settings_about_version()}
            </dt>
            <dd className="font-mono font-medium">{about.version}</dd>
          </div>
          {about.commit && (
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">
                {m.settings_about_commit()}
              </dt>
              <dd className="font-mono font-medium" title={about.commit}>
                {about.commit.slice(0, 7)}
              </dd>
            </div>
          )}
          {about.builtAt && (
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-muted-foreground">
                {m.settings_about_built_at()}
              </dt>
              <dd className="font-medium">{about.builtAt}</dd>
            </div>
          )}
        </dl>
      </section>
    </main>
  )
}
