import { useSyncExternalStore } from "react"
import { type Day, today } from "./week"

const never = () => () => {}

/**
 * The day on the device: the server may live in another time zone. Starts from
 * what the server used, so that both draw the same page first.
 */
export const useToday = (onServer: Day): Day =>
  useSyncExternalStore(
    never,
    () => today(),
    () => onServer
  )
