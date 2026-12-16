import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, type ElectronApplication, test as base, expect, type Page } from '@playwright/test'

export type Point = [number, number]

interface SavedElement {
  type: string
  x: number
  y: number
  opacity: number
  isDeleted: boolean
  customData?: { inkshell?: { kind: string } }
}

/** The built app with its own empty data folder, and a pen. */
export class Desk {
  app!: ElectronApplication
  page!: Page
  constructor(readonly data: string) {}

  async launch(agy = resolve('tests/e2e/fake-agy.mjs')) {
    this.app = await _electron.launch({ args: ['.'], env: { ...(process.env as Record<string, string>), INKSHELL_DATA_DIR: this.data, INKSHELL_AGY_PATH: agy } })
    this.page = await this.app.firstWindow()
    // Only the test's pen may touch the board, not the real cursor passing over it.
    await this.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setIgnoreMouseEvents(true))
    await expect(this.page.locator('.tutor-card')).toBeVisible()
  }

  async draw(...corners: Point[]) {
    await this.page.mouse.move(...corners[0]!)
    await this.page.mouse.down()
    for (const [i, to] of corners.entries()) if (i) await this.page.mouse.move(...to, { steps: 8 })
    await this.page.mouse.up()
  }

  /** Chooses an item from the menu bar. */
  menu(action: string) {
    return this.app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0]!.webContents.send('app:menu', name), action)
  }

  async openList() {
    await this.page.mouse.move(720, 20)
    await this.page.locator('.title-button').click()
  }

  async say(words: string) {
    await this.page.keyboard.type(words)
    await this.page.keyboard.press('Enter')
  }

  /** Where each notebook is kept. */
  async folders() {
    const root = join(this.data, 'sessions')
    const paths = (await readdir(root)).map((name) => join(root, name))
    const kept: string[] = []
    for (const path of paths) if ((await stat(path)).isDirectory()) kept.push(path)
    return kept
  }

  /** Everything on disk, from every notebook. */
  async saved(): Promise<SavedElement[]> {
    const all: SavedElement[] = []
    for (const folder of await this.folders()) {
      const text = await readFile(join(folder, 'scene.excalidraw'), 'utf8').catch(() => null)
      if (text) all.push(...(JSON.parse(text) as { elements: SavedElement[] }).elements)
    }
    return all.filter((element) => !element.isDeleted)
  }

  async savedInk() {
    return (await this.saved()).filter((element) => element.type === 'freedraw' && !element.customData?.inkshell)
  }
}

export const test = base.extend<{ desk: Desk }>({
  // eslint-disable-next-line no-empty-pattern
  desk: async ({}, use) => {
    const data = await mkdtemp(join(tmpdir(), 'inkshell-e2e-'))
    const desk = new Desk(data)
    await use(desk)
    await desk.app.close().catch(() => {})
    await rm(data, { recursive: true, force: true })
  }
})
export { expect }
