import { chmod, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './desk'

/** The student's work survives whatever happens around it. */

test('moving a selection is one undo step, and so is deleting it', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await desk.draw([600, 600], [700, 605])
  await desk.menu('select')
  await expect(desk.page.locator('.board')).toHaveAttribute('data-tool', 'select')
  await desk.page.mouse.click(650, 302)
  await desk.draw([650, 302], [750, 402])
  await desk.page.keyboard.press('Backspace')
  await desk.menu('undo')
  await desk.menu('undo')
  await desk.app.close()
  expect((await desk.savedInk()).map(({ x, y }) => [x, y])).toEqual([
    [600, 300],
    [600, 600]
  ])
})

test('drawings that arrive while the window is hidden are there afterwards', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [720, 305])
  await desk.say('Is this right?')
  await desk.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.hide())
  await desk.page.waitForTimeout(4000)
  await desk.app.close()
  const drawn = (await desk.saved()).filter((element) => element.customData?.inkshell)
  expect(drawn.length).toBeGreaterThan(1)
  for (const element of drawn) expect(element.opacity).toBe(100)
})

test('nothing is drawn for a turn the student stopped', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [720, 305])
  await desk.say('Is this right?')
  // The pen is down, so the tutor's marks wait for it.
  await desk.page.mouse.move(600, 500)
  await desk.page.mouse.down()
  await desk.page.mouse.move(700, 505, { steps: 5 })
  await desk.page.waitForTimeout(1000)
  await desk.page.keyboard.press('Escape')
  await desk.page.mouse.up()
  await desk.page.waitForTimeout(2000)
  await desk.app.close()
  expect((await desk.saved()).map((element) => element.type)).toEqual(['freedraw', 'freedraw'])
})

test('words are always in sight, whatever was covering the reply', async ({ desk }) => {
  await desk.launch()
  const box = desk.page.locator('.reply')
  const card = desk.page.locator('.tutor-card')
  const seen = async (words: string) => {
    await desk.page.keyboard.type(words)
    await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue(words)
    await expect(box).toHaveCSS('opacity', '1')
    await expect(card).toHaveCSS('opacity', '1')
    await desk.page.keyboard.press('Meta+a')
    await desk.page.keyboard.press('Backspace')
  }
  await desk.say('Is this right?')
  await expect(desk.page.locator('.message')).toContainText('What is', { timeout: 10_000 })
  await desk.page.keyboard.press('ArrowUp')
  await expect(desk.page.locator('.message')).toHaveAttribute('data-past', 'true')
  await seen('while looking back')

  await desk.openList()
  await expect(card).toHaveCSS('opacity', '0')
  await seen('with the notebooks open')
})

test('the side button on the card does not take the keyboard', async ({ desk }) => {
  await desk.launch()
  const { x, y } = (await desk.page.locator('.message p').boundingBox())!
  // The card steps aside at first, and holds still when it is followed.
  await desk.page.mouse.move(x + 20, y + 10)
  await expect(desk.page.locator('.tutor-card')).not.toHaveAttribute('data-slot', 'lt')
  await expect(desk.page.locator('.tutor-card')).toHaveAttribute('data-hidden', 'false')
  const now = (await desk.page.locator('.message p').boundingBox())!
  await desk.page.mouse.move(now.x + 20, now.y + 10)
  await expect(desk.page.locator('.tutor-card')).toHaveAttribute('data-solid', 'true')
  await desk.page.mouse.down({ button: 'right' })
  await desk.page.mouse.up({ button: 'right' })
  await desk.page.keyboard.type('still here')
  await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue('still here')
})

test('undo while renaming changes the name, not the board', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await desk.openList()
  await desk.page.getByRole('button', { name: 'Rename' }).click()
  await desk.page.keyboard.type('Algebra')
  await desk.menu('undo')
  await desk.page.keyboard.press('Escape')
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)
})

test('words left in one notebook are still there after visiting another', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await desk.page.keyboard.type('half a thought')
  await desk.menu('new-notebook')
  await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue('')
  await desk.openList()
  await desk.page.locator('.notebook-open').nth(1).click()
  await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue('half a thought')
})

test('strokes drawn while the next notebook opens are kept', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await desk.menu('new-notebook')
  for (let i = 0; i < 4; i++) await desk.draw([600, 350 + i * 30], [700, 350 + i * 30])
  await desk.page.waitForTimeout(500)
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(5)
})

test('looking at a notebook does not count as a change', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await desk.app.close()
  const [folder] = await desk.folders()
  const before = await stat(join(folder!, 'scene.excalidraw'))
  await desk.launch()
  await desk.page.waitForTimeout(2000)
  await desk.app.close()
  expect((await stat(join(folder!, 'scene.excalidraw'))).mtimeMs).toBe(before.mtimeMs)
})

test('says so when the board cannot be saved, and recovers', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await expect.poll(async () => (await desk.savedInk()).length, { timeout: 8000 }).toBe(1)
  const [folder] = await desk.folders()
  await chmod(folder!, 0o500)
  try {
    await desk.draw([600, 400], [700, 405])
    await expect(desk.page.locator('.message')).toContainText('can’t save', { timeout: 8000 })
  } finally {
    await chmod(folder!, 0o700)
  }
  await desk.page.getByRole('button', { name: 'Try again' }).click()
  await expect(desk.page.locator('.message')).not.toContainText('can’t save')
  expect(await desk.savedInk()).toHaveLength(2)
})
