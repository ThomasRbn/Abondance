import { existsSync } from "node:fs"
import { paraglideVitePlugin } from "@inlang/paraglide-js"
import tailwindcss from "@tailwindcss/vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import { defineConfig } from "vite"

if (existsSync(".env")) process.loadEnvFile()

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools(),
    paraglideVitePlugin({ project: "./project.inlang" }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})

export default config
