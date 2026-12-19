import { describe, expect, it } from "vitest"
import { linkIn } from "./link"
import { readLinkedRecipe } from "./linked-recipe"

const page = (data: unknown) =>
  `<html><script type="application/ld+json">${JSON.stringify(data)}</script></html>`
const recipe = (changes: object = {}) => ({
  "@context": "https://schema.org",
  "@type": "Recipe",
  name: "Gâteau test",
  ...changes,
})
const read = (changes: object) => readLinkedRecipe(page(recipe(changes)))

describe("readLinkedRecipe", () => {
  it("reads a whole recipe", () => {
    expect(
      read({
        recipeYield: "4 personnes",
        prepTime: "PT15M",
        cookTime: "PT1H",
        recipeIngredient: ["250 g de farine", "Sel"],
        recipeInstructions: [
          { "@type": "HowToStep", text: "1. Mélanger." },
          { "@type": "HowToStep", text: "2. Cuire." },
        ],
      })
    ).toEqual({
      title: "Gâteau test",
      servings: 4,
      duration: 75,
      appliance: null,
      ingredients: [
        { name: "farine", quantity: 250, unit: "g", otherUnit: null },
        { name: "Sel", quantity: null, unit: null, otherUnit: null },
      ],
      steps: ["Mélanger.", "Cuire."].map((text) => ({
        text,
        appliance: null,
        temperature: null,
        speed: null,
        duration: null,
        program: null,
      })),
      unreadable: [],
    })
  })

  it.each([
    ["400 g de champignons", "champignons", 400, "g", null],
    ["33cl de crème", "crème", 33, "cl", null],
    ["2 cuillères à soupe d'huile", "huile", 2, "tbsp", null],
    ["1 c. à café de cumin", "cumin", 1, "tsp", null],
    ["1/2 citron", "citron", 0.5, null, null],
    ["1 ½ tsp salt", "salt", 1.5, "tsp", null],
    ["3 Œuf(s)", "Œufs", 3, null, null],
    ["1 Œuf(s)", "Œuf", 1, null, null],
    ["1 pincée(s) Sel", "Sel", 1, "pinch", null],
    ["une pincée de sel", "sel", null, "pinch", null],
    ["1 sachet(s) Sucre vanillé", "Sucre vanillé", 1, null, "sachet"],
    ["2 cups flour", "flour", 2, null, "cups"],
    ["2 gousses d'ail", "gousses d'ail", 2, null, null],
    ["Poivre", "Poivre", null, null, null],
  ])("reads %j", (text, name, quantity, unit, otherUnit) => {
    const found = read({ recipeIngredient: [text] })
    expect(found?.ingredients).toEqual([{ name, quantity, unit, otherUnit }])
    expect(found?.unreadable).toEqual([])
  })

  it.each([
    ["2-3 carottes", "carottes (2-3)"],
    ["2 à 3 carottes", "carottes (2 à 3)"],
  ])("does not choose in %j", (text, unreadable) => {
    const found = read({ recipeIngredient: [text] })
    expect(found?.ingredients).toEqual([
      { name: "carottes", quantity: null, unit: null, otherUnit: null },
    ])
    expect(found?.unreadable).toEqual([unreadable])
  })

  it.each([
    [["6", "6 personnes"], 6, []],
    [4, 4, []],
    ["12 crêpes", null, ["12 crêpes"]],
    ["4-6 servings", null, ["4-6 servings"]],
    [undefined, null, []],
  ])("reads the servings in %j", (recipeYield, servings, unreadable) => {
    expect(read({ recipeYield })).toMatchObject({ servings, unreadable })
  })

  it("finds the recipe wherever it is", () => {
    const found = { title: "Gâteau test" }
    expect(
      readLinkedRecipe(page([{ "@type": "Person" }, recipe()]))
    ).toMatchObject(found)
    expect(readLinkedRecipe(page({ "@graph": [recipe()] }))).toMatchObject(
      found
    )
    expect(
      readLinkedRecipe(page({ "@type": "WebPage", mainEntity: recipe() }))
    ).toMatchObject(found)
    expect(
      readLinkedRecipe(
        page(recipe({ "@type": ["Thing", "http://schema.org/Recipe"] }))
      )
    ).toMatchObject(found)
    // After a block that is broken.
    expect(
      readLinkedRecipe(
        `<script type='application/ld+json'>{oops</script>${page(recipe())}`
      )
    ).toMatchObject(found)
  })

  it("keeps the steps of every script, but not the empty ones", () => {
    const steps = ["Нарежьте лук.", "Ψήστε το.", "切る", "اخلط", "Cuire."]
    expect(
      read({ recipeInstructions: [...steps, "—", " * "] })?.steps.map(
        ({ text }) => text
      )
    ).toEqual(steps)
  })

  it("reads steps in any form", () => {
    const texts = (recipeInstructions: unknown) =>
      read({ recipeInstructions })?.steps.map(({ text }) => text)
    expect(texts("Mélanger.\nCuire.")).toEqual(["Mélanger.", "Cuire."])
    expect(texts("<p>Mélanger.</p><p>Cuire.</p>")).toEqual([
      "Mélanger.",
      "Cuire.",
    ])
    expect(texts(["Mélanger.", "", "Cuire."])).toEqual(["Mélanger.", "Cuire."])
    expect(
      texts([
        {
          "@type": "HowToSection",
          name: "La pâte",
          itemListElement: [
            { "@type": "HowToStep", text: "Mélanger." },
            { "@type": "HowToStep", name: "Cuire." },
          ],
        },
      ])
    ).toEqual(["Mélanger.", "Cuire."])
  })

  it("leaves no tags or entities in the texts", () => {
    expect(
      read({
        name: "P&acirc;tes &amp;amp; <b>pesto</b>",
        recipeInstructions: [{ text: "Cuire &lt; 5 min.<i>x</i>" }],
      })
    ).toMatchObject({
      title: "Pâtes & pesto",
      steps: [{ text: "Cuire < 5 min.x" }],
    })
  })

  it("accepts line breaks inside a text", () => {
    expect(
      readLinkedRecipe(
        '<script type="application/ld+json">{"@type":"Recipe","name":"Gâteau\n test"}</script>'
      )
    ).toMatchObject({ title: "Gâteau test" })
  })

  it("finds nothing on other pages", () => {
    expect(readLinkedRecipe("<p>Bonjour</p>")).toBeNull()
    expect(readLinkedRecipe(page({ "@type": "Article" }))).toBeNull()
    expect(readLinkedRecipe(page(null))).toBeNull()
  })

  it("survives data of the wrong types", () => {
    expect(
      read({
        name: { a: 1 },
        recipeYield: {},
        totalTime: 12,
        recipeIngredient: [null, 3, {}],
        recipeInstructions: { text: ["x"] },
      })
    ).toMatchObject({ title: null, servings: null, duration: null, steps: [] })
  })

  it("is not slowed down by a hostile page", () => {
    const started = performance.now()
    const size = 4_000_000
    readLinkedRecipe("<script ".repeat(size / 8))
    readLinkedRecipe('<script type="application/ld+json">'.repeat(size / 35))
    read({
      name: "<a".repeat(size / 2),
      recipeYield: "1 ".repeat(size / 2),
      recipeIngredient: ["1 ".repeat(size / 2), "1,".repeat(size / 2)],
      recipeInstructions: "<br ".repeat(size / 4),
    })
    expect(performance.now() - started).toBeLessThan(5000)
  })
})

describe("linkIn", () => {
  it.each([
    ["https://site.test/a", "https://site.test/a"],
    [" site.test/a?b=1 ", "https://site.test/a?b=1"],
    ["Regarde : https://site.test/a super", "https://site.test/a"],
    ["gâteau au chocolat", null],
    ["chocolat", null],
    ["javascript:alert(1)", null],
    ["file:///etc/passwd", null],
    ["", null],
    [`https://site.test/${"a".repeat(1000)}`, null],
  ])("finds the link in %j", (pasted, link) => {
    expect(linkIn(pasted)).toBe(link)
  })
})
