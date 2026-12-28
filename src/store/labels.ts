import { m } from "@/paraglide/messages"
import type { Priority } from "./names"

export const priorityLabels: Record<Priority, () => string> = {
  price: m.store_priority_price,
  brand: m.store_priority_brand,
  organic: m.store_priority_organic,
}
