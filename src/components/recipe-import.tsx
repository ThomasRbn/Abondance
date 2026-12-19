import { UploadSimpleIcon } from "@phosphor-icons/react"
import { useBlocker } from "@tanstack/react-router"
import { useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { m } from "@/paraglide/messages"
import {
  type DuplicateChoice,
  duplicateChoices,
  type ExistingRecipe,
  type ExportedRecipe,
  findDuplicates,
  type ImportActions,
  type ImportReport,
  importRecipes,
  readExport,
} from "@/recipes/transfer"

const choiceLabels: Record<DuplicateChoice, () => string> = {
  skip: m.transfer_choice_skip,
  replace: m.transfer_choice_replace,
  copy: m.transfer_choice_copy,
}

const countLabel = (count: number) =>
  count === 1
    ? m.recipes_found_one({ count })
    : m.recipes_found_other({ count })

/** Imports recipes from a file. Never replaces one unless asked to. */
export function RecipeImport({
  existing,
  actions,
  onImported,
}: {
  existing: ExistingRecipe[]
  actions: ImportActions
  onImported: () => Promise<void>
}) {
  const picker = useRef<HTMLInputElement>(null)
  const lastChosen = useRef<File>(null)
  const [file, setFile] = useState<{
    recipes: ExportedRecipe[]
    unreadable: string[]
  } | null>(null)
  const [choices, setChoices] = useState<Record<number, DuplicateChoice>>({})
  const [progress, setProgress] = useState<number | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [report, setReport] = useState<ImportReport | null>(null)

  useBlocker({
    shouldBlockFn: () =>
      progress !== null && !window.confirm(m.transfer_import_leave()),
    enableBeforeUnload: () => progress !== null,
  })

  const items = file
    ? findDuplicates(file.recipes, existing).map((item, index) => ({
        ...item,
        index,
        choice: choices[index] ?? ("skip" as const),
      }))
    : []
  const duplicates = items.filter((item) => item.existing)
  const added = items.length - duplicates.length
  const kept = items.filter((item) => !item.existing || item.choice !== "skip")

  async function handleFile(chosen: File) {
    lastChosen.current = chosen
    setFile(null)
    setChoices({})
    setReport(null)
    setFailure(null)
    try {
      const text = await chosen.text()
      // Another file was chosen while this one was being read.
      if (lastChosen.current !== chosen) return
      const result = readExport(text)
      if (!result.ok) {
        setFailure(
          result.error === "NEWER_VERSION"
            ? m.transfer_import_error_newer()
            : m.transfer_import_error_unreadable()
        )
      } else if (result.recipes.length + result.unreadable.length === 0) {
        setFailure(m.transfer_import_error_empty())
      } else {
        setFile(result)
      }
    } catch {
      if (lastChosen.current !== chosen) return
      setFailure(m.transfer_import_error_unreadable())
    }
  }

  async function handleImport() {
    setProgress(0)
    try {
      setReport(await importRecipes(items, actions, setProgress))
      setFile(null)
      await onImported()
    } finally {
      setProgress(null)
    }
  }

  const importing = progress !== null
  return (
    <div className="flex flex-col gap-3">
      <input
        ref={picker}
        type="file"
        accept=".json,application/json"
        aria-label={m.transfer_import_choose()}
        tabIndex={-1}
        className="sr-only"
        disabled={importing}
        onChange={(event) => {
          const chosen = event.target.files?.[0]
          // The same file can be chosen again.
          event.target.value = ""
          if (chosen) void handleFile(chosen)
        }}
      />
      <Button
        variant="outline"
        className="h-13 text-base font-semibold aria-disabled:opacity-50"
        disabled={importing}
        focusableWhenDisabled
        onClick={() => picker.current?.click()}
      >
        <UploadSimpleIcon aria-hidden="true" className="size-5" />
        {m.transfer_import_choose()}
      </Button>

      {file && (
        <>
          <p className="text-[15px]">
            {m.transfer_import_new({ recipes: countLabel(added) })}
          </p>
          {file.unreadable.length > 0 && (
            <Titles
              text={m.transfer_import_unreadable()}
              titles={file.unreadable}
            />
          )}
          {duplicates.length > 0 && (
            <Duplicates
              items={duplicates}
              disabled={importing}
              choose={(indexes, choice) =>
                setChoices((current) => ({
                  ...current,
                  ...Object.fromEntries(
                    indexes.map((index) => [index, choice])
                  ),
                }))
              }
            />
          )}
          {duplicates.some((item) => item.choice === "replace") && (
            <p className="rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning-ink">
              {m.transfer_import_replace_warning()}
            </p>
          )}
          <Button
            className="h-13 text-base font-semibold aria-disabled:opacity-50"
            disabled={importing || kept.length === 0}
            focusableWhenDisabled
            onClick={() => void handleImport()}
          >
            {importing
              ? m.transfer_import_progress({
                  done: progress,
                  total: items.length,
                })
              : m.transfer_import_start({ recipes: countLabel(kept.length) })}
          </Button>
        </>
      )}

      <div aria-live="assertive" className="text-sm text-destructive">
        {failure}
      </div>
      <div aria-live="polite">
        {report && (
          <div className="flex flex-col gap-2 rounded-2xl bg-muted p-4 text-sm">
            <p className="font-semibold">
              {m.transfer_report_imported({
                recipes: countLabel(report.imported),
              })}
            </p>
            {report.skipped > 0 && (
              <p>
                {m.transfer_report_skipped({
                  recipes: countLabel(report.skipped),
                })}
              </p>
            )}
            {report.failed.length > 0 && (
              <Titles
                text={m.transfer_report_failed()}
                titles={report.failed}
              />
            )}
            {report.withoutPhoto.length > 0 && (
              <Titles
                text={m.transfer_report_without_photo()}
                titles={report.withoutPhoto}
              />
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function Titles({ text, titles }: { text: string; titles: string[] }) {
  return (
    <div className="text-sm text-destructive">
      <p>{text}</p>
      <ul className="list-disc pl-5">
        {titles.map((title, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes in place
          <li key={index} className="wrap-anywhere">
            {title}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Duplicates({
  items,
  disabled,
  choose,
}: {
  items: { index: number; recipe: ExportedRecipe; choice: DuplicateChoice }[]
  disabled: boolean
  choose: (indexes: number[], choice: DuplicateChoice) => void
}) {
  const id = useId()
  const [first] = items
  const common = items.every((item) => item.choice === first?.choice)
    ? (first?.choice ?? "")
    : ""
  const select = (
    label: string,
    value: DuplicateChoice | "",
    indexes: number[]
  ) => (
    <NativeSelect
      aria-label={label}
      className="w-44 shrink-0"
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const choice = duplicateChoices.find(
          (item) => item === event.target.value
        )
        if (choice) choose(indexes, choice)
      }}
    >
      {value === "" && (
        <NativeSelectOption value="">
          {m.transfer_choice_mixed()}
        </NativeSelectOption>
      )}
      {duplicateChoices.map((choice) => (
        <NativeSelectOption key={choice} value={choice}>
          {choiceLabels[choice]()}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  )
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="text-[15px] font-semibold">
        {m.transfer_duplicates_title({ recipes: countLabel(items.length) })}
      </h3>
      <ul className="max-h-96 divide-y divide-border-soft overflow-y-auto rounded-2xl border border-border-soft bg-card">
        {items.length > 1 && (
          <li className="flex items-center justify-between gap-3 py-2 pr-2 pl-4">
            <span className="text-[15px] font-semibold">
              {m.transfer_duplicates_all()}
            </span>
            {select(
              m.transfer_duplicates_all(),
              common,
              items.map(({ index }) => index)
            )}
          </li>
        )}
        {items.map(({ index, recipe, choice }) => (
          <li
            key={index}
            className="flex items-center justify-between gap-3 py-2 pr-2 pl-4"
          >
            <span className="min-w-0 text-[15px] wrap-anywhere">
              {recipe.title}
            </span>
            {select(recipe.title, choice, [index])}
          </li>
        ))}
      </ul>
    </section>
  )
}
