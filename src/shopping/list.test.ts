import { describe, expect, it } from "vitest"
import {
  amountKey,
  byAisle,
  type Edit,
  type Extra,
  isCovered,
  leftovers,
  type Need,
  type Stock,
  shoppingList,
  toBuy,
} from "./list"

const meal = {
  mealId: "m1",
  recipeId: "r1",
  title: "Cake",
  recipeServings: 4,
  servings: 4,
  isShopped: false,
}
type Changes = Partial<Omit<Need, "from"> & typeof meal>
const need = ({
  mealId = meal.mealId,
  recipeId = meal.recipeId,
  title = meal.title,
  recipeServings = meal.recipeServings,
  servings = meal.servings,
  isShopped = meal.isShopped,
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
  from: { mealId, recipeId, title, recipeServings, servings, isShopped },
})
const byHand = (extra: Partial<Extra>, changes: Changes = {}): Need => {
  const from = {
    id: "e1",
    name: "flour",
    quantity: null,
    unit: null,
    isLeftover: false,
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
        calculated: null,
        isRemoved: false,
        isChecked: false,
        askedFor: "[[[3,null]],false]",
        answer: null,
        fromStock: [],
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
        calculated: null,
        isRemoved: false,
        isChecked: false,
        askedFor: '[[[1.2,"kg"]],false]',
        answer: null,
        fromStock: [],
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

describe("what is at home", () => {
  const home = (quantity: number, changes: Partial<Stock> = {}): Stock => ({
    key: "flour",
    quantity,
    unit: "g",
    ...changes,
  })
  const listWith = (stock: Stock[], ...needs: Need[]) =>
    shoppingList(needs, "en", [], stock)

  it("buys only what is missing, and says what is taken", () => {
    const [item] = listWith([home(300)], need({ quantity: 700 }))
    expect(item).toMatchObject({
      amounts: [{ quantity: 400, unit: "g" }],
      fromStock: [{ quantity: 300, unit: "g" }],
      uses: [{ quantity: 700 }],
    })
  })

  it("counts it once for all the meals", () => {
    const needs = [need({ quantity: 200 }), need({ quantity: 200 })]
    expect(listWith([home(300)], ...needs)).toMatchObject([
      { amounts: [{ quantity: 100, unit: "g" }] },
    ])
    // The other meal goes: what it needed is free again.
    const [alone] = listWith([home(300)], need({ quantity: 200 }))
    expect(alone && isCovered(alone)).toBe(true)
  })

  it("keeps the share of a meal already shopped for", () => {
    const shopped = need({ mealId: "m0", quantity: 700, isShopped: true })
    expect(listWith([home(300)], shopped)).toEqual([])
    expect(listWith([home(300)], shopped, need())).toMatchObject([
      {
        amounts: [{ quantity: 100, unit: "g" }],
        fromStock: [],
        uses: [{ mealId: "m1" }],
      },
    ])
    expect(listWith([home(760)], shopped, need())).toMatchObject([
      { amounts: [{ quantity: 40, unit: "g" }] },
    ])
  })

  it("rounds what is missing, not what is needed", () => {
    expect(
      listWith([home(100)], need({ quantity: 206 }), need({ quantity: 100 }))
    ).toMatchObject([{ amounts: [{ quantity: 210, unit: "g" }] }])
  })

  it("ignores another ingredient", () => {
    expect(listWith([home(300, { key: "egg" })], need())).toMatchObject([
      { amounts: [{ quantity: 100, unit: "g" }], fromStock: [] },
    ])
  })

  it("still buys what was added by hand", () => {
    expect(
      listWith([home(300)], need(), byHand({ quantity: 50, unit: "g" }))
    ).toMatchObject([{ amounts: [{ quantity: 50, unit: "g" }] }])
    expect(
      listWith([home(300)], byHand({ quantity: 50, unit: "g" }))
    ).toMatchObject([{ amounts: [{ quantity: 50, unit: "g" }], fromStock: [] }])
    const [vague] = listWith([home(300)], need(), byHand({}))
    expect(vague && isCovered(vague)).toBe(false)
  })

  it("neither buys, asks about nor leaves over what is covered", () => {
    const items = listWith([home(300)], need({ staple: true }))
    expect(items).toMatchObject([{ amounts: [], vague: false, toCheck: false }])
    expect(toBuy(items)).toEqual([])
    expect(leftovers(items)).toEqual([])
    // A staple with too little left is still asked about.
    expect(
      listWith([home(30)], need({ staple: true })).map((item) => item.toCheck)
    ).toEqual([true])
  })

  it("follows a correction all the same", () => {
    const edit = {
      key: "flour",
      isRemoved: false,
      quantity: 1,
      unit: "kg" as const,
      checkedFor: null,
      answer: null,
      answeredFor: null,
    }
    const items = shoppingList([need()], "en", [edit], [home(300)])
    expect(items).toMatchObject([
      {
        amounts: [{ quantity: 1, unit: "kg" }],
        calculated: { amounts: [], vague: false },
      },
    ])
    expect(toBuy(items)).toHaveLength(1)
  })
})

describe("what people change", () => {
  const edit = (changes: Partial<Edit> = {}): Edit => ({
    key: "flour",
    isRemoved: false,
    quantity: null,
    unit: null,
    checkedFor: null,
    answer: null,
    answeredFor: null,
    ...changes,
  })
  const listWith = (changes: Partial<Edit>, ...needs: Need[]) =>
    shoppingList(needs.length > 0 ? needs : [need()], "en", [edit(changes)])
  const hundred = { amounts: [{ quantity: 100, unit: "g" as const }] }

  it("buys the corrected amount, and still says what was calculated", () => {
    expect(listWith({ quantity: 1, unit: "kg" })).toMatchObject([
      {
        amounts: [{ quantity: 1, unit: "kg" }],
        vague: false,
        calculated: { ...hundred, vague: false },
      },
    ])
    // Also for what has no quantity.
    expect(
      listWith({ quantity: 2 }, need({ quantity: null, unit: null }))
    ).toMatchObject([{ amounts: [{ quantity: 2, unit: null }], vague: false }])
  })

  it("keeps a removed item aside, and leaves the others alone", () => {
    const egg = need({ key: "egg", ingredientId: "egg", name: "Egg" })
    expect(listWith({ isRemoved: true }, need(), egg)).toMatchObject([
      { key: "egg", isRemoved: false },
      { key: "flour", isRemoved: true, ...hundred },
    ])
  })

  it("unchecks an item when the amount to buy changes", () => {
    const checkedFor = amountKey({ ...hundred, vague: false })
    const isChecked = (...needs: Need[]) =>
      listWith({ checkedFor }, ...needs)[0]?.isChecked
    expect(isChecked()).toBe(true)
    expect(isChecked(need(), need({ mealId: "m2" }))).toBe(false)
    expect(isChecked(need(), need({ quantity: null, unit: null }))).toBe(false)
    expect(
      listWith({ checkedFor, quantity: 2, unit: "kg" })[0]?.isChecked
    ).toBe(false)
  })

  describe("asked what is at home", () => {
    const answeredFor = amountKey({ ...hundred, vague: false })
    const some: Stock = { key: "flour", quantity: null, unit: null }
    const grams = (quantity: number): Stock => ({
      ...some,
      quantity,
      unit: "g",
    })
    const ask = (stock: Stock[], changes: Partial<Edit>, ...needs: Need[]) =>
      shoppingList(
        needs.length > 0 ? needs : [need()],
        "en",
        [edit(changes)],
        stock
      )[0]

    it("asks when nothing says how much there is", () => {
      expect(ask([], {})?.askedFor).toBe(answeredFor)
      expect(ask([some], {})?.askedFor).toBe(answeredFor)
      // Pieces cannot be compared with grams.
      expect(ask([{ ...some, quantity: 3 }], {})?.askedFor).toBe(answeredFor)
      // Neither can "some".
      const vague = need({ quantity: null, unit: null })
      expect(ask([grams(300)], {}, vague)?.askedFor).toBe("[[],true]")
      // What is measured counts, and the rest is asked about.
      expect(ask([grams(40), some], {})?.askedFor).toBe('[[[60,"g"]],false]')
    })

    it("does not ask about what is known, chosen or not for a meal", () => {
      for (const item of [
        ask([grams(40)], {}),
        ask([grams(300)], {}),
        ask([], { isRemoved: true }),
        ask([], { quantity: 2, unit: "kg" }),
        ask([], {}, need({ staple: true, confirmed: true })),
        ask([], {}, byHand({ quantity: 1 })),
      ]) {
        expect(item?.askedFor, JSON.stringify(item)).toBeNull()
      }
    })

    it("buys nothing for the meals once it was found", () => {
      const have = { answer: "have", answeredFor } as const
      expect(ask([some], have)).toMatchObject({
        amounts: [],
        vague: false,
        askedFor: null,
        answer: "have",
      })
      expect(
        ask([some], have, need(), byHand({ quantity: 5, unit: "g" }))
      ).toMatchObject({ amounts: [{ quantity: 5, unit: "g" }], answer: "have" })
      // More is needed, or the pantry has none left: asked again.
      expect(ask([some], have, need(), need({ mealId: "m2" }))).toMatchObject({
        amounts: [{ quantity: 200, unit: "g" }],
        answer: null,
      })
      expect(ask([], have)).toMatchObject({ askedFor: answeredFor, ...hundred })
    })

    it("buys everything after the other answers", () => {
      for (const answer of ["not_enough", "none"] as const) {
        expect(ask([], { answer, answeredFor })).toMatchObject({
          ...hundred,
          askedFor: null,
          answer,
        })
      }
      // Some was put away since then.
      expect(ask([some], { answer: "none", answeredFor })?.askedFor).toBe(
        answeredFor
      )
    })
  })

  it("keeps what was not bought for the next time", () => {
    const named = (name: string, changes: Changes = {}) =>
      need({ key: name, ingredientId: name, name, ...changes })
    const items = shoppingList(
      [
        named("Bought"),
        named("Corrected"),
        named("Left"),
        named("Left", { quantity: 2, unit: null }),
        named("Left", { quantity: null, unit: null }),
        named("Removed"),
        named("Unanswered", { staple: true }),
      ],
      "en",
      [
        edit({
          key: "Bought",
          checkedFor: amountKey({ ...hundred, vague: false }),
        }),
        edit({ key: "Corrected", quantity: 3, unit: "kg" }),
        edit({ key: "Removed", isRemoved: true }),
      ]
    )
    expect(leftovers(items)).toEqual([
      { name: "Corrected", quantity: 3, unit: "kg" },
      { name: "Left", quantity: 100, unit: "g" },
      { name: "Left", quantity: 2, unit: null },
      { name: "Left", quantity: null, unit: null },
    ])
  })
})
