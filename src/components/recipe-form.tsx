import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaretDownIcon,
  PlusIcon,
  TrashIcon,
  WarningIcon,
} from "@phosphor-icons/react"
import { useBlocker } from "@tanstack/react-router"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { ReadingDifferences } from "@/components/reading-differences"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Textarea } from "@/components/ui/textarea"
import { ingredientKey } from "@/ingredients/key"
import { knownKeys, similarIngredients } from "@/ingredients/similar"
import { m } from "@/paraglide/messages"
import { applyAll, applyDifference, compareDrafts } from "@/recipes/compare"
import {
  type DraftError,
  type DraftErrors,
  emptyIngredient,
  emptyStep,
  hasSettings,
  type IngredientDraft,
  isBlankIngredient,
  isBlankStep,
  nextKey,
  parseDraft,
  type RecipeDraft,
  type StepDraft,
  sameContent,
} from "@/recipes/draft"
import { unitLabel } from "@/recipes/format"
import {
  limits,
  type RecipeInput,
  type SaveRecipeResult,
} from "@/recipes/recipes.schema"
import {
  findSuspicious,
  type Suspicion,
  type Suspicions,
} from "@/recipes/suspicious"
import { units } from "@/recipes/units"

function errorMessage(error: DraftError): string {
  switch (error) {
    case "title_missing":
      return m.recipe_edit_error_title_missing()
    case "servings":
      return m.recipe_edit_error_servings({ max: limits.servings })
    case "duration":
      return m.recipe_edit_error_duration()
    case "quantity":
      return m.recipe_edit_error_quantity()
    case "quantity_missing":
      return m.recipe_edit_error_quantity_missing()
    case "name_missing":
      return m.recipe_edit_error_name_missing()
    case "step_text_missing":
      return m.recipe_edit_error_step_text_missing()
    case "temperature":
      return m.recipe_edit_error_temperature({ max: limits.temperature })
    case "step_duration":
      return m.recipe_edit_error_step_duration()
  }
}

const fieldId = (name: string) => `recipe-${name}`
const errorId = (name: string) => `recipe-${name}-error`

function suspicionMessage(suspicion: Suspicion): string {
  switch (suspicion.reason) {
    case "title_missing":
      return m.review_title_missing()
    case "quantity_missing":
      return m.review_quantity_missing()
    case "unreadable":
      return m.review_unreadable()
    case "unusual":
      return m.review_unusual()
    case "on_page":
      return m.review_on_page({ text: suspicion.text })
  }
}

/** By field: what refuses the recipe, and what deserves a second look. */
type Problems = { errors: DraftErrors; suspicions: Suspicions }

/** What links a control to its label and its error. */
function control(name: string, { errors, suspicions }: Problems) {
  const invalid = name in errors
  const suspicious = !invalid && name in suspicions
  return {
    id: fieldId(name),
    "aria-invalid": invalid || undefined,
    "aria-describedby": invalid || suspicious ? errorId(name) : undefined,
    "data-suspicious": suspicious || undefined,
  }
}

function ProblemText({
  name,
  errors,
  suspicions,
}: Problems & { name: string }) {
  const error = errors[name]
  const suspicion = suspicions[name]
  if (!error && suspicion) {
    return (
      <p
        id={errorId(name)}
        className="flex items-center gap-1.5 text-sm text-warning-ink"
      >
        <WarningIcon aria-hidden="true" className="size-4 shrink-0" />
        <span className="min-w-0 wrap-anywhere">
          {suspicionMessage(suspicion)}
        </span>
      </p>
    )
  }
  if (!error) return null
  return (
    <p id={errorId(name)} className="text-sm text-destructive">
      {errorMessage(error)}
    </p>
  )
}

function IconButton(props: React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant="ghost"
      className="size-11 text-muted-foreground [&_svg]:size-5"
      {...props}
    />
  )
}

type RowActions = {
  isFirst: boolean
  isLast: boolean
  move: (offset: -1 | 1) => void
  remove: () => void
}

/** Up and down rather than dragging: it works one-handed and by keyboard. */
function MoveButtons({
  name,
  label,
  isFirst,
  isLast,
  move,
}: RowActions & { name: string; label: string }) {
  return (
    <>
      <IconButton
        id={fieldId(`${name}-up`)}
        aria-label={m.recipe_edit_move_up({ row: label })}
        disabled={isFirst}
        onClick={() => move(-1)}
      >
        <ArrowUpIcon aria-hidden="true" />
      </IconButton>
      <IconButton
        id={fieldId(`${name}-down`)}
        aria-label={m.recipe_edit_move_down({ row: label })}
        disabled={isLast}
        onClick={() => move(1)}
      >
        <ArrowDownIcon aria-hidden="true" />
      </IconButton>
    </>
  )
}

function RemoveButton({
  label,
  remove,
}: Pick<RowActions, "remove"> & { label: string }) {
  return (
    <IconButton
      aria-label={m.recipe_edit_remove({ row: label })}
      onClick={remove}
    >
      <TrashIcon aria-hidden="true" />
    </IconButton>
  )
}

function IngredientRow({
  row,
  number,
  problems,
  change,
  addNext,
  ingredientsId,
  catalog,
  ...actions
}: RowActions & {
  row: IngredientDraft
  number: number
  problems: Problems
  change: (changes: Partial<IngredientDraft>) => void
  addNext: () => void
  ingredientsId: string
  /** Given to say which names are new, and which known one they could be. */
  catalog: Catalog | null
}) {
  const name = `ingredient-${row.key}`
  const label = m.recipe_edit_ingredient({ number })
  return (
    <li className="rounded-2xl border border-border-soft bg-card p-3">
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="sr-only">{label}</legend>
        <div className="flex items-end gap-1">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <FieldLabel
              htmlFor={fieldId(`${name}-name`)}
              className="text-xs text-muted-foreground"
            >
              {m.recipe_edit_ingredient_name_label()}
            </FieldLabel>
            <Input
              {...control(`${name}-name`, problems)}
              value={row.name}
              maxLength={limits.ingredientName}
              list={ingredientsId}
              autoComplete="off"
              enterKeyHint="next"
              onChange={(event) => change({ name: event.target.value })}
              onKeyDown={(event) => {
                // Enter moves on to the next ingredient instead of saving.
                if (event.key !== "Enter" || event.nativeEvent.isComposing) {
                  return
                }
                event.preventDefault()
                if (row.name.trim()) addNext()
              }}
            />
          </div>
          <RemoveButton label={label} remove={actions.remove} />
        </div>
        <ProblemText name={`${name}-name`} {...problems} />
        {catalog && (
          <NewIngredient
            name={row.name}
            catalog={catalog}
            choose={(known) => change({ name: known })}
          />
        )}
        <div className="flex items-end gap-1">
          <div className="flex w-20 shrink-0 flex-col gap-1">
            <FieldLabel
              htmlFor={fieldId(`${name}-quantity`)}
              className="text-xs text-muted-foreground"
            >
              {m.recipe_edit_quantity_label()}
            </FieldLabel>
            {/* Not a number field: "1/2" and "1,5" are fine here. */}
            <Input
              {...control(`${name}-quantity`, problems)}
              value={row.quantity}
              maxLength={20}
              autoComplete="off"
              onChange={(event) => change({ quantity: event.target.value })}
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <FieldLabel
              htmlFor={fieldId(`${name}-unit`)}
              className="text-xs text-muted-foreground"
            >
              {m.recipe_edit_unit_label()}
            </FieldLabel>
            <NativeSelect
              {...control(`${name}-unit`, problems)}
              className="w-full"
              value={row.unit}
              onChange={(event) =>
                change({
                  unit: units.find((unit) => unit === event.target.value) ?? "",
                })
              }
            >
              <NativeSelectOption value="">
                {m.recipe_edit_unit_none()}
              </NativeSelectOption>
              {units.map((unit) => (
                <NativeSelectOption key={unit} value={unit}>
                  {unitLabel(unit)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <MoveButtons name={name} label={label} {...actions} />
        </div>
        <ProblemText name={`${name}-quantity`} {...problems} />
        <ProblemText name={`${name}-unit`} {...problems} />
      </fieldset>
    </li>
  )
}

type Catalog = {
  items: { name: string; synonyms: string[] }[]
  known: Set<string>
}

/** Says that a name is not in the catalog yet, and what it could be. */
function NewIngredient({
  name,
  catalog,
  choose,
}: {
  name: string
  catalog: Catalog
  choose: (name: string) => void
}) {
  if (!name.trim() || catalog.known.has(ingredientKey(name))) return null
  const similar = similarIngredients(name, catalog.items)
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span>{m.review_new_ingredient()}</span>
      {similar.map((known) => (
        <Button
          key={known}
          type="button"
          variant="secondary"
          className="h-11 max-w-full bg-primary-soft px-3 text-primary"
          onClick={() => choose(known)}
        >
          <span className="truncate">
            {m.review_use_ingredient({ name: known })}
          </span>
        </Button>
      ))}
    </div>
  )
}

function StepRow({
  row,
  number,
  problems,
  change,
  appliancesId,
  ...actions
}: RowActions & {
  row: StepDraft
  number: number
  problems: Problems
  change: (changes: Partial<StepDraft>) => void
  appliancesId: string
}) {
  const name = `step-${row.key}`
  const label = m.recipe_edit_step({ number })
  const [opened, setOpen] = useState(() => hasSettings(row))
  // An error must never stay hidden.
  const open =
    opened ||
    `${name}-temperature` in problems.errors ||
    `${name}-duration` in problems.errors ||
    `${name}-temperature` in problems.suspicions
  const settingsId = fieldId(`${name}-settings`)

  const setting = (
    key: "temperature" | "speed" | "program" | "appliance",
    text: string,
    props: React.ComponentProps<typeof Input>
  ) => (
    <div className="flex min-w-0 flex-col gap-1">
      <FieldLabel
        htmlFor={fieldId(`${name}-${key}`)}
        className="text-xs text-muted-foreground"
      >
        {text}
      </FieldLabel>
      <Input
        {...control(`${name}-${key}`, problems)}
        value={row[key]}
        autoComplete="off"
        onChange={(event) => change({ [key]: event.target.value })}
        {...props}
      />
      <ProblemText name={`${name}-${key}`} {...problems} />
    </div>
  )

  const time = (key: "minutes" | "seconds", text: string) => (
    <div className="flex min-w-0 flex-col gap-1">
      <FieldLabel
        htmlFor={fieldId(`${name}-${key}`)}
        className="text-xs text-muted-foreground"
      >
        {text}
      </FieldLabel>
      <Input
        {...control(`${name}-duration`, problems)}
        id={fieldId(`${name}-${key}`)}
        value={row[key]}
        inputMode="numeric"
        maxLength={5}
        autoComplete="off"
        onChange={(event) => change({ [key]: event.target.value })}
      />
    </div>
  )

  return (
    <li className="rounded-2xl border border-border-soft bg-card p-3">
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="sr-only">{label}</legend>
        <div className="flex items-center">
          <span aria-hidden="true" className="mr-auto font-semibold">
            {label}
          </span>
          <MoveButtons name={name} label={label} {...actions} />
          <RemoveButton label={label} remove={actions.remove} />
        </div>
        <Textarea
          {...control(`${name}-text`, problems)}
          aria-label={m.recipe_edit_step_text_label()}
          placeholder={m.recipe_edit_step_text_label()}
          value={row.text}
          maxLength={limits.stepText}
          className="min-h-24 px-3"
          onChange={(event) => change({ text: event.target.value })}
        />
        <ProblemText name={`${name}-text`} {...problems} />
        <Button
          type="button"
          variant="ghost"
          className="h-11 justify-start self-start px-2 text-info-ink"
          aria-expanded={open}
          aria-controls={settingsId}
          onClick={() => setOpen(!open)}
        >
          <CaretDownIcon
            aria-hidden="true"
            className={open ? "rotate-180" : undefined}
          />
          {m.recipe_step_settings()}
        </Button>
        <div id={settingsId} hidden={!open}>
          <div className="grid grid-cols-2 gap-3 pb-1">
            {setting("temperature", m.recipe_edit_temperature_label(), {
              inputMode: "numeric",
              maxLength: 3,
            })}
            {setting("speed", m.recipe_edit_speed_label(), {
              maxLength: limits.speed,
            })}
            {time("minutes", m.recipe_edit_minutes_label())}
            {time("seconds", m.recipe_edit_seconds_label())}
            {`${name}-duration` in problems.errors && (
              <div className="col-span-2">
                <ProblemText name={`${name}-duration`} {...problems} />
              </div>
            )}
            {setting("program", m.recipe_edit_program_label(), {
              maxLength: limits.program,
            })}
            {setting("appliance", m.recipe_edit_step_appliance_label(), {
              maxLength: limits.appliance,
              list: appliancesId,
            })}
          </div>
        </div>
      </fieldset>
    </li>
  )
}

type Removed =
  | { list: "ingredients"; index: number; row: IngredientDraft }
  | { list: "steps"; index: number; row: StepDraft }

function UndoRemoval({ text, undo }: { text: string; undo: () => void }) {
  return (
    <div className="flex items-center justify-between rounded-2xl bg-secondary pl-4 text-sm">
      {text}
      <Button
        type="button"
        variant="ghost"
        className="h-11 px-4 font-semibold text-primary"
        onClick={undo}
      >
        {m.recipe_edit_undo()}
      </Button>
    </div>
  )
}

function moved<T>(rows: T[], index: number, offset: number): T[] {
  const next = [...rows]
  next.splice(index + offset, 0, ...next.splice(index, 1))
  return next
}

/** A second reading of the pages, to compare with the form. */
type Comparison = {
  reading: RecipeDraft
  model: string
  toCheck: string[]
  close: () => void
}

/** Types in or edits a recipe. Nothing typed is ever lost by a failed save. */
export function RecipeForm({
  initial,
  review = null,
  comparison = null,
  appliances,
  ingredients,
  save,
  onSaved,
}: {
  initial: RecipeDraft
  /**
   * To check a recipe read by an AI: approve it, or save it for later. With
   * what the AI was not sure of.
   */
  review?: { toCheck: string[] } | null
  comparison?: Comparison | null
  appliances: string[]
  /** Names already used, to suggest the same spelling. */
  ingredients: { name: string; synonyms: string[] }[]
  save: (recipe: RecipeInput, approve: boolean) => Promise<SaveRecipeResult>
  onSaved: (id: string, approve: boolean) => Promise<void>
}) {
  const appliancesId = useId()
  const ingredientsId = useId()
  const [saved] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [removed, setRemoved] = useState<Removed | null>(null)
  // Before something was taken from the second reading.
  const [beforeTaking, setBeforeTaking] = useState<RecipeDraft | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const [saving, setSaving] = useState<"approve" | "save" | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)

  // Once shown, errors go away as they are fixed.
  const parsed = showErrors ? parseDraft(draft) : null
  const problems: Problems = {
    errors: parsed && !parsed.ok ? parsed.errors : {},
    suspicions: review
      ? findSuspicious(draft, {
          draft: saved,
          toCheck: review.toCheck,
          untitled: m.review_untitled(),
        })
      : {},
  }
  // An error about the same field is shown instead.
  const suspicious = Object.keys(problems.suspicions).filter(
    (name) => !(name in problems.errors)
  ).length

  // One after the other: some are right, and stay.
  const lastShown = useRef<HTMLElement | null>(null)
  function showNextSuspicious() {
    const fields = [
      ...(form.current?.querySelectorAll<HTMLElement>("[data-suspicious]") ??
        []),
    ]
    const last = lastShown.current
    const next = fields[(last ? fields.indexOf(last) : -1) + 1] ?? fields[0]
    lastShown.current = next ?? null
    next?.focus()
  }

  const hasChanges = () => !sameContent(saved, draft)
  const isReview = review !== null
  const catalog = useMemo(
    () =>
      isReview ? { items: ingredients, known: knownKeys(ingredients) } : null,
    [isReview, ingredients]
  )
  useBlocker({
    shouldBlockFn: () => hasChanges() && !window.confirm(m.recipe_edit_leave()),
    enableBeforeUnload: hasChanges,
  })

  const focusNext = useRef<string | null>(null)
  useEffect(() => {
    if (!focusNext.current) return
    document.getElementById(fieldId(focusNext.current))?.focus()
    focusNext.current = null
  })

  function set(changes: Partial<RecipeDraft>) {
    // Undoing would also lose what was typed since.
    setBeforeTaking(null)
    setDraft((current) => ({ ...current, ...changes }))
  }

  function take(next: RecipeDraft) {
    // The place of a removed row could have moved.
    setRemoved(null)
    setBeforeTaking(draft)
    setDraft(next)
  }

  function changeIngredient(key: number, changes: Partial<IngredientDraft>) {
    set({
      ingredients: draft.ingredients.map((row) =>
        row.key === key ? { ...row, ...changes } : row
      ),
    })
  }

  function changeStep(key: number, changes: Partial<StepDraft>) {
    set({
      steps: draft.steps.map((row) =>
        row.key === key ? { ...row, ...changes } : row
      ),
    })
  }

  function addIngredient(index: number) {
    const key = nextKey(draft.ingredients)
    focusNext.current = `ingredient-${key}-name`
    set({
      ingredients: draft.ingredients.toSpliced(index, 0, emptyIngredient(key)),
    })
  }

  function addStep() {
    const key = nextKey(draft.steps)
    focusNext.current = `step-${key}-text`
    set({ steps: [...draft.steps, emptyStep(key)] })
  }

  function rowActions(
    list: "ingredients" | "steps",
    index: number
  ): RowActions {
    const rows = draft[list]
    const name = `${list === "steps" ? "step" : "ingredient"}-${rows[index]?.key}`
    return {
      isFirst: index === 0,
      isLast: index === rows.length - 1,
      move: (offset) => {
        // Keep the focus on the row, on a button that still works.
        const target = index + offset
        const atEdge = target === 0 || target === rows.length - 1
        const down = atEdge ? target === 0 : offset === 1
        focusNext.current = `${name}-${down ? "down" : "up"}`
        setRemoved(null)
        set(
          list === "steps"
            ? { steps: moved(draft.steps, index, offset) }
            : { ingredients: moved(draft.ingredients, index, offset) }
        )
      },
      remove: () => {
        focusNext.current = `add-${list}`
        if (list === "steps") {
          const row = draft.steps[index]
          if (!row) return
          setRemoved(isBlankStep(row) ? null : { list, index, row })
          set({ steps: draft.steps.toSpliced(index, 1) })
        } else {
          const row = draft.ingredients[index]
          if (!row) return
          setRemoved(isBlankIngredient(row) ? null : { list, index, row })
          set({ ingredients: draft.ingredients.toSpliced(index, 1) })
        }
      },
    }
  }

  function undoRemoval() {
    if (!removed) return
    // Another row may have taken its key since.
    if (removed.list === "steps") {
      const row = { ...removed.row, key: nextKey(draft.steps) }
      focusNext.current = `step-${row.key}-text`
      set({ steps: draft.steps.toSpliced(removed.index, 0, row) })
    } else {
      const row = { ...removed.row, key: nextKey(draft.ingredients) }
      focusNext.current = `ingredient-${row.key}-name`
      set({ ingredients: draft.ingredients.toSpliced(removed.index, 0, row) })
    }
    setRemoved(null)
  }

  async function submit(action: "approve" | "save") {
    if (saving) return
    const result = parseDraft(draft)
    if (!result.ok) {
      setShowErrors(true)
      setFailure(m.recipe_edit_error_fields())
      // Once the errors are on screen, go to the first one.
      requestAnimationFrame(() =>
        form.current
          ?.querySelector<HTMLElement>('[aria-invalid="true"]')
          ?.focus()
      )
      return
    }
    setFailure(null)
    setSaving(action)
    try {
      const approve = action === "approve"
      const answer = await save(result.recipe, approve)
      if (answer.ok) {
        await onSaved(answer.id, approve)
        return
      }
      setFailure(
        answer.error === "CHANGED"
          ? m.recipe_edit_error_changed()
          : m.recipe_edit_error_deleted()
      )
    } catch {
      setFailure(m.recipe_edit_error_failed())
    } finally {
      setSaving(null)
    }
  }

  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault()
        void submit(review ? "approve" : "save")
      }}
      noValidate
      // The bar at the bottom must not cover the field in focus.
      className="flex flex-1 flex-col gap-8 [&_:is(input,select,textarea,button)]:scroll-mb-40"
    >
      <datalist id={appliancesId}>
        {appliances.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <datalist id={ingredientsId}>
        {ingredients.map(({ name }) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {comparison && (
        <ReadingDifferences
          draft={draft}
          differences={compareDrafts(
            draft,
            comparison.reading,
            m.review_untitled()
          )}
          model={comparison.model}
          toCheck={comparison.toCheck}
          take={(difference) => take(applyDifference(draft, difference))}
          takeAll={() =>
            take(applyAll(draft, comparison.reading, m.review_untitled()))
          }
          undo={
            beforeTaking &&
            (() => {
              setDraft(beforeTaking)
              setBeforeTaking(null)
            })
          }
          close={comparison.close}
        />
      )}

      <div className="flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor={fieldId("title")}>
            {m.recipe_edit_name_label()}
          </FieldLabel>
          <Input
            {...control("title", problems)}
            value={draft.title}
            maxLength={limits.title}
            autoComplete="off"
            required
            onChange={(event) => set({ title: event.target.value })}
          />
          <ProblemText name="title" {...problems} />
        </Field>
        <div className="grid grid-cols-2 items-start gap-3">
          <Field>
            <FieldLabel htmlFor={fieldId("servings")}>
              {m.recipe_edit_servings_label()}
            </FieldLabel>
            <Input
              {...control("servings", problems)}
              value={draft.servings}
              inputMode="numeric"
              maxLength={3}
              autoComplete="off"
              required
              onChange={(event) => set({ servings: event.target.value })}
            />
            <ProblemText name="servings" {...problems} />
          </Field>
          <Field>
            <FieldLabel htmlFor={fieldId("duration")}>
              {m.recipe_edit_duration_label()}
            </FieldLabel>
            <Input
              {...control("duration", problems)}
              value={draft.duration}
              inputMode="numeric"
              maxLength={5}
              autoComplete="off"
              onChange={(event) => set({ duration: event.target.value })}
            />
            <ProblemText name="duration" {...problems} />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor={fieldId("appliance")}>
            {m.recipe_edit_appliance_label()}
          </FieldLabel>
          <Input
            id={fieldId("appliance")}
            aria-describedby={fieldId("appliance-hint")}
            value={draft.appliance}
            maxLength={limits.appliance}
            list={appliancesId}
            autoComplete="off"
            onChange={(event) => set({ appliance: event.target.value })}
          />
          <FieldDescription id={fieldId("appliance-hint")}>
            {m.recipe_edit_appliance_hint()}
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={fieldId("source")}>
            {m.recipe_edit_source_label()}
          </FieldLabel>
          <Input
            id={fieldId("source")}
            aria-describedby={fieldId("source-hint")}
            value={draft.source}
            maxLength={limits.source}
            autoComplete="off"
            onChange={(event) => set({ source: event.target.value })}
          />
          <FieldDescription id={fieldId("source-hint")}>
            {m.recipe_edit_source_hint()}
          </FieldDescription>
        </Field>
      </div>

      <section
        aria-labelledby={fieldId("ingredients-title")}
        className="flex flex-col gap-3"
      >
        <h2 id={fieldId("ingredients-title")} className="text-lg font-semibold">
          {m.recipe_ingredients_title()}
        </h2>
        <ul className="flex flex-col gap-2">
          {draft.ingredients.map((row, index) => (
            <IngredientRow
              key={row.key}
              row={row}
              number={index + 1}
              problems={problems}
              change={(changes) => changeIngredient(row.key, changes)}
              addNext={() => addIngredient(index + 1)}
              ingredientsId={ingredientsId}
              catalog={catalog}
              {...rowActions("ingredients", index)}
            />
          ))}
        </ul>
        <div aria-live="polite">
          {removed?.list === "ingredients" && (
            <UndoRemoval
              text={m.recipe_edit_ingredient_removed()}
              undo={undoRemoval}
            />
          )}
        </div>
        <Button
          type="button"
          id={fieldId("add-ingredients")}
          variant="secondary"
          className="h-11 bg-primary-soft text-primary"
          onClick={() => addIngredient(draft.ingredients.length)}
        >
          <PlusIcon aria-hidden="true" />
          {m.recipe_edit_add_ingredient()}
        </Button>
      </section>

      <section
        aria-labelledby={fieldId("steps-title")}
        className="flex flex-col gap-3"
      >
        <h2 id={fieldId("steps-title")} className="text-lg font-semibold">
          {m.recipe_steps_title()}
        </h2>
        <ol className="flex flex-col gap-2">
          {draft.steps.map((row, index) => (
            <StepRow
              key={row.key}
              row={row}
              number={index + 1}
              problems={problems}
              change={(changes) => changeStep(row.key, changes)}
              appliancesId={appliancesId}
              {...rowActions("steps", index)}
            />
          ))}
        </ol>
        <div aria-live="polite">
          {removed?.list === "steps" && (
            <UndoRemoval
              text={m.recipe_edit_step_removed()}
              undo={undoRemoval}
            />
          )}
        </div>
        <Button
          type="button"
          id={fieldId("add-steps")}
          variant="secondary"
          className="h-11 bg-primary-soft text-primary"
          onClick={addStep}
        >
          <PlusIcon aria-hidden="true" />
          {m.recipe_edit_add_step()}
        </Button>
      </section>

      <Field>
        <FieldLabel
          htmlFor={fieldId("notes")}
          className="text-lg font-semibold"
        >
          {m.recipe_notes_title()}
        </FieldLabel>
        <Textarea
          id={fieldId("notes")}
          aria-describedby={fieldId("notes-hint")}
          value={draft.notes}
          maxLength={limits.notes}
          className="min-h-24 px-3"
          onChange={(event) => set({ notes: event.target.value })}
        />
        <FieldDescription id={fieldId("notes-hint")}>
          {m.recipe_edit_notes_hint()}
        </FieldDescription>
      </Field>

      <div className="sticky bottom-0 -mx-5 mt-auto flex flex-col gap-2 border-t border-border bg-background px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div aria-live="assertive">
          {failure && <p className="text-sm text-destructive">{failure}</p>}
        </div>
        {suspicious > 0 && (
          <Button
            type="button"
            variant="ghost"
            className="-mt-1 -mb-1 h-11 self-start px-2 text-warning-ink"
            onClick={showNextSuspicious}
          >
            <WarningIcon aria-hidden="true" />
            {suspicious === 1
              ? m.review_suspicious_one()
              : m.review_suspicious_other({ count: suspicious })}
          </Button>
        )}
        <div className="flex gap-2">
          {review && (
            <Button
              type="button"
              variant="secondary"
              className="h-13 flex-1 text-base font-semibold"
              disabled={saving !== null}
              onClick={() => void submit("save")}
            >
              {saving === "save" ? m.recipe_edit_saving() : m.review_later()}
            </Button>
          )}
          <Button
            type="submit"
            className="h-13 flex-1 text-base font-semibold"
            disabled={saving !== null}
          >
            {review
              ? saving === "approve"
                ? m.recipe_edit_saving()
                : m.review_approve()
              : saving
                ? m.recipe_edit_saving()
                : m.recipe_edit_save()}
          </Button>
        </div>
      </div>
    </form>
  )
}
