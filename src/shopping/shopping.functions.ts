import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCurrentSession } from "@/auth/session.server"
import { getDb } from "@/db/index.server"
import { daySchema } from "@/meals/week"
import { getLocale } from "@/paraglide/runtime"
import { readShoppingList } from "./shopping.server"

export const getShoppingList = createServerFn({ method: "GET" })
  .validator(z.object({ day: daySchema }))
  .handler(async ({ data: { day } }) => {
    await requireCurrentSession()
    return { day, items: await readShoppingList(getDb(), day, getLocale()) }
  })
