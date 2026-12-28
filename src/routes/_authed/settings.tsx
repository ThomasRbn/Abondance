import {
  ArrowLeftIcon,
  CaretRightIcon,
  SignOutIcon,
} from "@phosphor-icons/react"
import { createFileRoute, getRouteApi, Link } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useState } from "react"
import {
  listAccountsFn,
  signOutFn,
  updateMyLanguageFn,
} from "@/auth/auth.functions"
import { ChangePasswordForm } from "@/components/change-password-form"
import { HouseholdAccountsSection } from "@/components/household-accounts-section"
import { LanguageSelect } from "@/components/language-select"
import { RegionalSettingsForm } from "@/components/regional-settings-form"
import { Button } from "@/components/ui/button"
import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field"
import { Separator } from "@/components/ui/separator"
import { m } from "@/paraglide/messages"
import { getRegionalChoices } from "@/settings/settings.functions"
import { forgetList, hasChecks, syncList } from "@/shopping/saved-list"

export const Route = createFileRoute("/_authed/settings")({
  loader: async () => {
    const [regional, accounts] = await Promise.all([
      getRegionalChoices(),
      listAccountsFn(),
    ])
    return { ...regional, accounts }
  },
  head: () => ({ meta: [{ title: `${m.settings_title()} · Abondance` }] }),
  component: SettingsPage,
})

const authedRoute = getRouteApi("/_authed")

function SettingsPage() {
  const { region, currency } = authedRoute.useLoaderData()
  const { user } = Route.useRouteContext()
  const { regions, currencies, preview, about, accounts } =
    Route.useLoaderData()
  const signOut = useServerFn(signOutFn)
  const updateMyLanguage = useServerFn(updateMyLanguageFn)
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    setSigningOut(true)
    try {
      // The last chance to send what was checked off.
      if (hasChecks()) await syncList()
      await signOut()
      await forgetList()
      window.location.assign("/sign-in")
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col gap-8 p-5 pb-12">
      <div className="flex flex-col gap-3">
        <Link
          to="/"
          className="-ml-2 flex h-11 w-fit items-center gap-1.5 rounded-xl px-2 text-sm text-muted-foreground"
        >
          <ArrowLeftIcon aria-hidden="true" />
          {m.recipes_title()}
        </Link>
        <h1 className="text-[32px] font-bold tracking-[-0.02em]">
          {m.settings_title()}
        </h1>
      </div>

      <FieldSet>
        <FieldLegend className="font-semibold data-[variant=legend]:text-lg">
          {m.settings_personal_title()}
        </FieldLegend>

        <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted px-4 py-3">
          <span className="min-w-0 text-sm font-medium wrap-anywhere">
            {m.settings_signed_in_as({ username: user.username })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
          >
            <SignOutIcon aria-hidden="true" />
            {m.settings_sign_out()}
          </Button>
        </div>

        <LanguageSelect
          persist={(language) => updateMyLanguage({ data: { language } })}
        />

        <Separator />

        <ChangePasswordForm />
      </FieldSet>

      <FieldSet>
        <FieldLegend className="font-semibold data-[variant=legend]:text-lg">
          {m.settings_household_title()}
        </FieldLegend>
        <FieldDescription>
          {m.settings_household_description()}
        </FieldDescription>
        <Link
          to="/ingredients"
          className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-border-soft bg-card px-4 py-3 text-[15px] font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
        >
          {m.ingredients_title()}
          <CaretRightIcon
            aria-hidden="true"
            className="size-5 text-muted-foreground"
          />
        </Link>
        <Link
          to="/settings/ai"
          className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-border-soft bg-card px-4 py-3 text-[15px] font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
        >
          {m.ai_title()}
          <CaretRightIcon
            aria-hidden="true"
            className="size-5 text-muted-foreground"
          />
        </Link>
        <Link
          to="/settings/store"
          className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-border-soft bg-card px-4 py-3 text-[15px] font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
        >
          {m.store_title()}
          <CaretRightIcon
            aria-hidden="true"
            className="size-5 text-muted-foreground"
          />
        </Link>
        <Link
          to="/recipes/transfer"
          className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-border-soft bg-card px-4 py-3 text-[15px] font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
        >
          {m.transfer_title()}
          <CaretRightIcon
            aria-hidden="true"
            className="size-5 text-muted-foreground"
          />
        </Link>
        <RegionalSettingsForm
          initial={{ region, currency }}
          regions={regions}
          currencies={currencies}
          preview={preview}
        />

        <Separator />

        <HouseholdAccountsSection
          initialAccounts={accounts}
          currentUserId={user.id}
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
