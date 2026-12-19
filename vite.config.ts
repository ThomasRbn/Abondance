import { existsSync } from "node:fs"
import { paraglideVitePlugin } from "@inlang/paraglide-js"
import tailwindcss from "@tailwindcss/vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import { defineConfig } from "vite"

if (existsSync(".env")) process.loadEnvFile()

const config = defineConfig(({ command }) => ({
  resolve: { tsconfigPaths: true },
  // The production server is bundled with its dependencies, so the image only
  // needs the few packages in package.json dependencies: those scripts/ use,
  // and sharp, whose native code cannot be bundled.
  ssr:
    command === "build" ? { noExternal: true, external: ["sharp"] } : undefined,
  plugins: [
    devtools(),
    paraglideVitePlugin({ project: "./project.inlang" }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
}))

export default config
