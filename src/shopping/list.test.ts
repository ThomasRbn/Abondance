import { describe, expect, it } from "vitest"
import { byAisle, type Extra, type Need, shoppingList } from "./list"

const meal = {
  mealId: "m1",
  recipeId: "r1",
  title: "Cake",
  recipeServings: 4,
  servings: 4,
}
type Changes = Partial<Omit<Need, "from"> & typeof meal>
const need = ({
  mealId = meal.mealId,
  recipeId = meal.recipeId,
  title = meal.title,
  recipeServings = meal.recipeServings,
  servings = meal.servings,
  ...changes
}: Changes = {}): Need => ({
  key: "flour",
  ingredientId: "flour",
  name: "Flour",
  aisle: null,
  staple: false,
  confirmed: false,
  quantity: 100,
  unit: "g",
  pieceGrams: null,
  gramsPer100Ml: null,
  ...changes,
  from: { mealId, recipeId, title, recipeServings, servings },
})
const byHand = (extra: Partial<Extra>, changes: Changes = {}): Need => {
  const from = {
    id: "e1",
    name: "flour",
    quantity: null,
    unit: null,
    ...extra,
  }
  const { quantity, unit } = from
  return { ...need({ ...changes, quantity, unit }), confirmed: true, from }
}
const amounts = (...needs: Changes[]) =>
  shoppingList(needs.map(need), "en")[0]?.amounts

describe("shoppingList", () => {
  it("adds what was added by hand, and keeps where it comes from", () => {
    const [item, ...others] = shoppingList(
      [need(), byHand({ quantity: 1, unit: "kg" })],
      "en"
    )
    expect(others).toEqual([])
    expect(item).toMatchObject({
      amounts: [{ quantity: 1.1, unit: "kg" }],
      vague: false,
      uses: [{ mealId: "m1", quantity: 100 }],
      extras: [{ id: "e1", name: "flour", quantity: 1, unit: "kg" }],
    })
  })

  it("says that more is needed when an addition has no quantity", () => {
    expect(shoppingList([need(), byHand({})], "en")).toMatchObject([
      { amounts: [{ quantity: 100, unit: "g" }], vague: true },
    ])
  })

  it("buys a staple added by hand, without asking", () => {
    const staple = { staple: true }
    expect(
      shoppingList([need(staple), byHand({}, staple)], "en")
    ).toMatchObject([{ toCheck: false }])
    expect(shoppingList([need(staple)], "en")).toMatchObject([
      { toCheck: true },
    ])
  })

  it("adds up what the meals share, and says what it is for", () => {
    expect(
      shoppingList(
        [
          need({ servings: 8 }),
          need({
            mealId: "m2",
            recipeId: "r2",
            title: "Pie",
            unit: "kg",
            quantity: 1,
          }),
          need({
            key: "egg",
            ingredientId: "egg",
            name: "Egg",
            quantity: 3,
            unit: null,
          }),
        ],
        "en"
      )
    ).toEqual([
      {
        key: "egg",
        ingredientId: "egg",
        name: "Egg",
        aisle: null,
        staple: false,
        toCheck: false,
        amounts: [{ quantity: 3, unit: null }],
        vague: false,
        uses: [
          {
            mealId: "m1",
            recipeId: "r1",
            title: "Cake",
            quantity: 3,
            unit: null,
          },
        ],
        extras: [],
      },
      {
        key: "flour",
        ingredientId: "flour",
        name: "Flour",
        aisle: null,
        staple: false,
        toCheck: false,
        amounts: [{ quantity: 1.2, unit: "kg" }],
        vague: false,
        uses: [
          {
            mealId: "m1",
            recipeId: "r1",
            title: "Cake",
            quantity: 200,
            unit: "g",
          },
          {
            mealId: "m2",
            recipeId: "r2",
            title: "Pie",
            quantity: 1,
            unit: "kg",
          },
        ],
        extras: [],
      },
    ])
  })

  it("rounds once, after adding up", () => {
    // Three times a third of an egg is one egg, not three halves.
    const third = { quantity: 1, unit: null, recipeServings: 3, servings: 1 }
    expect(amounts(third, third, third)).toEqual([{ quantity: 1, unit: null }])
    expect(
      amounts(
        ...Array(3).fill({ quantity: 100, recipeServings: 3, servings: 1 })
      )
    ).toEqual([{ quantity: 100, unit: "g" }])
  })

  it("never buys less than needed", () => {
    expect(amounts({ quantity: 1, unit: null, servings: 5 })).toEqual([
      { quantity: 2, unit: null },
    ])
    expect(amounts({ quantity: 101 })).toEqual([{ quantity: 105, unit: "g" }])
    expect(amounts({ quantity: 1001 })).toEqual([
      { quantity: 1.01, unit: "kg" },
    ])
    expect(amounts({ quantity: 0.001, servings: 1 })).toEqual([
      { quantity: 1, unit: "g" },
    ])
    expect(amounts({ quantity: 25, unit: "cl" })).toEqual([
      { quantity: 250, unit: "ml" },
    ])
    expect(amounts({ quantity: 2, unit: "l" })).toEqual([
      { quantity: 2, unit: "l" },
    ])
  })

  it("brings families together only when the ingredient says how", () => {
    const grams = { quantity: 200 }
    const pieces = { quantity: 2, unit: null }
    expect(amounts(grams, pieces)).toEqual([
      { quantity: 200, unit: "g" },
      { quantity: 2, unit: null },
    ])
    expect(
      amounts({ ...grams, pieceGrams: 100 }, { ...pieces, pieceGrams: 100 })
    ).toEqual([{ quantity: 400, unit: "g" }])
  })

  it("keeps what has no quantity", () => {
    const [salt] = shoppingList(
      [
        need({ quantity: null, unit: null }),
        need({ quantity: 2, unit: "pinch" }),
      ],
      "en"
    )
    expect(salt).toMatchObject({ amounts: [], vague: true })
    const [both] = shoppingList(
      [need({ quantity: null, unit: null }), need()],
      "en"
    )
    expect(both).toMatchObject({
      amounts: [{ quantity: 100, unit: "g" }],
      vague: true,
    })
  })

  it("holds back a staple until it is confirmed for one of its meals", () => {
    const toCheck = (...needs: Changes[]) =>
      shoppingList(needs.map(need), "en")[0]?.toCheck
    expect(toCheck({ staple: true }, { staple: true })).toBe(true)
    expect(toCheck({ staple: true, confirmed: true }, { staple: true })).toBe(
      false
    )
    expect(toCheck({})).toBe(false)
  })

  it("groups by aisle, in the order of a store", () => {
    const items = shoppingList(
      [
        need({ key: "a", name: "A" }),
        need({ key: "b", name: "B", aisle: "frozen" }),
        need({ key: "d", name: "D", aisle: "produce" }),
        need({ key: "c", name: "C", aisle: "produce" }),
      ],
      "en"
    )
    expect(
      byAisle(items).map(({ aisle, items }) => [
        aisle,
        items.map(({ name }) => name).join(),
      ])
    ).toEqual([
      ["produce", "C,D"],
      ["frozen", "B"],
      [null, "A"],
    ])
  })

  it("is empty without meals", () => {
    expect(shoppingList([], "en")).toEqual([])
  })
})
