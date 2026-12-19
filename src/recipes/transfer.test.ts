import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import {
  type DuplicateChoice,
  type ExistingRecipe,
  type ExportedRecipe,
  findDuplicates,
  type ImportActions,
  importRecipes,
  readExport,
} from "./transfer"

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`

const recipe = (changes: Partial<ExportedRecipe> = {}): ExportedRecipe => ({
  id: null,
  title: "Flan",
  servings: 4,
  duration: null,
  appliance: null,
  source: null,
  notes: null,
  favorite: false,
  ingredients: [],
  steps: [],
  photo: null,
  ...changes,
})

const file = (recipes: unknown, changes: object = {}) =>
  JSON.stringify({
    format: "abondance-recipes",
    version: 1,
    recipes,
    ...changes,
  })

describe("readExport", () => {
  it("reads the example of the documentation", () => {
    const page = readFileSync("docs/recipe-format.md", "utf8")
    const example = /```json\n([\s\S]+?)```/.exec(page)?.[1] ?? ""
    const result = readExport(example)
    if (!result.ok) throw new Error(result.error)
    expect(result.unreadable).toEqual([])
    const { recipes } = JSON.parse(example)
    expect(result.recipes).toEqual(recipes)
  })

  it("fills in what is optional and ignores what is unknown", () => {
    const { id: _, favorite: __, photo: ___, ...rest } = recipe()
    expect(readExport(file([{ ...rest, rating: 5 }], { app: "x" }))).toEqual({
      ok: true,
      recipes: [recipe()],
      unreadable: [],
    })
  })

  it("leaves out a bad recipe, and names it", () => {
    const result = readExport(
      file([
        recipe(),
        { ...recipe({ title: "Sans fin" }), servings: 0 },
        { ...recipe(), title: " " },
        null,
        { ...recipe({ title: "Photo" }), photo: "data" },
        { ...recipe({ title: "Id" }), id: "../../etc" },
      ])
    )
    expect(result).toEqual({
      ok: true,
      recipes: [recipe()],
      unreadable: ["Sans fin", " ", "#4", "Photo", "Id"],
    })
  })

  it.each([
    "",
    "null",
    "[]",
    "<html>",
    file([recipe()]).slice(0, -5),
    file([], { format: "other" }),
    file([], { version: "1" }),
    file([], { version: 0 }),
    file({}),
    file(undefined),
  ])("refuses %j", (text) => {
    expect(readExport(text)).toEqual({ ok: false, error: "NOT_AN_EXPORT" })
  })

  it("refuses a newer version, whatever it contains", () => {
    expect(readExport(file({ a: 1 }, { version: 2 }))).toEqual({
      ok: false,
      error: "NEWER_VERSION",
    })
  })
})

describe("findDuplicates", () => {
  const existing = (n: number, title: string): ExistingRecipe => ({
    id: id(n),
    title,
    version: n,
  })
  const matches = (recipes: ExportedRecipe[], list: ExistingRecipe[]) =>
    findDuplicates(recipes, list).map((item) => item.existing?.id ?? null)

  it("recognizes the same recipe, even renamed, or the same title", () => {
    expect(
      matches(
        [
          recipe({ id: id(1), title: "Flan" }),
          recipe({ id: id(9), title: "CREPES" }),
          recipe({ title: "Dal" }),
        ],
        [existing(1, "Flan coco"), existing(2, "Crêpes")]
      )
    ).toEqual([id(1), id(2), null])
  })

  it("never matches two recipes of the file with the same one", () => {
    expect(
      matches(
        [recipe(), recipe(), recipe({ id: id(1), title: "Autre" })],
        [existing(1, "Flan"), existing(2, "flan")]
      )
    ).toEqual([id(2), null, id(1)])
  })
})

describe("importRecipes", () => {
  function setup() {
    return {
      save: vi.fn<ImportActions["save"]>(async (request) => ({
        ok: true,
        id: request.replace?.id ?? request.id ?? "new",
      })),
      sendPhoto: vi.fn<ImportActions["sendPhoto"]>(async () => 204),
      removePhoto: vi.fn<ImportActions["removePhoto"]>(async () => {}),
    }
  }
  const existing = { id: id(1), title: "Flan", version: 7 }
  const item = (
    changes: Partial<ExportedRecipe> = {},
    choice: DuplicateChoice | null = null
  ) => ({
    recipe: recipe(changes),
    existing: choice && existing,
    choice: choice ?? ("skip" as const),
  })
  const photo = { type: "image/webp", data: btoa("\u0000\u00ffphoto") }

  it("saves new recipes with their id, favorite and photo", async () => {
    const actions = setup()
    const progress = vi.fn()
    const report = await importRecipes(
      [item({ id: id(2), favorite: true, photo }), item({ title: "Dal" })],
      actions,
      progress
    )
    const { id: _, favorite: __, photo: ___, ...content } = recipe()
    expect(actions.save.mock.calls).toEqual([
      [{ id: id(2), favorite: true, recipe: content, replace: null }],
      [
        {
          id: null,
          favorite: false,
          recipe: { ...content, title: "Dal" },
          replace: null,
        },
      ],
    ])
    expect(actions.sendPhoto).toHaveBeenCalledOnce()
    const [sentTo, sent] = actions.sendPhoto.mock.calls[0] ?? []
    expect(sentTo).toBe(id(2))
    expect(Buffer.from((await sent?.arrayBuffer()) ?? [])).toEqual(
      Buffer.from("\u0000\u00ffphoto", "latin1")
    )
    expect(actions.removePhoto).not.toHaveBeenCalled()
    expect(progress.mock.calls).toEqual([[1], [2]])
    expect(report).toEqual({
      imported: 2,
      skipped: 0,
      failed: [],
      withoutPhoto: [],
    })
  })

  it("does as it is told with the recipes already there", async () => {
    const actions = setup()
    const report = await importRecipes(
      [
        item({ id: id(1) }, "skip"),
        item({ id: id(1) }, "copy"),
        item({ id: id(1) }, "replace"),
        item({ id: id(3), photo }, "replace"),
      ],
      actions,
      () => {}
    )
    expect(
      actions.save.mock.calls.map(([request]) => [request.id, request.replace])
    ).toEqual([
      [null, null],
      [null, { id: id(1), version: 7 }],
      [null, { id: id(1), version: 7 }],
    ])
    // Replaced by a recipe without a photo: the old one must not stay.
    expect(actions.removePhoto.mock.calls).toEqual([[id(1)]])
    expect(actions.sendPhoto).toHaveBeenCalledOnce()
    expect(report).toMatchObject({ imported: 3, skipped: 1 })
  })

  it("goes on after a failure, and reports it", async () => {
    const save = vi
      .fn<ImportActions["save"]>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ok: false, error: "CHANGED" })
      .mockResolvedValue({ ok: true, id: "new" })
    const sendPhoto = vi
      .fn<ImportActions["sendPhoto"]>()
      .mockResolvedValueOnce(422)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(204)
    const report = await importRecipes(
      [
        item({ title: "A", photo }),
        item({ title: "B" }, "replace"),
        item({ title: "C", photo }),
        item({ title: "D", photo }),
        item({ title: "E", photo: { type: "image/webp", data: "?" } }),
        item({ title: "F", photo }),
      ],
      { ...setup(), save, sendPhoto },
      () => {}
    )
    expect(report).toEqual({
      imported: 4,
      skipped: 0,
      failed: ["A", "B"],
      withoutPhoto: ["C", "D", "E"],
    })
  })
})
