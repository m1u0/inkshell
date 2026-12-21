import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, type ElectronApplication, test as base, expect, type Page } from '@playwright/test'
import type { KeyboardInputEvent, MouseInputEvent } from 'electron'

type Point = [number, number]

interface SavedElement {
  type: string
  x: number
  y: number
  opacity: number
  isDeleted: boolean
  customData?: { inkshell?: { kind: string; objectId: string } }
}

/** The built app with its own empty data folder, and a pen. */
export class Desk {
  app!: ElectronApplication
  page!: Page
  constructor(readonly data: string) {}

  async launch(agy = resolve('tests/e2e/fake-agy.mjs'), claude = '/nowhere/claude') {
    this.app = await _electron.launch({ args: ['.'], colorScheme: 'no-preference', env: { ...(process.env as Record<string, string>), INKSHELL_DATA_DIR: this.data, INKSHELL_AGY_PATH: agy, INKSHELL_CLAUDE_PATH: claude } })
    this.page = await this.app.firstWindow()
    // Only the test's pen may touch the board. macOS reports the real cursor even where it rests, so the window goes beside it.
    await this.app.evaluate(({ BrowserWindow, screen }) => {
      const window = BrowserWindow.getAllWindows()[0]!
      const { x } = screen.getCursorScreenPoint()
      const { width, y } = window.getBounds()
      window.setIgnoreMouseEvents(true)
      window.setPosition(x < screen.getPrimaryDisplay().bounds.width / 2 ? x + 20 : x - width - 20, y)
    })
    await expect(this.page.locator('.tutor-card')).toBeVisible()
    // A new window ignores input until it has drawn itself.
    const board = this.page.locator('.excalidraw canvas.interactive')
    await board.evaluate((canvas) => canvas.addEventListener('pointermove', () => (canvas.dataset.awake = 'true'), { once: true }))
    await expect(async () => {
      await this.move([700, 500])
      await this.move([701, 500])
      await expect(board).toHaveAttribute('data-awake', 'true', { timeout: 100 })
    }).toPass()
  }

  /**
   * The mouse and the letters go in the way Electron delivers real ones. Playwright's own also give the page the
   * focus at every press, which would hide the app losing it.
   */
  private async input(...events: (MouseInputEvent | KeyboardInputEvent)[]) {
    await this.app.evaluate(({ BrowserWindow }, all) => {
      for (const event of all) BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent(event)
    }, events)
    // No hand is faster than a frame.
    await this.page.evaluate(() => new Promise(requestAnimationFrame))
  }

  private at: Point = [0, 0]
  private held: 'left' | 'right' | null = null

  async move([x, y]: Point, steps = 1) {
    const [fromX, fromY] = this.at
    for (let i = 1; i <= steps; i++) {
      this.at = [Math.round(fromX + ((x - fromX) * i) / steps), Math.round(fromY + ((y - fromY) * i) / steps)]
      await this.input({ type: 'mouseMove', x: this.at[0], y: this.at[1], ...(this.held && { button: this.held, modifiers: [`${this.held}buttondown`] }) })
    }
  }

  async press(button: 'left' | 'right' = 'left') {
    await this.input({ type: 'mouseDown', x: this.at[0], y: this.at[1], button, clickCount: 1 })
    this.held = button
  }

  async release() {
    await this.input({ type: 'mouseUp', x: this.at[0], y: this.at[1], button: this.held!, clickCount: 1 })
    this.held = null
  }

  async tap(at: Point, button: 'left' | 'right' = 'left') {
    await this.move(at)
    await this.press(button)
    await this.release()
  }

  async draw(...corners: Point[]) {
    await this.move(corners[0]!)
    await this.press()
    for (const to of corners.slice(1)) await this.move(to, 8)
    await this.release()
  }

  async type(words: string) {
    for (const keyCode of words) await this.input({ type: 'keyDown', keyCode }, { type: 'char', keyCode }, { type: 'keyUp', keyCode })
  }

  /** Chooses an item from the menu bar. */
  menu(action: string) {
    return this.app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0]!.webContents.send('app:menu', name), action)
  }

  openList() {
    return this.page.locator('.title-button').click()
  }

  async say(words: string) {
    await this.type(words)
    await this.page.keyboard.press('Enter')
  }

  /** Where each notebook is kept. */
  async folders() {
    const root = join(this.data, 'sessions')
    return (await readdir(root)).map((name) => join(root, name))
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
  desk: async ({}, use) => {
    const data = await mkdtemp(join(tmpdir(), 'inkshell-e2e-'))
    const desk = new Desk(data)
    await use(desk)
    await desk.app.close().catch(() => {})
    await rm(data, { recursive: true, force: true })
  }
})
export { expect }
