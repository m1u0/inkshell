import { chmod, readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, test } from './desk'

/** The student's work survives whatever happens around it. */

test('toolbar undo and redo restore ink without editing the reply', async ({ desk }) => {
  await desk.launch()
  const undo = desk.page.getByRole('button', { name: 'Undo', exact: true })
  const redo = desk.page.getByRole('button', { name: 'Redo', exact: true })
  await expect(undo).toBeDisabled()
  await expect(redo).toBeDisabled()
  await desk.draw([600, 300], [700, 305])
  await desk.type('why')
  await undo.click()
  await expect(undo).toBeDisabled()
  await expect(redo).toBeEnabled()
  await redo.click()
  await expect(redo).toBeDisabled()
  await expect(undo).toBeEnabled()
  await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue('why')
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)
})

test('Pan moves the paper without adding ink or consuming a redo', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await desk.menu('undo')
  const pan = desk.page.getByRole('button', { name: 'Pan', exact: true })
  await pan.click()
  await expect(pan).toHaveAttribute('aria-pressed', 'true')
  await desk.draw([600, 400], [600, 250])
  await pan.click()
  await expect(desk.page.getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await desk.page.getByRole('button', { name: 'Redo', exact: true }).click()
  await desk.draw([600, 300], [700, 305])
  await desk.app.close()
  expect((await desk.savedInk()).map((stroke) => stroke.y)).toEqual([300, 450])
})

test('moving a selection is one undo step, and so is deleting it', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await desk.draw([600, 600], [700, 605])
  await desk.menu('select')
  await expect(desk.page.locator('.board')).toHaveAttribute('data-tool', 'select')
  await desk.tap([650, 302])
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
  await desk.move([600, 500])
  await desk.press()
  await desk.move([700, 505], 5)
  await desk.page.waitForTimeout(1000)
  await desk.page.keyboard.press('Escape')
  await desk.release()
  await desk.page.waitForTimeout(2000)
  await desk.app.close()
  expect((await desk.saved()).map((element) => element.type)).toEqual(['freedraw', 'freedraw'])
})

test('words are always in sight, whatever was covering the reply', async ({ desk }) => {
  await desk.launch()
  const box = desk.page.locator('.reply')
  const card = desk.page.locator('.tutor-card')
  const seen = async (words: string) => {
    await desk.type(words)
    await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue(words)
    await expect(box).toHaveCSS('opacity', '1')
    await expect(card).toHaveCSS('opacity', '1')
    await desk.page.keyboard.press('Meta+a')
    await desk.page.keyboard.press('Backspace')
  }
  await desk.say('Is this right?')
  await expect(desk.page.locator('.message')).toContainText('What is', { timeout: 10_000 })
  await desk.page.keyboard.press('ArrowUp')
  await seen('while looking back')

  await desk.openList()
  await expect(card).toHaveCSS('opacity', '0')
  await seen('with the notebooks open')
})

test('typing works right after erasing, and goes on where it was', async ({ desk }) => {
  await desk.launch()
  const box = desk.page.getByLabel('Answer the tutor')
  await desk.draw([600, 300], [700, 305])
  await desk.draw([600, 400], [700, 405])
  await desk.type('Isright')
  for (let i = 0; i < 5; i++) await desk.page.keyboard.press('ArrowLeft')
  await desk.menu('eraser')
  await expect(desk.page.locator('.board')).toHaveAttribute('data-tool', 'eraser')
  await desk.draw([650, 280], [650, 320])
  await desk.type(' this ')
  await expect(box).toHaveValue('Is this right')
  await desk.tap([650, 402])
  await desk.type('one ')
  await expect(box).toHaveValue('Is this one right')
})

test('the side button on the card does not take the keyboard', async ({ desk }) => {
  await desk.launch()
  const { x, y } = (await desk.page.locator('.message p').boundingBox())!
  await desk.move([x + 20, y + 10])
  await desk.press('right')
  await desk.release()
  await desk.type('still here')
  await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue('still here')
})

test('undo while renaming changes the name, not the board', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await desk.openList()
  await desk.page.getByRole('button', { name: 'Rename' }).click()
  await desk.type('Algebra')
  await desk.menu('undo')
  await desk.page.keyboard.press('Escape')
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)
})

test('words left in one notebook are still there after visiting another', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await desk.type('half a thought')
  await desk.menu('new-notebook')
  await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue('')
  await desk.openList()
  await desk.page.locator('.notebook-open').nth(1).click()
  await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue('half a thought')
})

test('a deleted notebook can come back until the app quits, and then nothing of it stays', async ({ desk }) => {
  await desk.launch('/nowhere/agy', resolve('tests/e2e/fake-claude.mjs'))
  // The tests must not fill the real Trash.
  await desk.app.evaluate(({ shell }, root) => {
    const { mkdirSync, renameSync } = process.getBuiltinModule('node:fs')
    mkdirSync(root + '/trash')
    shell.trashItem = async (path) => renameSync(path, root + '/trash/' + path.split('/').at(-1))
  }, desk.data)
  const kept = (folder: string) => readdir(join(desk.data, folder))
  await desk.draw([600, 300], [700, 305])
  await desk.say('Is this right?')
  await expect(desk.page.locator('.message')).toContainText('What is', { timeout: 10_000 })
  const [id] = await kept('sessions')

  await desk.openList()
  await desk.page.getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => kept('removed')).toEqual([id])
  await desk.page.locator('.notebook-deleted').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => kept('removed')).toEqual([])
  await expect(desk.page.locator('.message')).toContainText('What is')
  expect(await kept('conversations')).toEqual(['fake-1'])

  await desk.page.getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => kept('removed')).toEqual([id])
  await desk.app.close()
  expect(await kept('trash')).toEqual([id])
  expect(await kept('removed')).toEqual([])
  expect(await kept('sessions')).not.toContain(id)
  expect(await kept('conversations')).toEqual([])
})

test('strokes drawn while the next notebook opens are kept', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  await desk.menu('new-notebook')
  for (let i = 0; i < 4; i++) await desk.draw([600, 350 + i * 30], [700, 350 + i * 30])
  await desk.page.waitForTimeout(500)
  // The new notebook has the pen in hand, even if Excalidraw took long to load.
  await desk.draw([600, 500], [700, 500])
  await desk.app.close()
  const ink = await desk.savedInk()
  expect(ink.some((stroke) => stroke.y === 500)).toBe(true)
  // A pen that comes down in the few milliseconds between the two boards has nothing to write on.
  expect(ink.length).toBeGreaterThanOrEqual(5)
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

test('a file dropped on the board changes nothing', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 305])
  for (const [name, text] of [['other.excalidraw', '{"type":"excalidraw","version":2,"elements":[],"appState":{}}'], ['notes.txt', 'hello']])
    await desk.page.locator('.excalidraw canvas.interactive').evaluate(
      (canvas, [name, text]) => {
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File([text!], name!))
        canvas.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
      },
      [name, text]
    )
  await desk.draw([600, 400], [700, 405])
  await expect.poll(async () => (await desk.savedInk()).length, { timeout: 8000 }).toBe(2)
  await expect(desk.page.locator('.excalidraw-modal-container')).toHaveCount(0)
})
