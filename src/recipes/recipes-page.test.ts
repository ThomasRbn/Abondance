import { beforeEach, expect, it, vi } from "vitest"
import { Route } from "@/routes/_authed/index"

const server = vi.hoisted(() => ({ imports: ["salad"], recipes: ["soup"] }))

/** The import of the salad ends while the first answer is on its way. */
function answer(list: string[]) {
  const seen = [...list]
  if (server.imports.length > 0) {
    server.imports = []
    server.recipes = ["soup", "salad"]
  }
  return Promise.resolve(seen)
}

vi.mock("@/recipes/imports.functions", () => ({
  getImports: () => answer(server.imports),
  deleteImportFn: vi.fn(),
  retryImportFn: vi.fn(),
}))
vi.mock("@/recipes/recipes.functions", () => ({
  getRecipes: () => answer(server.recipes),
}))

const load = Route.options.loader as unknown as () => Promise<{
  imports: string[]
  recipes: string[]
}>

beforeEach(() => {
  server.imports = ["salad"]
  server.recipes = ["soup"]
})

it("never misses a recipe whose import ends while the page loads", async () => {
  const { imports, recipes } = await load()
  expect([...imports, ...recipes]).toContain("salad")
})
