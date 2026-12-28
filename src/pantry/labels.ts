import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import { formatQuantity } from "@/recipes/format"
import type { Level, Location } from "./names"
import type { StockAmount } from "./pantry.schema"

export const locationLabels: Record<Location, () => string> = {
  cupboard: m.pantry_cupboard,
  fridge: m.pantry_fridge,
  freezer: m.pantry_freezer,
}

export const levelLabels: Record<Level, () => string> = {
  full: m.pantry_full,
  opened: m.pantry_opened,
  almost_empty: m.pantry_almost_empty,
}

export const amountLabel = (amount: StockAmount, format: Formatter) =>
  amount.tracking === "exact"
    ? formatQuantity(amount, format)
    : levelLabels[amount.level]()
