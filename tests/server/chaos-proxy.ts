import { createServer, type Server, Socket } from "node:net"

/**
 * A TCP proxy between the app and the database, to break the connection on
 * purpose:
 * - pass: forwards everything,
 * - reset: closes every connection, like a database that went away,
 * - blackhole: accepts connections and never answers, like a network that
 *   drops packets.
 */
export type ProxyMode = "pass" | "reset" | "blackhole"

export async function startChaosProxy(target: { host: string; port: number }) {
  let mode: ProxyMode = "pass"
  const open = new Set<Socket>()

  const server: Server = createServer((client) => {
    open.add(client)
    client.on("close", () => open.delete(client))
    client.on("error", () => {})
    if (mode === "reset") {
      client.destroy()
      return
    }
    if (mode === "blackhole") {
      client.pause()
      return
    }
    const upstream = new Socket()
    open.add(upstream)
    upstream.on("close", () => {
      open.delete(upstream)
      client.destroy()
    })
    upstream.on("error", () => client.destroy())
    client.on("close", () => upstream.destroy())
    upstream.connect(target.port, target.host, () => {
      client.pipe(upstream)
      upstream.pipe(client)
    })
  })

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("no port")

  return {
    port: address.port,
    /** Changes what happens to new connections, and cuts existing ones unless passing. */
    set(next: ProxyMode) {
      mode = next
      if (next === "reset") for (const socket of open) socket.destroy()
      if (next === "blackhole") {
        for (const socket of open) {
          socket.unpipe()
          socket.pause()
        }
      }
    },
    async close() {
      for (const socket of open) socket.destroy()
      await new Promise((resolve) => server.close(resolve))
    },
  }
}
