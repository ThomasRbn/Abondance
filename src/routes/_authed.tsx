import { createFileRoute, Outlet, redirect } from "@tanstack/react-router"
import { getSettings } from "@/settings/settings.functions"
import { useListSync } from "@/shopping/use-list-sync"

export const Route = createFileRoute("/_authed")({
  beforeLoad: ({ context }) => {
    if (!context.auth.hasAccounts) {
      throw redirect({ to: "/setup" })
    }
    if (!context.auth.user) {
      throw redirect({ to: "/sign-in" })
    }
    return { user: context.auth.user }
  },
  loader: () => getSettings(),
  component: AuthedLayout,
})

function AuthedLayout() {
  useListSync()
  return <Outlet />
}
