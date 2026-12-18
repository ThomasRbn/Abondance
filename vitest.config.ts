import { existsSync } from "node:fs"
import { paraglideVitePlugin } from "@inlang/paraglide-js"
import { defineConfig } from "vitest/config"

if (existsSync(".env")) process.loadEnvFile()

export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [paraglideVitePlugin({ project: "./project.inlang" })],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: ["src/**/*.test.{ts,tsx}"],
        },
      },
      {
        // The built app, run as in production: `bun run test:server`.
        extends: true,
        test: {
          name: "server",
          environment: "node",
          include: ["tests/server/**/*.test.ts"],
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        // The images and the Compose file: `bun run test:docker`.
        extends: true,
        test: {
          name: "docker",
          environment: "node",
          include: ["tests/docker/**/*.test.ts"],
          testTimeout: 180_000,
          hookTimeout: 600_000,
          // One stack at a time: they share Docker.
          fileParallelism: false,
        },
      },
    ],
  },
})
