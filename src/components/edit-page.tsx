import { ArrowLeftIcon } from "@phosphor-icons/react"
import { cn } from "cn"
import { m } from "@/paraglide/messages"

export const backLinkClass =
  "-ml-2 flex h-11 w-fit items-center gap-1.5 rounded-xl px-2 text-sm text-muted-foreground"

/** The frame shared by the screens with a form. */
export function EditPage({
  title,
  back,
  wide = false,
  children,
}: {
  title: React.ReactNode
  back: React.ReactNode
  /** Room for two columns on a large screen. */
  wide?: boolean
  children: React.ReactNode
}) {
  return (
    <main
      className={cn(
        "mx-auto flex min-h-svh max-w-xl flex-col gap-6 px-5 pt-5",
        wide && "lg:max-w-6xl"
      )}
    >
      <div className="flex flex-col gap-3">
        {back}
        <h1 className="text-[32px] font-bold tracking-[-0.02em]">{title}</h1>
      </div>
      {children}
    </main>
  )
}

export function BackLabel({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <ArrowLeftIcon aria-hidden="true" />
      {children ?? m.recipes_title()}
    </>
  )
}
