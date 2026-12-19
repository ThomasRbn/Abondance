import { describe, expect, it } from "vitest"
import { sampleRecipe } from "@/test/ai"
import { convertRecipe } from "./convert"

function convert(
  quantity: string | null,
  unit: string | null,
  handwritten: string | null = null
) {
  const { ingredients, unreadable } = convertRecipe({
    ...sampleRecipe,
    ingredients: [{ name: "Curry", quantity, unit, handwritten }],
    unreadable: ["Step 2"],
  })
  expect(unreadable[0]).toBe("Step 2")
  const { name, ...amount } = ingredients[0] ?? {}
  expect(name).toBe("Curry")
  return { ...amount, toCheck: unreadable.slice(1) }
}
const amount = (
  quantity: number | null,
  unit: string | null,
  otherUnit: string | null = null,
  toCheck: string[] = []
) => ({ quantity, unit, otherUnit, toCheck })

describe("convertRecipe", () => {
  it.each([
    ["500", "g", 500, "g"],
    ["1,5", "kg", 1.5, "kg"],
    ["1 500", "gr.", 1500, "g"],
    ["2½", "cs", 2.5, "tbsp"],
    ["1/2", "cc", 0.5, "tsp"],
    ["2", "c. à s.", 2, "tbsp"],
    ["2", "càs", 2, "tbsp"],
    ["1", "càc", 1, "tsp"],
    ["3", "cuillères à soupe", 3, "tbsp"],
    ["1", "Cuillère à café", 1, "tsp"],
    ["2", "tablespoons", 2, "tbsp"],
    ["1", "pièce(s)", 1, "piece"],
    ["2", "pincées", 2, "pinch"],
    ["2", "dl", 20, "cl"],
    ["1,005", "dl", 10.05, "cl"],
    ["1", "L", 1, "l"],
    ["3", null, 3, null],
    // Both in the same field.
    ["250 ml", null, 250, "ml"],
  ])("reads %j %j", (quantity, unit, number, converted) => {
    expect(convert(quantity, unit)).toEqual(amount(number, converted))
  })

  it.each([
    ["⅔", "sachet(s)", 0.667, "sachet"],
    ["1", "pot", 1, "pot"],
    ["2", "gousses", 2, "gousses"],
    ["1", "constructor", 1, "constructor"],
  ])(
    "keeps the measure it has no unit for: %j %j",
    (quantity, unit, number, other) => {
      expect(convert(quantity, unit)).toEqual(amount(number, null, other))
    }
  )

  it("accepts what has no number", () => {
    expect(convert(null, null)).toEqual(amount(null, null))
    expect(convert(null, "selon votre goût")).toEqual(amount(null, null))
    expect(convert(null, "pincée")).toEqual(amount(null, "pinch"))
  })

  it.each([
    ["2-3", "cs", "Curry (2-3 cs)"],
    ["2 à 3", null, "Curry (2 à 3)"],
    ["0", "g", "Curry (0 g)"],
    ["1/0", "g", "Curry (1/0 g)"],
  ])("guesses nothing from %j %j", (quantity, unit, toCheck) => {
    expect(convert(quantity, unit)).toEqual(amount(null, null, null, [toCheck]))
  })

  it("prefers what the cook wrote by hand", () => {
    expect(convert("1", "sachet(s)", "300g")).toEqual(amount(300, "g"))
    expect(convert("200", "g", "150")).toEqual(amount(150, "g"))
    expect(convert("2", "pièce(s)", "2 pots")).toEqual(amount(2, null, "pots"))
    expect(convert(null, null, "120 mL")).toEqual(amount(120, "ml"))
    expect(convert("5", "g", "curry 60 g")).toEqual(amount(60, "g"))
    expect(convert("5", "g", " ")).toEqual(amount(5, "g"))
  })

  it("leaves out linking words and step numbers", () => {
    const [ingredient] = sampleRecipe.ingredients
    const [task] = sampleRecipe.steps[0]?.tasks ?? []
    if (!ingredient || !task) throw new Error("empty sample")
    const { ingredients, steps } = convertRecipe({
      ...sampleRecipe,
      ingredients: [
        "de farine",
        "d’huile",
        "dés de jambon",
        "Demi-sel",
        "Sachet de levure",
        "sachet cuisson",
      ].map((name) => ({ ...ingredient, unit: "sachet(s)", name })),
      steps: ["1. Cuire.", "3 œufs à battre.", "2. Servir."].map((text) => ({
        text,
        tasks: [{ ...task, about: null, text }],
      })),
    })
    expect(ingredients.map(({ name }) => name)).toEqual([
      "farine",
      "huile",
      "dés de jambon",
      "Demi-sel",
      "levure",
      "sachet cuisson",
    ])
    expect(steps.map(({ text }) => text)).toEqual([
      "Cuire.",
      "3 œufs à battre.",
      "2. Servir.",
    ])
  })

  it("converts the minutes of the steps to seconds", () => {
    const [task] = sampleRecipe.steps[0]?.tasks ?? []
    if (!task) throw new Error("empty sample")
    const { steps } = convertRecipe({
      ...sampleRecipe,
      steps: [25, 0.5, 0, null].map((duration) => ({
        text: task.text,
        tasks: [{ ...task, about: null, duration }],
      })),
    })
    expect(steps.map(({ duration }) => duration)).toEqual([
      1500,
      30,
      null,
      null,
    ])
  })

  type Settings = Omit<
    (typeof sampleRecipe)["steps"][number]["tasks"][number],
    "text" | "about"
  >
  const none: Settings = {
    appliance: null,
    temperature: null,
    speed: null,
    duration: null,
    program: null,
  }
  const oven: Settings = { ...none, appliance: "four", temperature: 200 }
  const divide = (text: string, ...tasks: [string, Settings][]) =>
    convertRecipe({
      ...sampleRecipe,
      steps: [
        {
          text,
          tasks: tasks.map(([text, settings]) => ({
            ...settings,
            about: null,
            text,
          })),
        },
      ],
    }).steps

  it("takes the word null for no setting", () => {
    const settings = { ...none, appliance: "null", speed: "Null", program: "" }
    expect(divide("Cuire.", ["Cuire.", settings])).toEqual([
      { ...none, text: "Cuire." },
    ])
  })

  it("makes a step of each separate task, in the words of the page", () => {
    expect(
      divide(
        "1. Préchauffez le four. Pelez ½ courge,\npuis coupez-la (5-6 min). Salez.",
        ["1. Préchauffez le four.", oven],
        // Changed and shortened by the model.
        ["Pelez 1/2 courge, puis coupez-la (6 min).", none]
      )
    ).toEqual([
      { ...oven, text: "Préchauffez le four." },
      {
        ...none,
        text: "Pelez ½ courge,\npuis coupez-la (5-6 min). Salez.",
      },
    ])
  })

  it.each([
    ["changes the order", ["Saler.", "Cuire 5-6 min."]],
    ["cuts a sentence", ["Cuire 5-6 min.", "bien remuer."]],
    ["gives an empty task", ["Cuire 5-6 min.", " "]],
    ["gives no task", []],
  ])("keeps the step whole when the model %s", (_, texts) => {
    const text = "Cuire 5-6 min, bien remuer. Saler."
    const tasks = texts.map((text): [string, Settings] => [text, oven])
    // Which settings are those of the whole step is unknown.
    expect(divide(text, ...tasks)).toEqual([{ ...none, text }])
  })

  it("still divides a step when one of its tasks is not in it", () => {
    const steps = divide(
      "Lire. Cuire. Remuer. Saler. Servir.",
      ["Cuire.", oven],
      ["Lire.", none],
      ["Poivrer.", none],
      ["Saler.", none],
      ["Saler.", none]
    )
    expect(steps).toEqual([
      { ...oven, text: "Lire. Cuire. Remuer." },
      { ...none, text: "Saler. Servir." },
    ])
  })

  it.each([{ speed: "2" }, { program: "Vapeur" }])(
    "keeps %j when the next task about the same food has no settings",
    (setting) => {
      const { steps } = convertRecipe({
        ...sampleRecipe,
        steps: [
          {
            text: "Mixer. Réserver.",
            tasks: [
              { ...none, ...setting, about: "soupe", text: "Mixer." },
              { ...none, about: "soupe", text: "Réserver." },
            ],
          },
        ],
      })
      expect(steps).toEqual([{ ...none, ...setting, text: "Mixer. Réserver." }])
    }
  )

  it("puts together neighbors about the same food, across steps", () => {
    const task = (about: string | null, text: string, settings = none) => ({
      ...settings,
      about,
      text,
    })
    const bake = { ...oven, duration: 30 }
    const fry = { ...none, appliance: "poêle", duration: 5 }
    const { steps } = convertRecipe({
      ...sampleRecipe,
      steps: [
        [task("four", "Préchauffer.", oven), task("Pommes", "Couper.")],
        [task("pommes", "Huiler."), task("pommes", "Enfourner.", bake)],
        [task("ail et champignons", "Dorer.", fry)],
        [task("champignons", "Réserver."), task("sauce", "Mélanger.")],
        // Not next to the others: the order of the recipe stays.
        [task("sauce yaourt", "Fouetter."), task("pommes", "Servir.")],
        [task(null, "Saler."), task(null, "Poivrer.")],
      ].map((tasks) => ({
        text: tasks.map(({ text }) => text).join(" "),
        tasks,
      })),
    })
    expect(steps).toEqual([
      { ...oven, text: "Préchauffer." },
      { ...bake, duration: 1800, text: "Couper. Huiler. Enfourner." },
      { ...fry, duration: 300, text: "Dorer. Réserver." },
      { ...none, text: "Mélanger." },
      { ...none, text: "Fouetter." },
      { ...none, text: "Servir." },
      { ...none, text: "Saler." },
      { ...none, text: "Poivrer." },
    ])
  })

  it("keeps the printed quantity when the note is not one, and says so", () => {
    expect(convert("5", "g", "un peu plus")).toEqual(
      amount(5, "g", null, ["Curry (un peu plus)"])
    )
  })
})
