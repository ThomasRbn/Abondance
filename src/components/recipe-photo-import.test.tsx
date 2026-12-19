// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import {
  cancelled,
  PdfLocked,
  type PdfPages,
  type ReadAnswer,
  ReadFailed,
  type ServerStep,
} from "@/recipes/photo-import"
import { type Page, RecipePhotoImport } from "./recipe-photo-import"

beforeEach(() => overwriteGetLocale(() => "en"))
afterEach(cleanup)

const photo = (name: string) => new File([name], name, { type: "image/jpeg" })
const button = (name: string) => screen.getByRole("button", { name })
const alertText = () => document.querySelector("[aria-live=assertive]")

type Actions = Pick<
  React.ComponentProps<typeof RecipePhotoImport>,
  "openPdf" | "prepare" | "read" | "onRead" | "onLeave"
>

function Screen(actions: Actions) {
  const [pages, setPages] = useState<Page[]>([])
  return <RecipePhotoImport pages={pages} setPages={setPages} {...actions} />
}

function show(answer: () => Promise<ReadAnswer>) {
  const prepare = vi.fn(
    async (file: File, turns: number) => new Blob([`${file.name}/${turns}`])
  )
  const signals: AbortSignal[] = []
  const read = vi.fn(
    (_: Blob[], _onStep: (step: ServerStep) => void, signal: AbortSignal) => {
      signals.push(signal)
      return answer()
    }
  )
  const onRead = vi.fn()
  const onLeave = vi.fn()
  const openPdf = vi.fn(
    async (
      file: File,
      max: number,
      _signal: AbortSignal
    ): Promise<PdfPages> => {
      const total = Number(file.name)
      const names = Array.from(
        { length: Math.min(max, total) },
        (_, i) => i + 1
      )
      return { pages: names.map((name) => photo(`pdf${name}`)), total }
    }
  )
  const { unmount } = render(
    <Screen {...{ openPdf, prepare, read, onRead, onLeave }} />
  )
  const user = userEvent.setup()
  const choose = (...names: string[]) =>
    user.upload(
      screen.getByLabelText("Choose the photos of the recipe"),
      names.map(photo)
    )
  /** A fake PDF, named after how many pages it has. */
  const choosePdf = (pages: number) =>
    user.upload(
      screen.getByLabelText("Choose the PDF of the recipe"),
      new File([], String(pages), { type: "application/pdf" })
    )
  return {
    user,
    choose,
    choosePdf,
    openPdf,
    prepare,
    read,
    onRead,
    onLeave,
    unmount,
    signals,
  }
}

const good = async (): Promise<ReadAnswer> => ({
  status: "done",
  recipeId: "recipe-id",
})

describe("RecipePhotoImport", () => {
  it("sends the pages in the chosen order, turned", async () => {
    const { user, choose, read, onRead } = show(good)
    expect(button("Read the recipe").hasAttribute("disabled")).toBe(true)
    await choose("a", "b")
    await choose("c")
    await user.click(button("Turn page 1"))
    await user.click(button("Move down: Page 1"))
    await user.click(button("Remove: Page 3"))
    await user.click(button("Read the recipe"))
    const sent = read.mock.calls[0]?.[0] ?? []
    expect(await Promise.all(sent.map((blob) => blob.text()))).toEqual([
      "b/0",
      "a/1",
    ])
    expect(onRead).toHaveBeenCalledExactlyOnceWith("recipe-id")
  })

  it("comes back upright after four turns", async () => {
    const { user, choose, prepare } = show(good)
    await choose("a")
    for (let turn = 0; turn < 4; turn++) {
      await user.click(button("Turn page 1"))
    }
    await user.click(button("Read the recipe"))
    expect(prepare.mock.calls[0]?.[1]).toBe(0)
  })

  it("takes six pages at most, and says so", async () => {
    const { choose } = show(good)
    await choose("1", "2", "3", "4", "5")
    expect(alertText()?.textContent).toBe("")
    await choose("6", "7")
    expect(screen.getAllByRole("listitem")).toHaveLength(6)
    expect(alertText()?.textContent).toContain("6 pages at most")
    expect(screen.queryByRole("button", { name: "Add a page" })).toBeNull()
  })

  it("adds the pages of a PDF after the photos", async () => {
    const { user, choose, choosePdf, read } = show(good)
    await choose("a")
    await choosePdf(2)
    await user.click(button("Turn page 3"))
    await user.click(button("Read the recipe"))
    const sent = read.mock.calls[0]?.[0] ?? []
    expect(await Promise.all(sent.map((blob) => blob.text()))).toEqual([
      "a/0",
      "pdf1/0",
      "pdf2/1",
    ])
  })

  it("takes the first pages of a long PDF, and says so", async () => {
    const { choose, choosePdf, openPdf } = show(good)
    await choose("a", "b")
    await choosePdf(9)
    expect(openPdf.mock.calls[0]?.[1]).toBe(4)
    expect(screen.getAllByRole("listitem")).toHaveLength(6)
    expect(alertText()?.textContent).toContain("6 pages at most")
    expect(screen.queryByRole("button", { name: "Add a PDF" })).toBeNull()
  })

  it.each([
    ["is damaged", new Error("parse"), /could not be opened/],
    ["asks for a password", new PdfLocked(), /password/],
  ])("keeps the pages when a PDF %s", async (_, error, message) => {
    const { choose, choosePdf, openPdf } = show(good)
    openPdf.mockRejectedValueOnce(error)
    await choose("a")
    await choosePdf(1)
    expect(alertText()?.textContent).toMatch(message)
    expect(screen.getAllByRole("listitem")).toHaveLength(1)
    await choosePdf(1)
    expect(alertText()?.textContent).toBe("")
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
  })

  const drag = (files: File[], types = ["Files"]) => ({
    dataTransfer: { files, types },
  })
  const pdf = (pages: number) =>
    new File([], String(pages), { type: "application/pdf" })

  it("adds dropped photos and PDFs in order", async () => {
    const { user, read } = show(good)
    const files = [photo("a"), pdf(2), photo("b")]
    fireEvent.dragOver(document.body, drag(files))
    expect(screen.getByText("Drop the pages here")).toBeTruthy()
    // Not prevented, the browser would open the file.
    expect(fireEvent.drop(document.body, drag(files))).toBe(false)
    expect(await screen.findAllByRole("listitem")).toHaveLength(4)
    expect(screen.queryByText("Drop the pages here")).toBeNull()
    await user.click(button("Read the recipe"))
    const sent = read.mock.calls[0]?.[0] ?? []
    expect(await Promise.all(sent.map((blob) => blob.text()))).toEqual([
      "a/0",
      "pdf1/0",
      "pdf2/0",
      "b/0",
    ])
  })

  it("hides the drop area once the files are gone", async () => {
    show(good)
    const area = () => screen.queryByText("Drop the pages here")
    fireEvent.dragOver(document.body, drag([photo("a")]))
    expect(area()).toBeTruthy()
    fireEvent.dragLeave(document.body)
    expect(area()).toBeNull()
    // Given up without any event.
    fireEvent.dragOver(document.body, drag([photo("a")]))
    expect(area()).toBeTruthy()
    await waitFor(() => expect(area()).toBeNull(), { timeout: 2000 })
  })

  it("keeps the good files of a drop, and says what is wrong", async () => {
    show(good)
    const text = new File([], "a.txt", { type: "text/plain" })
    fireEvent.drop(document.body, drag([text, photo("a")]))
    expect(await screen.findAllByRole("listitem")).toHaveLength(1)
    expect(alertText()?.textContent).toMatch(/^Only PDFs and JPEG/)
    fireEvent.drop(document.body, drag([pdf(9), photo("b")]))
    await screen.findByRole("img", { name: "Page 6" })
    expect(screen.getAllByRole("listitem")).toHaveLength(6)
    expect(alertText()?.textContent).toContain("6 pages at most")
  })

  it("leaves dragged text alone, and files alone while reading", async () => {
    const { user, choose } = show(() => new Promise(() => {}))
    await choose("a")
    expect(fireEvent.drop(document.body, drag([], ["text/plain"]))).toBe(true)
    await user.click(button("Read the recipe"))
    fireEvent.dragOver(document.body, drag([photo("b")]))
    expect(screen.queryByText("Drop the pages here")).toBeNull()
    expect(fireEvent.drop(document.body, drag([photo("b")]))).toBe(false)
    expect(screen.getAllByRole("img")).toHaveLength(1)
  })

  it("waits for the PDF, and gives up on it when leaving", async () => {
    const { choose, choosePdf, openPdf, unmount } = show(good)
    openPdf.mockImplementationOnce(() => new Promise(() => {}))
    await choose("a")
    await choosePdf(1)
    expect(screen.getAllByText("Opening the PDF…")).not.toEqual([])
    for (const name of ["Read the recipe", "Remove: Page 1", "Add a page"]) {
      expect(button(name).hasAttribute("disabled")).toBe(true)
    }
    unmount()
    expect(openPdf.mock.calls[0]?.[2].aborted).toBe(true)
  })

  it.each<[string, () => Promise<ReadAnswer>, RegExp]>([
    [
      "the AI answers anything",
      async () => ({ status: "failed", error: "BAD_RESPONSE" }),
      /expected format/,
    ],
    [
      "the photos weigh too much",
      () => Promise.reject(new ReadFailed(413)),
      /25 MB/,
    ],
    ["a photo is damaged", () => Promise.reject(new ReadFailed(422)), /not a/],
    [
      "the network is down",
      () => Promise.reject(new TypeError()),
      /connection/,
    ],
    [
      "there is no recipe",
      async () => ({ status: "failed", error: "NO_RECIPE" }),
      /No recipe was found/,
    ],
  ])("keeps the photos when %s", async (_, answer, message) => {
    const { user, choose, read, onRead } = show(answer)
    await choose("a")
    await user.click(button("Read the recipe"))
    expect(alertText()?.textContent).toMatch(message)
    expect(onRead).not.toHaveBeenCalled()
    await user.click(button("Read the recipe"))
    expect(read).toHaveBeenCalledTimes(2)
  })

  it("says which file is not a photo without sending anything", async () => {
    const { user, choose, prepare, read } = show(good)
    prepare.mockRejectedValueOnce(new Error("decode"))
    await choose("a")
    await user.click(button("Read the recipe"))
    expect(alertText()?.textContent).toMatch(/JPEG/)
    expect(read).not.toHaveBeenCalled()
  })

  it("stops preparing the photos once cancelled", async () => {
    const { user, choose, prepare, read } = show(good)
    let finish: (photo: Blob) => void = () => {}
    prepare.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    await choose("a", "b", "c")
    await user.click(button("Read the recipe"))
    await user.click(button("Cancel the reading"))
    finish(new Blob(["a"]))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(prepare).toHaveBeenCalledOnce()
    expect(read).not.toHaveBeenCalled()
    expect(alertText()?.textContent).toBe("")
  })

  it("shows each step of the reading", async () => {
    const { user, choose, prepare, read } = show(() => new Promise(() => {}))
    const finish: (() => void)[] = []
    prepare.mockImplementation(
      () => new Promise((resolve) => finish.push(() => resolve(new Blob())))
    )
    const current = (text: string) =>
      waitFor(() =>
        expect(
          document.querySelector("[aria-current=step]")?.textContent
        ).toContain(text)
      )
    await choose("a", "b")
    await user.click(button("Read the recipe"))
    await current("Preparing page 1 of 2")
    finish[0]?.()
    await current("Preparing page 2 of 2")
    finish[1]?.()
    await current("Sending the pages")
    const onStep = read.mock.calls[0]?.[1]
    onStep?.("wait")
    await current("Waiting for its turn")
    expect(document.querySelector("[aria-live=polite]")?.textContent).toBe(
      "Waiting for its turn"
    )
    onStep?.("read")
    await current("Reading by the AI")
    await user.click(button("Cancel the reading"))
    // A step that was on its way does not bring the reading back.
    onStep?.("read")
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(document.querySelector("[aria-current=step]")).toBeNull()
    expect(button("Read the recipe")).toBeTruthy()
  })

  it("ignores an answer that comes after a cancellation", async () => {
    let finish: (answer: ReadAnswer) => void = () => {}
    const { user, choose, onRead, signals, unmount } = show(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    await choose("a")
    await user.click(button("Read the recipe"))
    await user.click(button("Cancel the reading"))
    expect(signals[0]?.reason).toBe(cancelled)
    finish(await good())
    await user.click(button("Read the recipe"))
    expect(onRead).not.toHaveBeenCalled()
    unmount()
    // Left, not cancelled: the server goes on.
    expect(signals[1]?.aborted).toBe(true)
    expect(signals[1]?.reason).not.toBe(cancelled)
  })

  it("leaves when the queue is paused, or when asked", async () => {
    const { user, choose, onLeave, onRead } = show(async () => ({
      status: "paused",
    }))
    await choose("a")
    await user.click(button("Read the recipe"))
    expect(onLeave).toHaveBeenCalledOnce()
    expect(onRead).not.toHaveBeenCalled()
    cleanup()

    const second = show(() => new Promise(() => {}))
    await second.choose("a")
    await second.user.click(button("Read the recipe"))
    await waitFor(() => expect(second.read).toHaveBeenCalled())
    // Not before the pages are safe on the server.
    expect(
      screen.queryByRole("button", { name: "Continue in the background" })
    ).toBeNull()
    act(() => second.read.mock.calls[0]?.[1]("read"))
    await second.user.click(button("Continue in the background"))
    expect(second.onLeave).toHaveBeenCalledOnce()
  })
})
