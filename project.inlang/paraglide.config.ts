import { defineConfig } from "@inlang/paraglide-js"

export default defineConfig({
  outdir: "./src/paraglide",
  emitTsDeclarations: true,
  // The chosen language is kept in a cookie, so the server renders the right
  // language on the first request. Without a choice, the browser's language
  // is used, then French.
  strategy: ["cookie", "preferredLanguage", "baseLocale"],
  cookieSameSite: "lax",
  cookieSecure: "auto",
})
