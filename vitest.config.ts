import { existsSync } from "node:fs"
import { defineConfig } from "vitest/config"

if (existsSync(".env")) process.loadEnvFile()

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
})
