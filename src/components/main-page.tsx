import {
  BookOpenIcon,
  CalendarBlankIcon,
  GearSixIcon,
  JarIcon,
  ShoppingCartSimpleIcon,
} from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { buttonVariants } from "@/components/ui/button"
import { m } from "@/paraglide/messages"
import { useSavedList } from "@/shopping/saved-list"

const tabs = [
  { to: "/", label: m.recipes_title, Icon: BookOpenIcon },
  { to: "/week", label: m.week_title, Icon: CalendarBlankIcon },
  { to: "/shopping", label: m.shopping_title, Icon: ShoppingCartSimpleIcon },
  { to: "/pantry", label: m.pantry_title, Icon: JarIcon },
] as const

/**
 * The frame of the main sections: tabs at the bottom on a phone, on the left
 * on wider screens. What sticks to the bottom must stay above the tabs: see
 * "--tabs" in styles.css.
 */
export function MainPage({
  title,
  className,
  children,
}: {
  title: string
  className?: string
  children: React.ReactNode
}) {
  const { isOffline } = useSavedList()
  return (
    <div className="flex min-h-svh flex-col md:flex-row">
      <main
        className={cn(
          "mx-auto flex w-full max-w-5xl min-w-0 flex-1 flex-col gap-6 px-5 pt-5",
          className
        )}
      >
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-[32px] font-bold tracking-[-0.02em]">{title}</h1>
          <Link
            to="/settings"
            aria-label={m.settings_title()}
            className={cn(
              buttonVariants({ variant: "ghost" }),
              "size-11 [&_svg]:size-6"
            )}
          >
            <GearSixIcon aria-hidden="true" className="size-6" />
          </Link>
        </div>
        {children}
      </main>
      <nav
        aria-label={m.nav_label()}
        className="sticky bottom-0 z-10 flex h-(--tabs) border-t border-border bg-card px-5 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:top-0 md:order-first md:h-svh md:w-24 md:flex-col md:gap-2 md:border-t-0 md:border-r md:px-2 md:py-5 lg:w-55 lg:px-3"
      >
        {tabs.map(({ to, label, Icon }) => (
          <Link
            key={to}
            to={to}
            // Without a network, only the service worker has a page to show.
            reloadDocument={isOffline}
            activeOptions={{ exact: to === "/", includeSearch: false }}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-medium text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/30 aria-[current=page]:font-semibold aria-[current=page]:text-primary md:min-h-16 md:flex-none lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-[15px] lg:aria-[current=page]:bg-primary-soft"
          >
            <Icon aria-hidden="true" className="size-6" />
            {label()}
          </Link>
        ))}
      </nav>
    </div>
  )
}
