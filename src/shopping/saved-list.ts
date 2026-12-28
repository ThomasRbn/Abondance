import { useSyncExternalStore } from "react"
import { z } from "zod"
import { aisles } from "@/ingredients/aisles"
import { today } from "@/meals/week"
import { stockAnswers } from "@/pantry/names"
import { units } from "@/recipes/units"
import { amountKey, type ShoppingItem } from "./list"
import { type ShoppingData, syncShoppingFn } from "./shopping.functions"
import type { CheckInput } from "./shopping.schema"

// The list as this device knows it: the last one it read, and what was checked
// off that the server does not know yet. Both stay on the device, so that
// nothing is lost without a network, or when the phone closes the app.

const amount = z.object({
  quantity: z.number().nullable(),
  unit: z.enum(units).nullable(),
})
const needed = z.object({ amounts: z.array(amount), vague: z.boolean() })

/** An older version of the app may have saved something else. */
const listSchema = z.object({
  day: z.string(),
  readAt: z.number(),
  suggestions: z.array(z.string()),
  // Absent from what an older version saved.
  restock: z.array(z.string()).default([]),
  items: z.array(
    needed.extend({
      key: z.string(),
      ingredientId: z.string().nullable(),
      name: z.string(),
      aisle: z.enum(aisles).nullable(),
      staple: z.boolean(),
      toCheck: z.boolean(),
      calculated: needed.nullable(),
      isRemoved: z.boolean(),
      isChecked: z.boolean(),
      // Absent from what an older version saved.
      fromStock: z.array(amount).default([]),
      askedFor: z.string().nullable().default(null),
      answer: z.enum(stockAnswers).nullable().default(null),
      uses: z.array(
        amount.extend({
          mealId: z.string(),
          recipeId: z.string(),
          title: z.string(),
        })
      ),
      extras: z.array(
        amount.extend({
          id: z.string(),
          name: z.string(),
          isLeftover: z.boolean(),
        })
      ),
    })
  ),
}) satisfies z.ZodType<ShoppingData>

/** By item. The id tells two taps on the same item apart. */
const checksSchema = z.record(
  z.string(),
  z.object({
    id: z.string(),
    name: z.string(),
    checkedFor: z.string().nullable(),
  })
)

type Checks = z.infer<typeof checksSchema>

type Saved = {
  list: ShoppingData | null
  checks: Checks
  /** Whether the server did not answer the last time. */
  isOffline: boolean
}

const listKey = "abondance.shopping.list"
const checksKey = "abondance.shopping.checks"
const nothing: Saved = { list: null, checks: {}, isOffline: false }
let saved: Saved | null = null
const listeners = new Set<() => void>()

function read<T>(key: string, schema: z.ZodType<T>): T | null {
  try {
    const result = schema.safeParse(
      JSON.parse(localStorage.getItem(key) ?? "null")
    )
    return result.success ? result.data : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage is full or forbidden: the page still remembers.
  }
}

function current(): Saved {
  saved ??= {
    list: read(listKey, listSchema),
    checks: read(checksKey, checksSchema) ?? {},
    isOffline: false,
  }
  return saved
}

function update(changes: Partial<Saved>) {
  saved = { ...current(), ...changes }
  if ("list" in changes) write(listKey, saved.list)
  if ("checks" in changes) write(checksKey, saved.checks)
  for (const listener of listeners) listener()
}

/** Another tab has changed what is saved. */
function follow({ key }: StorageEvent) {
  if (key !== null && key !== listKey && key !== checksKey) return
  const { isOffline } = current()
  saved = null
  saved = { ...current(), isOffline }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", follow)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener("storage", follow)
  }
}

export const useSavedList = () =>
  useSyncExternalStore(subscribe, current, () => nothing)

/** Keeps the later of two lists: they may arrive in any order. */
export function saveList(list: ShoppingData) {
  const { list: known } = current()
  if (!known || list.readAt > known.readAt) update({ list })
}

/** Checks an item off, or not. It is sent with the next sync. */
export function saveCheck(item: ShoppingItem, isChecked: boolean) {
  const check = {
    // Not randomUUID: browsers only have it over HTTPS.
    id: `${Date.now()}-${Math.random()}`,
    name: item.name,
    checkedFor: isChecked ? amountKey(item) : null,
  }
  update({ checks: { ...current().checks, [item.key]: check } })
}

/** The items, with what the server does not know yet. */
export const withChecks = (items: ShoppingItem[], checks: Checks) =>
  items.map((item) => {
    const check = checks[item.key]
    return check
      ? { ...item, isChecked: check.checkedFor === amountKey(item) }
      : item
  })

export const hasChecks = () => Object.keys(current().checks).length > 0

export const setOffline = () => update({ isOffline: true })

/** Out of reception, a request can hang for minutes. */
const timeout = 15_000

export type SyncResult = "done" | "offline" | "signed-out"

async function attempt(): Promise<SyncResult> {
  const { checks } = current()
  try {
    const list = await syncShoppingFn({
      data: {
        day: today(),
        checks: Object.values(checks).map(
          ({ name, checkedFor }): CheckInput => ({ name, checkedFor })
        ),
      },
      signal: AbortSignal.timeout(timeout),
    })
    if (!list) return "signed-out"
    saveList(list)
    // What was tapped in the meantime still has to be sent.
    const left = Object.entries(current().checks).filter(
      ([key, { id }]) => checks[key]?.id !== id
    )
    update({ checks: Object.fromEntries(left), isOffline: false })
    return "done"
  } catch {
    setOffline()
    return "offline"
  }
}

let last: Promise<unknown> = Promise.resolve()
let waiting: Promise<SyncResult> | null = null

/**
 * Sends what was checked off, and reads the list again. One at a time: taps
 * made while a request is on its way all go with the next one.
 */
export function syncList(): Promise<SyncResult> {
  waiting ??= last.then(() => {
    waiting = null
    const result = attempt()
    last = result
    return result
  })
  return waiting
}

/** Leaves nothing on the device once someone signs out. */
export async function forgetList() {
  update(nothing)
  write(checksKey, null)
  await tellWorker("forget")
}

/** Keeps the page itself on the device. See public/sw.js. */
export async function savePage() {
  // It needs HTTPS, and would get in the way of development.
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return
  try {
    await navigator.serviceWorker.register("/sw.js")
    await navigator.serviceWorker.ready
    await tellWorker("save")
  } catch (error) {
    console.warn("The list will not open offline", error)
  }
}

async function tellWorker(message: "save" | "forget") {
  if (!("serviceWorker" in navigator)) return
  const registration = await navigator.serviceWorker.getRegistration()
  registration?.active?.postMessage(message)
}
