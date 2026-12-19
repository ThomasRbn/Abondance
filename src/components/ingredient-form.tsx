import { XIcon } from "@phosphor-icons/react"
import { useBlocker } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { AisleOptions } from "@/components/aisle-options"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { aisles } from "@/ingredients/aisles"
import {
  addSynonym,
  type IngredientDraft,
  parseDraft,
  sameContent,
} from "@/ingredients/draft"
import {
  type IngredientInput,
  limits,
  type SaveIngredientResult,
} from "@/ingredients/ingredients.schema"
import { m } from "@/paraglide/messages"

function failureMessage(answer: SaveIngredientResult & { ok: false }): string {
  switch (answer.error) {
    case "CHANGED":
      return m.ingredient_error_changed()
    case "DELETED":
      return m.ingredient_error_deleted()
    case "NAME_TAKEN":
      return m.ingredient_error_taken({
        name: answer.name,
        owner: answer.owner,
      })
  }
}

/** Adds or edits an ingredient. Nothing typed is lost by a failed save. */
export function IngredientForm({
  initial,
  save,
  onSaved,
  onDirtyChange,
}: {
  initial: IngredientDraft
  save: (ingredient: IngredientInput) => Promise<SaveIngredientResult>
  onSaved: () => Promise<void>
  onDirtyChange?: (dirty: boolean) => void
}) {
  const [saved] = useState(initial)
  const [draft, setDraft] = useState(initial)
  const [showErrors, setShowErrors] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const synonymInput = useRef<HTMLInputElement>(null)

  // Once shown, errors go away as they are fixed.
  const parsed = showErrors ? parseDraft(draft) : null
  const errors = parsed && !parsed.ok ? parsed.errors : {}

  const dirty = !sameContent(saved, draft)
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange])
  useBlocker({
    shouldBlockFn: () => dirty && !window.confirm(m.recipe_edit_leave()),
    enableBeforeUnload: () => dirty,
  })

  const set = (changes: Partial<IngredientDraft>) =>
    setDraft((current) => ({ ...current, ...changes }))

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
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
    setSaving(true)
    try {
      const answer = await save(result.ingredient)
      if (answer.ok) await onSaved()
      else setFailure(failureMessage(answer))
    } catch {
      setFailure(m.recipe_edit_error_failed())
    } finally {
      setSaving(false)
    }
  }

  const grams = (field: "pieceGrams" | "gramsPer100Ml", label: string) => (
    <Field>
      <FieldLabel htmlFor={`ingredient-${field}`}>{label}</FieldLabel>
      <Input
        id={`ingredient-${field}`}
        aria-invalid={errors[field]}
        aria-describedby={
          errors[field] ? `ingredient-${field}-error` : undefined
        }
        value={draft[field]}
        inputMode="decimal"
        maxLength={20}
        autoComplete="off"
        onChange={(event) => set({ [field]: event.target.value })}
      />
      {errors[field] && (
        <p
          id={`ingredient-${field}-error`}
          className="text-sm text-destructive"
        >
          {m.ingredient_error_grams()}
        </p>
      )}
    </Field>
  )

  return (
    <form
      ref={form}
      onSubmit={handleSubmit}
      noValidate
      className="flex flex-col gap-8"
    >
      <div className="flex flex-col gap-4">
        <Field>
          <FieldLabel htmlFor="ingredient-name">
            {m.ingredient_name_label()}
          </FieldLabel>
          <Input
            id="ingredient-name"
            aria-invalid={errors.name}
            aria-describedby={errors.name ? "ingredient-name-error" : undefined}
            value={draft.name}
            maxLength={limits.name}
            autoComplete="off"
            required
            onChange={(event) => set({ name: event.target.value })}
          />
          {errors.name && (
            <p id="ingredient-name-error" className="text-sm text-destructive">
              {m.ingredient_error_name_missing()}
            </p>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="ingredient-aisle">
            {m.ingredient_aisle_label()}
          </FieldLabel>
          <NativeSelect
            id="ingredient-aisle"
            className="w-full"
            value={draft.aisle}
            onChange={(event) =>
              set({
                aisle:
                  aisles.find((aisle) => aisle === event.target.value) ?? "",
              })
            }
          >
            <NativeSelectOption value="">
              {m.ingredients_unfiled()}
            </NativeSelectOption>
            <AisleOptions />
          </NativeSelect>
        </Field>
        <div className="flex flex-col gap-1">
          <label className="flex min-h-11 w-fit items-center gap-3 text-[15px] font-medium">
            <input
              type="checkbox"
              className="size-5 accent-primary"
              checked={draft.staple}
              aria-describedby="ingredient-staple-hint"
              onChange={(event) => set({ staple: event.target.checked })}
            />
            {m.ingredient_staple_label()}
          </label>
          <FieldDescription id="ingredient-staple-hint">
            {m.ingredient_staple_hint()}
          </FieldDescription>
        </div>
      </div>

      <section
        aria-labelledby="ingredient-synonyms-title"
        className="flex flex-col gap-3"
      >
        <h2 id="ingredient-synonyms-title" className="text-lg font-semibold">
          {m.ingredient_synonyms_title()}
        </h2>
        <FieldDescription>
          {m.ingredient_synonyms_description()}
        </FieldDescription>
        {draft.synonyms.length > 0 && (
          <ul className="divide-y divide-border-soft rounded-2xl border border-border-soft bg-card pl-4">
            {draft.synonyms.map((synonym) => (
              <li key={synonym} className="flex items-center gap-2 text-[15px]">
                <span className="min-w-0 flex-1 wrap-anywhere">{synonym}</span>
                <Button
                  type="button"
                  variant="ghost"
                  className="size-11 text-muted-foreground [&_svg]:size-5"
                  aria-label={m.ingredient_synonym_remove({ name: synonym })}
                  onClick={() => {
                    set({
                      synonyms: draft.synonyms.filter(
                        (name) => name !== synonym
                      ),
                    })
                    synonymInput.current?.focus()
                  }}
                >
                  <XIcon aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <FieldLabel
              htmlFor="ingredient-synonym"
              className="text-xs text-muted-foreground"
            >
              {m.ingredient_synonym_label()}
            </FieldLabel>
            <Input
              ref={synonymInput}
              id="ingredient-synonym"
              value={draft.newSynonym}
              maxLength={limits.name}
              autoComplete="off"
              enterKeyHint="done"
              onChange={(event) => set({ newSynonym: event.target.value })}
              onKeyDown={(event) => {
                // Enter adds the name instead of saving.
                if (event.key !== "Enter" || event.nativeEvent.isComposing) {
                  return
                }
                event.preventDefault()
                setDraft(addSynonym)
              }}
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            className="h-11 bg-primary-soft px-4 text-primary"
            onClick={() => {
              setDraft(addSynonym)
              synonymInput.current?.focus()
            }}
          >
            {m.ingredient_synonym_add()}
          </Button>
        </div>
      </section>

      <section
        aria-labelledby="ingredient-weights-title"
        className="flex flex-col gap-3"
      >
        <h2 id="ingredient-weights-title" className="text-lg font-semibold">
          {m.ingredient_weights_title()}
        </h2>
        <FieldDescription>
          {m.ingredient_weights_description()}
        </FieldDescription>
        <div className="grid grid-cols-2 items-start gap-3">
          {grams("pieceGrams", m.ingredient_piece_label())}
          {grams("gramsPer100Ml", m.ingredient_volume_label())}
        </div>
      </section>

      <div className="flex flex-col gap-2">
        <div aria-live="assertive">
          {failure && (
            <p className="text-sm wrap-anywhere text-destructive">{failure}</p>
          )}
        </div>
        <Button
          type="submit"
          className="h-13 w-full text-base font-semibold"
          disabled={saving}
        >
          {saving ? m.recipe_edit_saving() : m.recipe_edit_save()}
        </Button>
      </div>
    </form>
  )
}
