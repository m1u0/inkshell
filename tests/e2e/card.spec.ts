import { type Desk, expect, test } from './desk'

/** The tutor's card stays where the student puts it, and expands into the whole conversation. */

const card = async (desk: Desk) => (await desk.page.locator('.tutor-card').boundingBox())!

/** Three questions and answers. */
async function talk(desk: Desk) {
  for (const words of ['The first question', 'The second question', 'The third question']) {
    await desk.say(words)
    const answer = desk.page.locator('.turn', { hasText: words }).locator('+ .turn')
    await expect(answer).toContainText('What is', { timeout: 10_000 })
    // Its last word is out, so the next question can be sent.
    await expect(answer).toContainText('?')
  }
}

test('never moves by itself, and stays where it was put', async ({ desk }) => {
  await desk.launch()
  const start = await card(desk)
  await desk.draw([600, 60], [500, 70], [380, 62])
  await desk.move([100, 60])
  await desk.page.waitForTimeout(500)
  await expect.poll(() => card(desk)).toEqual(start)

  await desk.draw([100, 65], [500, 265])
  const there = await card(desk)
  expect(there).toEqual({ ...start, x: start.x + 400, y: start.y + 200 })
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)

  await desk.launch()
  await expect.poll(() => card(desk)).toEqual(there)
})

test('is remembered where it was let go, however quickly', async ({ desk }) => {
  await desk.launch()
  const start = await card(desk)
  // All at once, with nothing drawn in between.
  await desk.app.evaluate(({ BrowserWindow }) => {
    const [x, y] = [100, 65]
    const { webContents } = BrowserWindow.getAllWindows()[0]!
    webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
    for (const by of [50, 150, 300]) webContents.sendInputEvent({ type: 'mouseMove', x: x + by, y: y + by, button: 'left', modifiers: ['leftbuttondown'] })
    webContents.sendInputEvent({ type: 'mouseUp', x: x + 300, y: y + 300, button: 'left', clickCount: 1 })
  })
  await expect.poll(() => card(desk)).toEqual({ ...start, x: start.x + 300, y: start.y + 300 })
  await desk.app.close()
  await desk.launch()
  await expect.poll(() => card(desk)).toEqual({ ...start, x: start.x + 300, y: start.y + 300 })
})

test('shows only the last message until it is expanded', async ({ desk }) => {
  await desk.launch()
  await talk(desk)
  const rest = await card(desk)
  const turns = desk.page.locator('.turn').filter({ visible: true })
  await desk.page.mouse.move(rest.x + 50, rest.y + 20)
  await desk.page.mouse.wheel(0, -4000)
  await desk.page.keyboard.press('ArrowUp')
  await desk.page.waitForTimeout(300)
  await expect(turns).toHaveCount(1)
  expect(await card(desk)).toEqual(rest)

  await desk.menu('conversation')
  await expect(turns).toHaveCount(7)
  await desk.page.keyboard.press('Escape')
  await expect(turns).toHaveCount(1)
})

test('expands into a page with the whole conversation, and goes back where it was', async ({ desk }) => {
  await desk.launch()
  await talk(desk)
  const rest = await card(desk)
  const settled = async () => {
    await desk.page.waitForFunction(() => !document.querySelector('.tutor-card')!.getAnimations().length)
    return card(desk)
  }
  await desk.menu('conversation')
  expect((await settled()).width).toBe(620)
  await expect(desk.page.locator('.said', { hasText: 'The first question' })).toBeInViewport()

  // It is a place to talk as well.
  await desk.say('The fourth question')
  await expect(desk.page.locator('.said', { hasText: 'The fourth question' })).toBeInViewport()
  await desk.page.keyboard.press('Escape')
  expect(await settled()).toMatchObject({ x: rest.x, y: rest.y, width: rest.width })

  await desk.move([rest.x + 60, rest.y + 20])
  await desk.page.getByRole('button', { name: 'Expand conversation' }).click()
  expect((await settled()).width).toBe(620)
  // The same button, in the same place beside the page, goes back.
  const page = await card(desk)
  await desk.move([page.x + page.width - 20, page.y + 20])
  const back = desk.page.getByRole('button', { name: 'Back to the board' })
  await expect(back).toHaveCSS('opacity', '1')
  expect((await back.boundingBox())!.x).toBeGreaterThan(page.x + page.width)
  await back.click()
  expect((await settled()).width).toBe(rest.width)
  await desk.menu('conversation')
  await settled()
  // A press beside the page goes back, and is not a stroke.
  await desk.tap([60, 600])
  expect((await settled()).width).toBe(rest.width)
  await desk.menu('conversation')
  await desk.menu('eraser')
  expect((await settled()).width).toBe(rest.width)
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(0)
})

test('the last message glides between the card and the page, also when turned around on the way', async ({ desk }) => {
  await desk.launch()
  await talk(desk)
  /** Where the words are after every frame, while the button is pressed once, or again after some frames. */
  const follow = (again: number) =>
    desk.page.evaluate(async (again) => {
      const words = document.querySelector('.turn[data-last="true"] p')!
      const button = () => document.querySelector<HTMLElement>('.card-toggle')!
      const path: [number, number][] = []
      const look = () => {
        const { x, y } = words.getBoundingClientRect()
        path.push([x, y])
      }
      look()
      button().click()
      look()
      for (let i = 1; i < 60; i++) {
        await new Promise(requestAnimationFrame)
        if (i === again) {
          look()
          button().click()
        }
        look()
      }
      return path
    }, again)
  for (const again of [0, 0, 6]) {
    const path = await follow(again)
    const apart = (a: number, b: number) => Math.hypot(path.at(a)![0] - path.at(b)![0], path.at(a)![1] - path.at(b)![1])
    // A press itself moves nothing.
    expect(apart(0, 1)).toBeLessThan(1)
    if (again) {
      expect(apart(again, 0)).toBeGreaterThan(10)
      expect(apart(again + 1, again + 2)).toBeLessThan(1)
      expect(apart(0, -1)).toBeLessThan(1)
    } else {
      // Straight there, never back or past it.
      expect(apart(0, -1)).toBeGreaterThan(100)
      for (let i = 1; i < path.length; i++) expect(apart(i, -1)).toBeLessThan(apart(i - 1, -1) + 1)
    }
  }
})

test('can be seen through while a stroke runs under it', async ({ desk }) => {
  await desk.launch()
  const tutor = desk.page.locator('.tutor-card')
  await desk.move([600, 65])
  await desk.press()
  await desk.move([200, 65], 8)
  await expect(tutor).toHaveCSS('opacity', '0.12')
  await desk.release()
  await expect(tutor).toHaveCSS('opacity', '1')
})

test('a double click opens the page and closes it, but not in the reply', async ({ desk }) => {
  await desk.launch()
  const { x, y, width } = await card(desk)
  const isPage = async () => (await card(desk)).width > width
  await desk.page.mouse.dblclick(x + 60, y + 25)
  await expect.poll(isPage).toBe(true)
  await desk.page.waitForTimeout(500)
  await desk.type('Some words')
  await desk.page.getByLabel('Answer the tutor').dblclick()
  await desk.page.waitForTimeout(500)
  expect(await isPage()).toBe(true)
  await desk.page.mouse.dblclick(700, 400)
  await expect.poll(isPage).toBe(false)
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(0)
})

test('one button sends and stops, on the page and on the card', async ({ desk }) => {
  await desk.launch()
  await desk.menu('conversation')
  const send = desk.page.getByRole('button', { name: 'Send' })
  await expect(send).toHaveAttribute('aria-disabled', 'true')
  await desk.type('A typed question')
  await expect(send).toHaveAttribute('aria-disabled', 'false')
  await send.click()
  await expect(desk.page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await desk.page.getByRole('button', { name: 'Stop' }).click()
  await expect(send).toBeVisible()

  await desk.menu('conversation')
  await expect(send).toHaveAttribute('aria-disabled', 'true')
  await expect(desk.page.getByPlaceholder('Talk or draw')).toBeVisible()
  // The page has closed, and the board can be drawn on again.
  await expect.poll(async () => (await card(desk)).width).toBe(340)
  // New ink is enough to send. It needs no words.
  await desk.draw([600, 300], [720, 300])
  await expect(send).toHaveAttribute('data-ready', 'true')
  await expect(desk.page.getByPlaceholder('Talk or send')).toBeVisible()
  await send.click()
  await expect(desk.page.locator('.message')).toContainText('Checked 1 images')
  await expect(send).toHaveAttribute('data-ready', 'false')
  await desk.page.keyboard.insertText('some words that were spoken')
  await expect(send).toHaveAttribute('aria-disabled', 'false')
  await send.click()
  await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue('')
  await expect(desk.page.locator('.message')).toContainText('What is')
})

test('its button comes when the pointer is near, and leaves the board around it to the pen', async ({ desk }) => {
  await desk.launch()
  const { x, y, width, height } = await card(desk)
  const button = desk.page.locator('.card-toggle')
  await expect(button).toHaveCSS('opacity', '0')
  const below: [number, number] = [x + width / 2, y + height + 40]
  await desk.move(below)
  await expect(button).toHaveCSS('opacity', '1')
  await desk.move([x + width + 90, y + height + 10])
  await expect(button).toHaveCSS('opacity', '1')
  await desk.move([700, 500])
  await expect(button).toHaveCSS('opacity', '0')

  // Writing beside the card writes, and the button waits until the pen has been elsewhere or on the card.
  await desk.draw(below, [below[0] + 60, below[1]])
  await desk.move([below[0] + 20, below[1] + 5])
  await desk.page.waitForTimeout(250)
  await expect(button).toHaveCSS('opacity', '0')
  await desk.move([x + 40, y + 20])
  await expect(button).toHaveCSS('opacity', '1')
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)
})

/** Follows the card's box in every frame until it is told to stop. */
async function film(desk: Desk) {
  await desk.page.evaluate(() => {
    const film = ((window as any).film = { on: true, frames: [] as { left: number; right: number; bottom: number; width: number; height: number }[] })
    const look = () => {
      const { left, right, bottom, width, height } = document.querySelector('.tutor-card')!.getBoundingClientRect()
      film.frames.push({ left, right, bottom, width, height })
      if (film.on) requestAnimationFrame(look)
    }
    look()
  })
  return () =>
    desk.page.evaluate(() => {
      const { film } = window as any
      film.on = false
      return film.frames as { left: number; right: number; bottom: number; width: number; height: number }[]
    })
}
const glides = (desk: Desk) => desk.page.waitForFunction(() => document.querySelector('.tutor-card')!.getAnimations().length > 0, null, { polling: 'raf' })
const lies = (desk: Desk) => desk.page.waitForFunction(() => !document.querySelector('.tutor-card')!.getAnimations().length)
const answered = async (desk: Desk) => {
  await expect(desk.page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await expect(desk.page.getByRole('button', { name: 'Send' })).toBeVisible({ timeout: 20_000 })
  await lies(desk)
}

test('widens once for a long reply, against its edges, and goes back for a short one', async ({ desk }) => {
  await desk.launch()
  // Into the bottom right corner.
  await desk.draw([100, 65], [2000, 1500])
  const start = await card(desk)
  expect(start.width).toBe(340)
  let stop = await film(desk)
  await desk.say('At length')
  await answered(desk)
  const grown = await stop()
  expect(grown.at(-1)!.width).toBe(440)
  // It glides, one way, and what it rests against does not move.
  expect(new Set(grown.map(({ width }) => Math.round(width))).size).toBeGreaterThan(5)
  const from = grown.findIndex(({ width }) => width > 341)
  for (let i = 1; i < grown.length; i++) {
    expect(grown[i]!.width).toBeGreaterThan(grown[i - 1]!.width - 0.1)
    if (i >= from) expect(grown[i]!.height).toBeGreaterThan(grown[i - 1]!.height - 0.1)
    expect(grown[i]!.right).toBeCloseTo(start.x + start.width, 0)
    expect(grown[i]!.bottom).toBeCloseTo(start.y + start.height, 0)
  }

  // A long draft makes it taller, never wider.
  await desk.page.keyboard.insertText('Many words that were spoken without a pause. '.repeat(12))
  expect((await card(desk)).width).toBe(440)
  await desk.page.getByLabel('Answer the tutor').fill('')
  stop = await film(desk)
  await desk.say('Which problem')
  await answered(desk)
  const back = await stop()
  expect(back.at(-1)!.width).toBe(340)
  for (let i = 1; i < back.length; i++) {
    expect(back[i]!.width).toBeLessThan(back[i - 1]!.width + 0.1)
    expect(back[i]!.right).toBeCloseTo(start.x + start.width, 0)
  }
})

test('expands and moves smoothly while it widens', async ({ desk }) => {
  await desk.launch()
  await desk.say('At length')
  await glides(desk)
  // Pressed on the way, nothing jumps.
  const [before, after] = await desk.page.evaluate(() => {
    const look = () => document.querySelector('.tutor-card')!.getBoundingClientRect().toJSON() as DOMRect
    const seen = look()
    document.querySelector<HTMLElement>('.card-toggle')!.click()
    return [seen, look()]
  })
  expect(before.width).toBeLessThan(440)
  for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(after[side] - before[side])).toBeLessThan(1)
  await answered(desk)
  expect((await card(desk)).width).toBe(620)
  await desk.menu('conversation')
  await lies(desk)
  expect(await card(desk)).toMatchObject({ x: 14, y: 42, width: 440 })

  // Held by the pointer, it stays in the hand.
  await desk.say('Which problem')
  await answered(desk)
  await desk.say('At length')
  await desk.move([100, 65])
  await desk.press()
  await desk.move([140, 105], 4)
  await glides(desk)
  await desk.move([180, 145], 4)
  expect(await card(desk)).toMatchObject({ x: 94, y: 122 })
  await desk.release()
  await answered(desk)
  expect(await card(desk)).toMatchObject({ x: 94, y: 122, width: 440 })
})

test('is not wider in a small window, and opens at the width of its last message', async ({ desk }) => {
  await desk.launch()
  await desk.say('At length')
  await answered(desk)
  await desk.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(720, 480))
  await expect.poll(async () => (await card(desk)).width).toBe(340)
  const { x, y, height } = await card(desk)
  expect([x, y]).toEqual([14, 42])
  expect(y + height).toBeLessThanOrEqual(480)
  await desk.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1280, 800))
  await desk.app.close()
  await desk.launch()
  await expect.poll(() => card(desk)).toMatchObject({ x: 14, y: 42, width: 440 })
})
