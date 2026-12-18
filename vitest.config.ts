import { existsSync } from "node:fs"
import { paraglideVitePlugin } from "@inlang/paraglide-js"
import { defineConfig } from "vitest/config"

if (existsSync(".env")) process.loadEnvFile()

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [paraglideVitePlugin({ project: "./project.inlang" })],
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
})
