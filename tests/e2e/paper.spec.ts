import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test, expect, type Desk } from './desk'

async function saved(desk: Desk, name: string) {
  return JSON.parse(await readFile(join((await desk.folders())[0]!, name), 'utf8'))
}

test('a mixed problem is one vector, one undo, and remains exact after restart', async ({ desk }) => {
  await desk.launch()
  await desk.say('Set problem')
  const page = desk.page
  await expect(page.locator('.turn[data-last=true]')).toContainText('time constants')
  await expect.poll(async () => (await desk.saved()).length).toBe(1)
  const scene = await saved(desk, 'scene.excalidraw')
  const [element] = scene.elements
  expect(element.customData.inkshell).toMatchObject({ role: 'problem', source: expect.stringContaining('25\\,\\mu') })
  const vector = Buffer.from(scene.files[element.fileId].dataURL.split(',')[1], 'base64').toString()
  expect(vector).toContain('<text')
  expect(vector).toContain('<path')
  expect(vector).toContain('340 142')
  expect(vector).not.toContain('foreignObject')
  await desk.menu('undo')
  await expect.poll(async () => (await desk.saved()).length).toBe(0)
  await desk.menu('redo')
  await expect.poll(async () => (await desk.saved()).length).toBe(1)
  await desk.app.close()

  await desk.launch()
  await desk.draw([620, 500], [690, 505])
  const check = desk.page.getByRole('button', { name: 'Check my work' })
  await expect(check).toBeVisible()
  await check.click()
  await expect(desk.page.locator('.turn[data-last=true]')).toContainText('with exact givens')
  await expect(check).toHaveCount(0)
  await expect(desk.page.getByLabel('Answer the tutor')).toBeFocused()
  await desk.app.close()
  const messages = await saved(desk, 'messages.json')
  expect(messages[1].problems).toEqual([element.customData.inkshell.objectId])
  expect(messages[2].text).toBe('')
})

test('empty Enter requires new ink or pointing and never names the notebook', async ({ desk }) => {
  await desk.launch()
  const page = desk.page
  const enter = () => page.keyboard.press('Enter')
  const last = page.locator('.turn[data-last=true]')
  await enter()
  await expect(last).toHaveText('What are you working on?')
  await desk.draw([600, 300], [720, 300])
  await enter()
  await expect(last).toHaveText('Checked 1 images.')
  await expect(page.locator('.title-button')).toHaveText('New notebook')
  await enter()
  await desk.draw([580, 270], [740, 270], [740, 330], [580, 330], [580, 272])
  await enter()
  await expect(last).toHaveText('Checked 1 images and a loop.')
  expect(await saved(desk, 'messages.json')).toHaveLength(4)
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)
  await desk.launch()
  await expect(desk.page.getByRole('button', { name: 'Check my work' })).toHaveCount(0)
})

test('offscreen problems wait for a tap and history jumps back to the original problem', async ({ desk }) => {
  await desk.launch()
  const page = desk.page
  await desk.say('Set problem')
  await expect(page.locator('.turn[data-last=true]')).toContainText('time constants')
  await desk.menu('zoom-in')
  await desk.menu('zoom-in')
  const [width, height] = await page.evaluate(() => [innerWidth, innerHeight] as const)
  await desk.draw([20, 200], [width / 2, height - 10], [width - 20, 250])
  await desk.say('Next problem')
  await expect(page.locator('.turn[data-last=true]')).toContainText('What factors')
  const jump = page.getByRole('button', { name: 'Second exercise ↓' })
  await expect(jump).toBeVisible()
  await jump.click()
  await expect(jump).toBeHidden()
  await desk.menu('conversation')
  await page.getByRole('button', { name: 'RC discharge ↗' }).click()
  await expect(page.locator('.desk')).toHaveAttribute('data-expanded', 'false')
  await desk.app.close()
  await desk.launch()
  await desk.say('Which problem')
  await expect(desk.page.locator('.turn[data-last=true]')).toContainText('Now solving RC discharge')
})

test('standalone display math uses natural MathJax dimensions without a prose column', async ({ desk }) => {
  await desk.launch()
  await desk.say('Equation')
  await expect(desk.page.locator('.turn[data-last=true]')).toHaveText('Equation ready')
  await desk.app.close()
  const [formula] = (await saved(desk, 'scene.excalidraw')).elements
  expect(formula.customData.inkshell.kind).toBe('math')
  expect(formula.height).toBeGreaterThan(40)
  expect(formula.width).toBeLessThan(200)
})

test('undoing a draft deletion restores words without sending them or undoing the board', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [720, 300])
  const box = desk.page.getByLabel('Answer the tutor')
  const draft = 'x equals two plus three'
  await desk.type(draft)
  await box.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(13, el.value.length))
  await desk.page.keyboard.press('Backspace')
  await desk.menu('undo')
  await expect(box).toHaveValue(draft)
  expect(await desk.page.locator('.send-ring').count()).toBe(0)
  await box.selectText()
  await desk.page.keyboard.press('Backspace')
  await expect(box).toHaveValue('')
  await desk.menu('undo')
  await expect(box).toHaveValue(draft)
  expect(await desk.page.locator('.send-ring').count()).toBe(0)
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)
})

test('a silent loop on a phrase in a problem sends a close-up and leaves the page clean', async ({ desk }) => {
  await desk.launch()
  await desk.say('Set problem')
  const page = desk.page
  const last = page.locator('.turn[data-last=true]')
  await expect(last).toContainText('time constants')
  await expect.poll(async () => (await desk.saved()).length).toBe(1)
  const [problem] = await desk.saved()
  const x = Math.round(problem!.x) + 42
  const y = Math.round(problem!.y) + 39
  await desk.draw([x, y], [x + 90, y], [x + 90, y + 32], [x, y + 32], [x, y + 2])
  await page.getByRole('button', { name: 'Check my work' }).click()
  await expect(last).toContainText('with exact givens and a loop')
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(0)
})
