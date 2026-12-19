import { NativeSelectOption } from "@/components/ui/native-select"
import { aisles } from "@/ingredients/aisles"
import { aisleLabel } from "@/ingredients/format"

export function AisleOptions() {
  return aisles.map((aisle) => (
    <NativeSelectOption key={aisle} value={aisle}>
      {aisleLabel(aisle)}
    </NativeSelectOption>
  ))
}
