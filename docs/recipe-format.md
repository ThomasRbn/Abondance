# Recipe file format

Abondance exports recipes to a JSON file, and imports them from it: **Settings > Export and import**. This page describes version 1 of the file, for anyone who wants to read it or write one.

Recipes still to review are not exported, and neither are the pages that a recipe was read on.

```json
{
  "format": "abondance-recipes",
  "version": 1,
  "exportedAt": "2026-12-19T14:00:00.000Z",
  "recipes": [
    {
      "id": "3f0c8a52-6d0e-4b0e-9a55-0d8c5a1f7e21",
      "title": "Squash soup",
      "servings": 4,
      "duration": 45,
      "appliance": "Multicooker",
      "source": "Family notebook, page 3",
      "notes": "Less salt next time.",
      "favorite": true,
      "ingredients": [
        { "name": "Squash", "quantity": 1.5, "unit": "kg" },
        { "name": "Eggs", "quantity": 2, "unit": null },
        { "name": "Salt", "quantity": null, "unit": "pinch" }
      ],
      "steps": [
        {
          "text": "Cook the squash.",
          "appliance": null,
          "temperature": 100,
          "speed": "2",
          "duration": 1200,
          "program": null
        }
      ],
      "photo": { "type": "image/webp", "data": "UklGRh4AAABXRUJQ…" }
    }
  ]
}
```

## File

| Field        | Value                                                         |
| ------------ | ------------------------------------------------------------- |
| `format`     | Always `abondance-recipes`                                    |
| `version`    | `1`                                                           |
| `exportedAt` | Date and time of the export. Not used by the import, optional |
| `recipes`    | The recipes, in any order                                     |

## Recipe

Every field is required, and `null` when there is nothing to say, unless the table says otherwise.

| Field         | Value                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------- |
| `id`          | UUID that recognizes the recipe in a later import. Optional                                 |
| `title`       | Text, 200 characters at most. Never `null`                                                  |
| `servings`    | Whole number from 1 to 100. Never `null`                                                    |
| `duration`    | Total time in **minutes**, a week at most                                                   |
| `appliance`   | Text, 100 characters at most                                                                |
| `source`      | A link, a book, a person... 1,000 characters at most                                        |
| `notes`       | Text, 5,000 characters at most                                                              |
| `favorite`    | `true` or `false`. Optional, `false` by default                                             |
| `ingredients` | List, in order, 200 at most. Can be empty                                                   |
| `steps`       | List, in order, 200 at most. Can be empty                                                   |
| `photo`       | Photo of the dish: its `type`, and its content in base64 in `data`. 25 MB at most. Optional |

**Ingredient**: `name` (200 characters at most), `quantity` (from 0.001 to 100,000, or `null`) and `unit`: `piece`, `g`, `kg`, `ml`, `cl`, `l`, `tsp`, `tbsp`, `pinch`, or `null` to count, as in "2 eggs". Only `pinch` and `null` go without a quantity.

**Step**: `text` (5,000 characters at most), `appliance` when it differs from the recipe's, `temperature` in °C (1 to 500), `speed` (text, 30 characters at most), `duration` in **seconds** (a day at most) and `program` (100 characters at most).

Photos are exported as WebP, 2,400 pixels at most on the longest side. The import also reads JPEG, PNG and AVIF. It converts every photo again, so a photo loses a little quality each time.

## Import

- A recipe is already there if one has the same `id`, or else the same title, ignoring accents and case. It is skipped unless someone chooses to replace it or to keep both.
- Unknown fields are ignored. A recipe that breaks a rule above is left out and named, and the others are still imported.
- The catalog is not part of the file: aisles, synonyms and equivalences of the ingredients. Missing ingredients are created from their names.

## Versions

New optional fields do not change `version`. It only goes up when an older Abondance could not read the file properly. A file with a higher version than the app knows is refused, and nothing is imported.
