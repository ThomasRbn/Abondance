# Abondance: specifications

> Living document, tracked in issue #1.

## 1. Goal

Keep all your recipes in one place, choose your meals, get a shopping list that accounts for what you already have, then fill your online grocery cart.

Abondance is a web app that anyone can self-host, designed for phones first.

## 2. Principles

### Simplicity

This is the tiebreaker for every design decision.

- **Four tabs, no submenus**: Recipes, Week, Shopping, Pantry. Settings sit behind an icon.
- **One main action per screen**, visible without scrolling.
- **One tap for common actions**: add a recipe to the week, check off an item, finish a product, "I cooked it".
- **Undo rather than confirm.** Confirmation is only asked for a permanent deletion or a doubt that would skew the shopping.
- **Defaults everywhere.** Rare options stay in settings.
- **The app explains its choices**: why this item, for which recipe, why this product.

### Self-hosting

- Installation uses containers and does not depend on Proxmox.
- No user-specific value in the code: store, servings, keys and addresses are settings.
- **AI and online grocery shopping are optional.** Without them, manual entry, planning, the list and the pantry still work.
- Everyone uses their own AI key and their own grocery account.
- **No retailer or AI is imposed.** They go through connectors (section 5), and the rest of the app knows neither Leclerc nor Gemini.
- One installation serves one household. It can have several accounts, which share the same data, with no roles.

### Language and region

- The interface is written in French, with an English translation in the first version. All interface text is kept separate from the code, so other languages can be added.
- Each account chooses its language, defaulting to the browser's, then to French.
- Recipes keep the language they were written in and are never translated.
- Units are metric. The household's country or region sets how dates and numbers are written, in each person's language. Currency is a separate setting. France and the euro are the defaults.

### Notifications

- Web push notifications on the phone, with no extra app.
- [ntfy](https://ntfy.sh) as an option, for self-hosters who already use it.

### Portability

- Recipes can be exported and imported as JSON, so nobody is locked in. The [format](recipe-format.md) is documented.
- Importing from Mealie comes later (M6).

### Data

- Data stays on the server. Only the following leaves it: photos to read and products to choose between, sent to the configured AI provider (nothing leaves with a local model); searches on the grocery site; unknown barcodes, sent to Open Food Facts.
- Uploaded photos are stripped of their metadata, including GPS location, before being stored. They are only visible to signed-in users.
- Grocery site credentials are never stored by Abondance. The dedicated browser session is kept on the server, however, and must be protected.

## 3. User journeys

### Import a recipe

1. The user takes one or more photos, picks a PDF, pastes a link or types the recipe.
2. The extracted recipe lands in "To review", photo next to the text, with suspicious values highlighted.
3. They correct it, then approve it. Until then, the recipe cannot be planned.

### Choose meals

1. From a recipe, "Add to week" adds it without a date, with the default number of servings.
2. Any account in the household can then pick a day or change the number of servings.
3. The shopping list updates itself.

### Shop

1. The Shopping tab shows what to buy, grouped by aisle.
2. "To check" shows cards for ingredients whose stock is unknown or uncertain: **I have it**, **Not enough** or **No**. Answering is optional.
3. The user chooses:
   - **in store**: they check off items, even offline;
   - **online**: they tap "Fill my cart".

### Fill the cart

1. If the online cart is not empty, Abondance asks whether to keep or empty it.
2. Usual products are added directly. Others are searched for, then chosen according to preferences.
3. The cart is checked before and after each addition.
4. Captcha, expired session or unexpected change: filling stops and the user is notified.
5. The summary shows products, prices, substitutions and missing items.
6. The user checks the cart and pays on the retailer's site themselves.

If the retailer has no connector, or it is broken, Abondance provides a prompt for an external AI agent, then imports its report:

1. "Prepare the instructions" keeps the items still to buy, numbered, with the store, the preferences and what the agent must never do.
2. The user signs in to the retailer's site, and gives the instructions to their agent.
3. They paste its whole answer. Abondance finds the report in it, and refuses one for other instructions.
4. Each item can be corrected. One that is absent, mentioned twice or unreadable is "To decide": nothing is assumed to be in the cart.
5. Once saved, the items found are checked off the list, unless their amount has changed since.

### Put away and cook

1. Once shopping is done, what was checked off waits in "Put the shopping away", in the pantry. Everything goes in with one tap, after any corrections.
2. A purchase made elsewhere is added by burst barcode scanning or quick entry.
3. "I cooked it" deducts the ingredients, with undo. The amounts used can be corrected.

**Cooking mode** opens from a recipe: its ingredients, then one step at a time in large text, with the settings of the appliance.

- The screen stays on, where the browser allows it. It needs HTTPS.
- A step with a duration offers a timer. Several can run at once, whatever step is shown. They ring and say so when they end. Leaving the recipe stops them, after asking.
- "I cooked it", at the end, is about the meal planned for today, or else one without a date. If there is none, the recipe is added to today as cooked.

## 4. Business rules

### Appliance settings

A step can carry optional settings, whatever the appliance (Monsieur Cuisine, Cookeo, oven...): temperature, speed, duration and program. For example: "100 °C, speed 2, 5 min".

### Favorites, photos and notes

- Favorites and notes belong to the whole household, like the recipe. Notes are edited with the recipe; a favorite or a photo can change while someone else is editing it.
- A recipe has one photo of the dish. A new one replaces it, and deleting the recipe deletes it.

### Reviewing a recipe

- The pages of a recipe are saved before they are read. They are then read in the background, one recipe at a time: anyone can leave the page or add another recipe.
- At a limit of the AI service, or when it is down, the whole queue pauses and tries again by itself, after 1, 5, 15, 30, then every 60 minutes. Anyone can also try again at once. The app going down does not lose anything either.
- Other failures, such as a refused key, keep the pages with the reason and a button to try again. Deleting an import deletes its pages.
- A recipe that was read waits in "To review" with its pages.
- Until someone approves it, it cannot be planned or exported, and its ingredients do not enter the catalog: a misread name must not stay there.
- An ingredient that the catalog does not know is marked as new, with up to three known ones that it could be. The user chooses: nothing is replaced on its own.
- Values that look misread are highlighted with a short reason, until they change: a missing quantity (except for salt and pepper), a measure that Abondance does not have, a word that cannot be read, and implausible values. Examples: more than 1 kg of one ingredient per person, more than 15 g of salt or spice per person, an oven at 6 °C. They never prevent approval: the page can be right.
- The pages can be read again, by the fallback model or the main one. The recipe does not change: what the new reading says differently is listed, against the form as it is, corrections included. Each difference is taken by hand, or all at once, and can be undone. Approving drops the new reading.
- Approving is final. The pages stay with the recipe, and are deleted with it.

### Planning meals

- "Add to week", on a recipe, plans it without a day, for the household's usual number of people. "Undo" takes it back.
- The Week tab shows seven days, from Monday or Sunday depending on the country, and the meals that have no day. These stay in view whatever the week.
- A meal can be added to a day, moved to another day of this week or the next, replaced, made for more or fewer people, or removed, with "Undo".
- Moving a meal further away goes through "No date": it can then be given a day in any week.
- A recipe can be planned several times. Deleting it removes its meals.
- "Today" is the day on the device, not on the server.

### Importing from a link

- Many sites describe their recipes for search engines, as [schema.org](https://schema.org/Recipe) data in the page. Abondance reads it, without AI. The recipe waits in "To review" with a link to its page, and the same checks as one read on photos.
- Nothing is guessed: "2-3 carrots" or a measure that Abondance does not have is listed for the user to check.
- When a page cannot be read, the reason is given, and importing screenshots is offered instead.
- Monsieur Cuisine is one of those: its pages get their recipes from a private, undocumented service. Abondance does not use it.
- The server only reads public pages. It refuses every address of a private network, after each name lookup and each redirect, ports other than the usual ones, pages over 5 MB, and anything that takes over 15 seconds.

### Finding a recipe

- The search looks at titles and ingredients, including the ingredients' other names in the catalog. It ignores accents and case, and every word typed must be found.
- Filters narrow the list by time, appliance, source and favorites, and add up with the search. A recipe without a time is left out when filtering by time.
- Sources are grouped by website, or by book whatever the page.

### Quantities and units

- Three unit families: mass, volume, count. Conversions only happen within a family, unless an equivalence is defined for the ingredient (1 onion ≈ 100 g, for example).
- An equivalence is a weight: what one piece weighs, and what 100 ml weigh. Two weights link all three families and can never contradict each other.
- A recipe ingredient belongs to the catalog ingredient that has its name, ignoring case and simple plurals. An unknown name creates an ingredient. Duplicates are merged by hand.
- Two quantities that cannot be converted stay on two lines.
- A missing quantity ("a pinch") is neither added up nor deducted.
- A recipe's original quantities are kept. Servings are calculated on display.
- Scaled quantities are rounded to something usable: half a piece, a quarter of a spoon, 5 g from 100 g up. They never reach zero, and fewer servings never need more.

### Shopping list

**To buy = planned meal needs − available stock − items already ordered**

- The calculation covers all planned meals together: the same stock is never used twice.
- Stock is reserved in the calculation itself, never stored: removing a meal frees its share. A meal already shopped for keeps its share, which was counted on.
- Only a measured stock that converts to the need is deducted. "Full" or "opened" says too little to buy less.
- An item that the pantry covers leaves the list, and shows under "Already at home".
- What was added by hand is bought whatever is at home.
- Cooked or removed meals no longer count.
- Meals count from today on, and those without a date always do. Past ones no longer do, cooked or not.
- The list is calculated each time it is opened, from the plan, the recipes and the catalog. It shows which recipes need each item, and how much.
- Exact needs are added up first, then rounded up once: whole pieces, 5 g from 100 g up.
- An ingredient that a recipe gives without a quantity stays on the list, as "no quantity" or "at least".
- Items are grouped by aisle, in the order of a store. Those without an aisle come last.
- A **staple** is an ingredient that the household usually has, such as salt. It waits in "To check", and is only bought once someone says so. It is then bought for every meal on the list, even one added later: the household has run out. That answer holds for the meals planned at that time: once they are past, the question comes back.
- Anyone can add an item that no recipe needs, food or not. One with the name of a catalog ingredient joins its total and its aisle, and is bought even when it is a staple.
- Items added by hand at least twice are suggested, the most frequent first.
- Uncertain stock is only deducted after confirmation: until then, the card asks about it.
- A product below its restock level is suggested above the list, unless it is already to buy, or bought and still to put away. Once added or ignored, it is not suggested again until it has been put away anew.
- Manual additions and corrections are kept when the list is recalculated, until shopping is done. A corrected quantity still shows what was calculated, and a removed item can be put back. Adding an item by hand drops what was changed for it.
- An item can be checked off. It is unchecked by itself if the amount to buy changes afterwards.
- The list opens **without a network** on a device that opened the app before, signed in. Items can be checked off; anything else has to wait. Checks are kept on the device and sent by themselves as soon as Abondance answers, while the app is open. The last one sent wins.
- A check sent late only counts for an item still on the list, and for the amount seen in the store.
- Signing out deletes the list from the device.
- **Once shopping is done**, the meals on the list no longer count, and unchecked items stay to buy. Replacing the recipe of such a meal makes it count again; changing its servings does not.
- Items ordered but not yet picked up are not bought again.

### Choosing a product online

1. Usual product, if available in the store.
2. Otherwise, a product of the right type according to preferences (price, brand, organic).
3. The size that covers the need with the least excess, with an adjustable tolerance of 20% below the need.
4. A larger size is accepted if it costs less in total and the rest keeps.
5. In case of real doubt, nothing is added and the item is flagged.

The household ranks the price, a well-known brand and organic products, by order of importance. The tolerance goes from 0 to 50%, and larger sizes can be refused. These settings, like the store's retailer and address, are the same in automatic and universal modes. A store is optional: any retailer can be entered, with or without a connector.

Site content is treated as data, never as instructions. Abondance never places an order, books a slot, pays, or bypasses a captcha.

### Pantry

- **Exact** tracking (quantity and unit) or **approximate** tracking (full, opened, almost empty).
- Every change goes through a movement, which enables history and undo.
- A movement can be undone as long as the product has not changed since.
- A product added by name alone is full, and goes where it was the last time, or where products of its aisle usually go.
- Opening a measured product makes it approximate: nobody knows what is left in it.
- **"I cooked it"** takes what the recipe needs out of the pantry, for the servings of the meal: the oldest package first, and only what is measured. Of what is not, a full package becomes opened.
- A cooked meal can be corrected, servings and amounts used, or said not to be cooked. Its stock comes back even if other meals used the same product since then, unless someone corrected it or said that there was none left.
- A meal without a date gets the day it was cooked.
- Stock never goes negative. If a quantity is missing, it is set to zero.
- Stock is **uncertain** when a meal used some and nobody knows what is left (almost empty, or measured in a unit that cannot be compared), or when nobody changed it for 14 days in the fridge, or 180 days elsewhere. Cooking takes nothing from it. "Still there" confirms it in one tap, and any other change to it does too.
- A **restock level** can be set on a product: almost empty or finished, or below an amount. It is kept when the product is finished. A full or opened package that nobody measured is never below it.
- The same groceries can only be added to stock once, however many people confirm them.
- What was bought is proposed with the size and count of the online cart, when it can be read, or else with the amount that was needed. Its location is the last one used, or the usual one of its aisle.
- What was not received goes back to the shopping list, for the amount that was needed. What nobody wants to track is ignored.
- A use-by date is optional. Only a date read on the package is saved. An estimate is worked out when the pantry is shown, so it can never pass for an entered date.

### Fast pantry

The pantry must stay up to date with almost no typing. **No initial inventory is required**, and incomplete stock never blocks shopping.

**"I have it / Not enough / No" cards**

- Only ingredients needed for planned meals, with unknown or uncertain stock, are shown.
- They come one at a time, above the list. "Later" moves to the next one.
- **I have it**: the need is covered, the item leaves the list and the product enters stock as opened, unless it is already there.
- **Not enough**: the full need stays on the list by default, with an editable quantity.
- **No**: the full need stays on the list and stock is set to zero. What was measured and deducted stays: the question was about the rest.
- When uncertain stock was measured, **I have it** confirms its amount if that is enough for the meals. If not, the amount is wrong: the need is covered, but the product stays uncertain. **No** sets it to zero.
- Without an answer, the item stays on the list marked "unverified".
- An answer can be undone, with what it changed in the pantry. It holds until shopping is done, for what the meals needed then: if they need another amount, or if the pantry says otherwise, the question comes back.
- A staple keeps its own question, in "To check", and a corrected or removed item has none.

**Ways in, from easiest to most manual**

1. Groceries bought through Abondance: taken from the summary, no typing.
2. Burst barcode scanning: one product per scan, no form. Scanning twice adds two, and the last scan can be undone in one tap.
3. Quick entry by name, with a default quantity.
4. Later: receipt photo, fridge photo and dictation. The result is always reviewed before entering stock.

A barcode identifies a product and often its size, but **contains neither the use-by date nor what is left** in an opened package. An unknown barcode is linked manually once, then remembered.

- The same code counts once while it stays in front of the camera, and again after a second out of sight. The camera goes on while a product is looked for.
- The code is read on the device. Only a code the household never scanned is sent to Open Food Facts, without anything else, at most 15 times a minute as they ask. The answer is kept: a known product needs neither them nor the Internet.
- The product takes the name of the ingredient that has its exact name, its generic name or its most precise category. Otherwise it keeps its own name, which can be corrected for good.
- Its size becomes its quantity when it can be read. Otherwise it is full.
- A store's own code (starting with 2 or 02) often contains a weight or a price: it is neither looked for nor remembered.
- The camera needs HTTPS. Without it, the code under the bars can be typed.

**Quantities**

- A package enters stock with its size, when known.
- "Opened" and "Finished" take one tap.

**Dates**

- Long-life products: no date asked.
- Common fresh products: date estimated from the ingredient and location, shown as an estimate. Only a short list of products is estimated, by their own name rather than that of their ingredient: see `src/pantry/use-by.ts`. Once opened, a dairy product has no estimate any more.
- Meat, fish and other high-risk products: **never estimated**. The label date is asked for, in two taps or by photo. Without an answer, the product shows "unknown date".
- A photo only proposes a date, next to what was read: someone checks and saves it. Without a year, it is read only when the day is near. Anything unclear is not read. The photo is not kept.
- In the fridge, a dairy product out of that list, or a product without an aisle, shows "unknown date" too: nobody said that it is safe.
- "Use soon", above the pantry, lists what is passed or ends within three days, the most urgent first. It says when other products have an unknown date. What is frozen is left out.
- Any product can have a date. It belongs to one package, and stays with it when it is opened, moved or corrected.

## 5. Connectors

### Retailers

Two levels of support:

| Level         | Retailers                                | How it works                                        |
| ------------- | ---------------------------------------- | --------------------------------------------------- |
| **Universal** | any retailer with an online grocery site | prompt for an external AI agent, then report import |
| **Automatic** | retailers with a connector               | "Fill my cart" without leaving Abondance            |

A retailer connector can only:

- recognize a store from its URL;
- tell whether the session is active;
- search for products and read a product page, in a common format;
- read the cart;
- add a product to the cart, and empty the cart if the user asked;
- report a block, a captcha or an unrecognized page.

It has **no ordering, booking or payment function**. Choice rules, cart checks, usual products and the summary are shared by all retailers. A connector declares which functions it supports.

### AI

Abondance asks for tasks, never for a specific model:

- **read a recipe**: images in, a structured recipe out;
- **read the date on a package**: an image in, the date as printed out. It uses the models chosen for recipes;
- **choose between products**: a need and candidates in, a choice and its reason out;
- **list products**, later: a receipt, a photo or dictation in, a list of products out.

For each task, the user chooses a provider and a model, with an optional fallback model. Both online services and local models are targeted, favoring an interface compatible with several providers.

- Every response is validated by Abondance, whatever the model.
- A "Test" button checks the key, image reading and the response format.
- Without AI, recipes are typed manually and products to choose between are shown to the user.

### Verification

- Each connector type has a shared test suite that every implementation must pass.
- A fake retailer and a fake AI make it possible to test the whole flow with no account and no key.

### First connectors

Leclerc Drive and Gemini, because they can be tested in real conditions. Other retailers use universal mode until they have a connector.

## 6. Data model

Logical model, to be implemented with the stack chosen in [decision 0001](decisions/0001-tech-stack.md).

| Entity                   | Main content                                                                                                            | Links                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **User**                 | username, password hash, language                                                                                       |                                                   |
| **Settings**             | default servings, shopping preferences, currency, date format                                                           | active store                                      |
| **Notification channel** | type (web push, ntfy), address, enabled                                                                                 | user                                              |
| **AI configuration**     | task, provider, URL, model, fallback model, key reference                                                               |                                                   |
| **Recipe**               | title, servings, time, appliance, source, notes, favorite, status (to review, approved)                                 | recipe ingredients, steps, photos                 |
| **Step**                 | order, text, appliance, temperature, speed, duration, program                                                           | recipe                                            |
| **Recipe ingredient**    | order, original text, quantity, unit, optional                                                                          | recipe, ingredient                                |
| **Ingredient**           | name, aisle, weight of one piece and of 100 ml, staple, shelf life by location, real date                               | synonyms                                          |
| **Synonym**              | name                                                                                                                    | ingredient                                        |
| **Barcode**              | code, product name, brand, size, source (Open Food Facts, manual)                                                       | ingredient                                        |
| **Photo**                | kind (source, dish), width and height. Its files, in three sizes, are stored under its id                               | recipe or import                                  |
| **Import**               | type (photo, link), status, model used, error, warnings                                                                 | photos, created recipe                            |
| **Planned meal**         | optional date, servings, status (planned, cooked)                                                                       | recipe                                            |
| **Shopping trip**        | status (in progress, ordered, picked up), dates                                                                         | items, cart runs                                  |
| **Shopping item**        | free name, quantity, unit, origin (calculated, manual), correction, checked                                             | shopping trip, optional ingredient, related meals |
| **Stock item**           | name, location, quantity or level (full, opened, almost empty), finished, uncertain, date read on the package           | ingredient, optional barcode                      |
| **Restock level**        | name, amount or almost empty, date of the last answer                                                                   | ingredient or free name                           |
| **Stock movement**       | state before and after, reason (entry, use, correction, card, cooking, shopping, scan), date, date undone               | stock item, meal or shopping trip                 |
| **Store**                | retailer, URL. Its connector, if any, is found from the URL                                                             |                                                   |
| **Store product**        | retailer ID, name, brand, size, URL, last price, price date                                                             | store                                             |
| **Usual product**        | priority                                                                                                                | ingredient, store product                         |
| **Cart run**             | mode (automatic, universal), start, last report, end of its shopping                                                    | store                                             |
| **Cart run line**        | item name and amounts, status (added, substituted, missing, to decide), product, brand, size, count, price, URL, reason | cart run                                          |

## 7. Out of scope for the first version

- Automatic payment or order placement
- Automatic connectors for retailers other than Leclerc Drive (universal mode covers them)
- Several households on one installation, public recipe sharing
- Native iOS or Android app
- Nutrition tracking and budget
- Receipt photo, fridge photo and dictation, planned next (M6)
- Interface languages other than English and French

## 8. Success criteria

- From an open recipe, adding it to the week takes **one tap**.
- Once the list is ready, starting to fill the cart takes **one tap**.
- Every main feature is reachable in **two taps or fewer** from any tab.
- The pantry is useful **from the first week, with no inventory**.
- Scanning a known product requires **no typing**.
- At least **90%** of products added to the cart are suitable, with no duplicates or unreported missing items.
- Adding a retailer or an AI requires **no change** outside its connector and its declaration.
- A newcomer can install Abondance using only the documentation.

## 9. Open questions

- Recommended model for printed and handwritten recipes (#13)
- Feasibility of a server-side dedicated browser, and the retailer's terms of use (#25)

## 10. License

Abondance is released under the AGPL-3.0 license. Open Food Facts data has its own license, the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/): the scan page credits them, and what comes from them stays in its own table, with its source. Anyone who publishes that table must share it under the same license.
