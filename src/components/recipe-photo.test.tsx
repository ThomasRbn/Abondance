// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { overwriteGetLocale } from "@/paraglide/runtime"
import { maxPhotoBytes } from "@/photos/sizes"
import { RecipePhoto } from "./recipe-photo"

const send = vi.fn<(file: File) => Promise<number>>()
const remove = vi.fn<() => Promise<void>>()
const onChanged = vi.fn<() => Promise<void>>()
const confirm = vi.fn<() => boolean>()

beforeEach(() => {
  overwriteGetLocale(() => "fr")
  for (const mock of [send, remove, onChanged, confirm]) mock.mockReset()
  send.mockResolvedValue(204)
  confirm.mockReturnValue(true)
  vi.stubGlobal("confirm", confirm)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function setup(photoId: string | null = null) {
  render(
    <RecipePhoto
      recipe={{ title: "Flan", photoId }}
      send={send}
      remove={remove}
      onChanged={onChanged}
    />
  )
  return userEvent.setup()
}

const file = new File(["photo"], "flan.jpg", { type: "image/jpeg" })
const picker = () => screen.getByLabelText("Choisir une photo du plat")
const button = (name: string) => screen.getByRole("button", { name })

describe("RecipePhoto", () => {
  it("sends the photo, once", async () => {
    let finish = (_: number) => {}
    send.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      })
    )
    const user = setup()
    expect(screen.queryByRole("img")).toBeNull()
    await user.upload(picker(), file)
    expect(send).toHaveBeenCalledExactlyOnceWith(file)
    expect(button("Envoi…").getAttribute("aria-disabled")).toBe("true")
    expect(onChanged).not.toHaveBeenCalled()
    finish(204)
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
    expect(await screen.findByText("Ajouter une photo")).toBeTruthy()
  })

  it.each([
    [404, /supprimé cette recette/],
    [413, /Le maximum est de 25 Mo/],
    [422, /n’est pas une photo lisible/],
    [503, /L’envoi a échoué/],
    [401, /L’envoi a échoué/],
  ])("explains a %d answer, then lets try again", async (status, message) => {
    send.mockResolvedValueOnce(status)
    const user = setup()
    await user.upload(picker(), file)
    expect(await screen.findByText(message)).toBeTruthy()
    expect(onChanged).not.toHaveBeenCalled()
    await user.upload(picker(), file)
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
    expect(screen.queryByText(message)).toBeNull()
  })

  it("explains that the server cannot be reached", async () => {
    send.mockRejectedValueOnce(new Error("offline"))
    const user = setup()
    await user.upload(picker(), file)
    expect(await screen.findByText(/L’envoi a échoué/)).toBeTruthy()
  })

  it("does not even send a photo that is too large", async () => {
    const large = new File(["photo"], "flan.jpg", { type: "image/jpeg" })
    Object.defineProperty(large, "size", { value: maxPhotoBytes + 1 })
    const user = setup()
    await user.upload(picker(), large)
    expect(screen.getByText(/trop lourde/)).toBeTruthy()
    expect(send).not.toHaveBeenCalled()
  })

  it("removes the photo only once confirmed", async () => {
    const user = setup("abc")
    expect(
      screen.getByRole("img", { name: /^Photo du plat.: Flan$/ })
    ).toBeTruthy()
    confirm.mockReturnValueOnce(false)
    await user.click(button("Retirer la photo"))
    expect(remove).not.toHaveBeenCalled()
    remove.mockRejectedValueOnce(new Error("offline"))
    await user.click(button("Retirer la photo"))
    expect(await screen.findByText(/n’a pas été retirée/)).toBeTruthy()
    expect(onChanged).not.toHaveBeenCalled()
    await user.click(button("Retirer la photo"))
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalledOnce())
  })
})
