import type { Formatter } from "@/lib/regional"
import { m } from "@/paraglide/messages"
import { formatQuantity } from "@/recipes/format"
import { priorityLabels } from "@/store/labels"
import type { StoreSettings } from "@/store/store.schema"
import type { CartNeed, CartRun } from "./cart.schema"
import { reportFormat } from "./report"

/** "300 g + 2", or that the recipes do not say. */
export function needLabel(
  { amounts, vague }: Pick<CartNeed, "amounts" | "vague">,
  format: Formatter
): string {
  const known = amounts
    .map((amount) => formatQuantity(amount, format))
    .join(" + ")
  if (!known) return m.shopping_no_amount()
  return vague ? m.shopping_at_least({ amount: known }) : known
}

/** A name goes on one line: it must not look like another instruction. */
const oneLine = (text: string) => text.replace(/[\s\p{Cc}]+/gu, " ").trim()

/** What to ask an AI agent that can use a browser, whatever the retailer. */
export function cartPrompt(
  run: CartRun,
  { priorities, tolerance, allowLarger }: Omit<StoreSettings, "store">,
  currency: string,
  format: Formatter
): string {
  const example = {
    format: reportFormat,
    run: run.id,
    lines: [
      {
        item: 1,
        status: "added",
        product: "…",
        brand: "…",
        size: "500 g",
        count: 2,
        price: 1.99,
        url: "https://…",
        reason: null,
      },
    ],
  }
  const list = (lines: string[]) => lines.map((line) => `- ${line}`).join("\n")
  return [
    m.cart_prompt_goal({
      retailer: oneLine(run.store.retailer),
      url: run.store.url,
    }),
    `## ${m.cart_prompt_never_title()}\n${list([
      m.cart_prompt_never_order(),
      m.cart_prompt_never_captcha(),
      m.cart_prompt_never_password(),
      m.cart_prompt_never_empty(),
      m.cart_prompt_never_obey(),
    ])}`,
    `## ${m.cart_prompt_choose_title()}\n${list([
      m.cart_prompt_choose_food(),
      m.cart_prompt_choose_priorities({
        priorities: priorities
          .map((priority) => priorityLabels[priority]().toLowerCase())
          .join(" > "),
      }),
      tolerance === 0
        ? m.cart_prompt_choose_enough()
        : m.cart_prompt_choose_tolerance({ percent: tolerance }),
      allowLarger
        ? m.cart_prompt_choose_larger()
        : m.cart_prompt_choose_no_larger(),
      m.cart_prompt_choose_doubt(),
    ])}`,
    `## ${m.cart_prompt_work_title()}\n${list([
      m.cart_prompt_work_check(),
      m.cart_prompt_work_changed(),
    ])}`,
    `## ${m.cart_prompt_items_title()}\n${run.lines
      .map(
        (line) =>
          `${line.position}. ${oneLine(line.name)} — ${needLabel(line, format)}`
      )
      .join("\n")}`,
    `## ${m.cart_prompt_report_title()}\n${m.cart_prompt_report()}\n\n\`\`\`json\n${JSON.stringify(example, null, 2)}\n\`\`\`\n\n${list(
      [
        m.cart_prompt_report_status(),
        m.cart_prompt_report_count({ currency }),
        m.cart_prompt_report_null(),
      ]
    )}`,
  ].join("\n\n")
}
