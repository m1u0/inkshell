import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './desk'

test('a whole turn: write, ask, get an answer and marks on the board, and find it all after a restart', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [720, 300])
  await desk.draw([600, 340], [720, 345])
  await desk.say('Is this right?')
  await expect(desk.page.locator('.message')).toContainText('I was given 1 image. What is')

  await desk.app.close()
  const kinds = (await desk.saved()).map((element) => element.customData?.inkshell?.kind ?? element.type)
  expect(kinds.filter((kind) => kind === 'freedraw')).toHaveLength(2)
  expect(kinds).toContain('highlight')
  expect(kinds).toContain('svg')

  await desk.launch()
  await expect(desk.page.locator('.message')).toContainText('I was given 1 image.')
  await expect(desk.page.locator('.title-button')).toHaveText('Is this right')
})

test('a circle drawn while answering points at something and is never kept', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [720, 300])
  await desk.page.keyboard.type('What about ')
  await desk.draw([580, 270], [740, 270], [740, 330], [580, 330], [580, 272])
  await expect(desk.page.locator('.board-loop path')).toHaveAttribute('d', /^M/)
  await desk.say('this?')
  await expect(desk.page.locator('.message')).toContainText('something circled')
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)
})

test('dictated words send themselves, typed words wait', async ({ desk }) => {
  await desk.launch()
  await desk.page.keyboard.insertText('I think the sign is wrong.')
  await expect(desk.page.locator('.message')).toContainText('What is', { timeout: 10_000 })
  await desk.page.keyboard.type('I think')
  await desk.page.waitForTimeout(3500)
  await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue('I think')
})

test('without Antigravity the card says so and the board still works', async ({ desk }) => {
  await desk.launch('/nowhere/agy')
  await expect(desk.page.getByRole('button', { name: 'Get Antigravity' })).toBeVisible()
  await desk.draw([600, 300], [720, 300])
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)
})

test('the theme and the cursor take effect at once and are remembered', async ({ desk }) => {
  await desk.launch()
  const isDark = () => desk.page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const was = await isDark()
  await desk.menu('settings')
  await desk.page.getByRole('button', { name: was ? 'Light' : 'Dark' }).click()
  await desk.page.getByRole('button', { name: 'Crosshair' }).click()
  await expect.poll(isDark).toBe(!was)
  await desk.draw([600, 300], [700, 305])
  await expect(desk.page.locator('.settings-menu')).toBeHidden()
  await desk.app.close()

  await desk.launch()
  expect(await isDark()).toBe(!was)
  await expect(desk.page.locator('.board')).toHaveAttribute('data-cursor', 'crosshair')
})

test('the mock backend is not in the production build', async () => {
  const files = await readdir('out/renderer', { recursive: true })
  expect(files.filter((name) => name.endsWith('.html'))).toEqual(['index.html'])
  for (const name of files.filter((name) => name.endsWith('.js'))) {
    expect((await readFile(join('out/renderer', name), 'utf8')).includes('agy 1.2.0 is older'), name).toBe(false)
  }
})
