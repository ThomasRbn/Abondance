import { createFileRoute, Link } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { BarcodeCamera } from "@/components/barcode-camera"
import { BackLabel, backLinkClass, EditPage } from "@/components/edit-page"
import { ScanSession } from "@/components/scan-session"
import { useFormatter } from "@/lib/use-formatter"
import {
  getKnownNames,
  linkBarcodeFn,
  scanBarcodeFn,
  undoMovementFn,
} from "@/pantry/pantry.functions"
import { m } from "@/paraglide/messages"

export const Route = createFileRoute("/_authed/pantry_/scan")({
  loader: () => getKnownNames(),
  head: () => ({ meta: [{ title: `${m.scan_title()} · Abondance` }] }),
  component: ScanPage,
})

function ScanPage() {
  const names = Route.useLoaderData()
  const scan = useServerFn(scanBarcodeFn)
  const link = useServerFn(linkBarcodeFn)
  const undo = useServerFn(undoMovementFn)
  return (
    <EditPage
      title={m.scan_title()}
      back={
        <Link to="/pantry" className={backLinkClass}>
          <BackLabel>{m.pantry_title()}</BackLabel>
        </Link>
      }
    >
      <p className="text-sm text-muted-foreground">{m.scan_description()}</p>
      <ScanSession
        names={names}
        format={useFormatter()}
        camera={(onCode) => <BarcodeCamera onCode={onCode} />}
        actions={{
          scan: (code) => scan({ data: { code } }),
          link: (data) => link({ data }),
          undo: (id) => undo({ data: { id } }),
        }}
      />
      <p className="text-sm text-muted-foreground">
        <a
          href="https://openfoodfacts.org"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2"
        >
          {m.scan_source()}
        </a>
      </p>
    </EditPage>
  )
}
