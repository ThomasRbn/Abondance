# Design guide

The mockups for phone, tablet and desktop were approved on 2026-12-17 (#3). This guide records their look so the app matches it.

## Principles

- Phone first, usable with one hand, in the kitchen or in the store.
- Four sections: Recipes, Week, Shopping, Pantry.
- One main action per screen, in the brand green, always visible.
- No photos required: a recipe without a photo shows a colored tile with its first letter.

## Typography

[Manrope](https://fonts.google.com/specimen/Manrope) for everything.

| Use                        | Size                                    | Weight     |
| -------------------------- | --------------------------------------- | ---------- |
| Screen title               | 32 px, letter spacing −0.02em           | 700        |
| Recipe title               | 28 px                                   | 700        |
| Section title              | 18 px                                   | 600        |
| Section label              | 13 px, uppercase, letter spacing 0.06em | 600        |
| Body and list items        | 15 px                                   | 400 to 600 |
| Secondary text             | 13 to 14 px                             | 400        |
| Small labels and tab names | 12 px                                   | 500 to 600 |

Inputs use 16 px text, so phones do not zoom in on focus.

## Colors

| Token          | Value     | Use                                  |
| -------------- | --------- | ------------------------------------ |
| `background`   | `#F6F4EF` | Screen background                    |
| `surface`      | `#FFFFFF` | Cards, bars, inputs                  |
| `ink`          | `#1B1D1A` | Main text, dark buttons              |
| `muted`        | `#5E625C` | Secondary text, inactive tabs        |
| `border`       | `#E3E0D8` | Bars and inputs                      |
| `border-soft`  | `#ECE9E1` | Cards and list dividers              |
| `subtle`       | `#F0EEE8` | Secondary buttons                    |
| `primary`      | `#2C6A4B` | Main actions, active tab             |
| `primary-soft` | `#E4EEE7` | "In pantry" badge, add buttons       |
| `warning-soft` | `#FBEFD5` | Items to review, use-by dates        |
| `warning-ink`  | `#6B4700` | Text on `warning-soft`               |
| `info-soft`    | `#E6E9F2` | Appliance settings, work in progress |
| `info-ink`     | `#3D4F7A` | Text on `info-soft`                  |

Recipe tiles rotate through four tints, each with a darker letter color: green `#E4EEE7` / `#2C6A4B`, clay `#F5E6D8` / `#8A4B1F`, blue `#E6E9F2` / `#3D4F7A`, ochre `#F3EBD3` / `#6E5A12`.

Text keeps a contrast ratio of at least 4.5:1. A status is never shown by color alone: it always has a word or an icon.

## Shapes and spacing

- Touch targets: 44 px minimum. Main buttons: 52 to 56 px high.
- Corner radius: 12 px for small buttons, 14 to 18 px for cards and main buttons, fully rounded for floating buttons.
- Screen padding: 20 px. Gap between blocks: 16 px.
- Bottom tab bar: 84 px, white, with a top border.

## Patterns

- **Estimated dates** use a dashed outline ("About Fri 25"), while real dates use a filled badge ("Use by Thu 24").
- **Unknown dates** on high-risk products show an "Add date" button.
- **Pantry cards** offer three answers of equal size: "I have it" in green, "Not enough" and "No" outlined.
- **Cart progress** lists each item with a status icon and word: Added, Swapped, Searching, Waiting.
- **Icons** come from [Phosphor Icons](https://phosphoricons.com), regular weight, 24 px (18 to 22 px inside buttons). In code, use `@phosphor-icons/react`. No emoji.

- **To review** shows the source photo first, with a zoom button, then every field ready to edit. A suspicious value gets an orange background, a thicker outline on the field concerned and a short reason with an icon ("Quantity missing", "Unusual value", "On the page: 1 sachet", "Unreadable word"). A button at the bottom counts them and goes from one to the next. "Approve" and "Finish later" stay at the bottom. "Read again" is above the form: its result is compared there, one difference at a time, and nothing is taken without a tap. The home page lists the recipes to review above the others.

## Screen sizes

| Size    | Navigation                                      | Layout                                                                    |
| ------- | ----------------------------------------------- | ------------------------------------------------------------------------- |
| Phone   | Tab bar at the bottom                           | One column, main action fixed at the bottom                               |
| Tablet  | 96 px rail on the left, icons with labels       | Main content, plus a 300 px side column for the cards and the main action |
| Desktop | 220 px side menu with the app name and Settings | Content grid, plus a "This week" panel on the right                       |

- Recipe grids fill the width with cards at least 190 px wide.
- Side panels move under the main content when the window gets narrow.
- On tablet and desktop, the main action moves from the bottom bar into a side panel.
