import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import electron from 'electron'
import { expect, test } from './desk'

test('the tutor can erase only explicitly selected ink and one undo restores it', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [700, 300])
  await desk.draw([600, 400], [700, 400])
  await desk.type('Erase ')
  await desk.draw([580, 270], [740, 270], [740, 330], [580, 330], [580, 272])
  await expect(desk.page.locator('.board-loop path')).toHaveAttribute('d', /^M/)
  await desk.say('selection')
  await expect(desk.page.locator('.message')).toContainText('Nothing erased')
  await desk.menu('select')
  await desk.tap([650, 300])
  await desk.say('Erase selection')
  await expect(desk.page.locator('.message').last()).toContainText('Selection erased')
  await expect.poll(async () => (await desk.savedInk()).map(e => e.y)).toEqual([400])
  await desk.menu('undo')
  await desk.app.close()
  expect((await desk.savedInk()).map(e => e.y)).toEqual([300, 400])
})

test('native groups fit the live viewport with bound line labels and report toolbar occlusion', async ({ desk }) => {
  await desk.launch()
  await desk.say('Draw fitted group')
  await expect(desk.page.locator('.message')).toContainText('Fitted true, under toolbar false')
  await desk.app.close()
  const elements = await desk.saved()
  expect(elements).toContainEqual(expect.objectContaining({ type: 'text', text: 'load', fontSize: 17 }))
  expect(elements).toContainEqual(expect.objectContaining({ type: 'text', text: 'voltage', fontSize: 13.6 }))
  expect(elements).toContainEqual(expect.objectContaining({
    type: 'arrow', endArrowhead: null, width: 170, points: [[expect.closeTo(0, -1), 0], [expect.closeTo(170, -1), 0]]
  }))
})

test('automatic highlight replacement clears the old object from persisted memory', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [720, 300])
  await desk.say('First')
  await expect(desk.page.locator('.message')).toContainText('What is')
  await desk.draw([400, 400], [490, 400])
  await desk.say('Second')
  await expect(desk.page.locator('.message').last()).toContainText('What is')
  const [folder] = await desk.folders()
  const ids = async () => {
    const { marks } = JSON.parse(await readFile(join(folder!, 'seen.json'), 'utf8'))
    return marks.filter((m: { kind: string }) => m.kind === 'highlight').map((m: { objectId: string }) => m.objectId)
  }
  await expect.poll(async () => (await desk.saved()).filter(e => e.customData?.inkshell?.kind === 'svg').length).toBe(2)
  await desk.app.close()
  const saved = await desk.saved()
  const highlights = saved.filter(e => e.customData?.inkshell?.kind === 'highlight')
  expect(highlights.length).toBeGreaterThan(0)
  expect(await ids()).toEqual([highlights[0]!.customData!.inkshell!.objectId])
})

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

test('the tutor can draw in a second notebook in the same process', async ({ desk }) => {
  await desk.launch()
  const [first] = await desk.folders()
  await desk.say('First question')
  await expect(desk.page.locator('.message')).toContainText('What is')
  await desk.menu('new-notebook')
  await expect(desk.page.locator('.message')).not.toContainText('What is')
  await desk.draw([600, 300], [720, 305])
  await desk.say('Draw axes')
  await expect(desk.page.locator('.message')).toContainText('I was given 1 image.')
  await desk.app.close()
  const second = (await desk.folders()).find((folder) => folder !== first)!
  const scene = JSON.parse(await readFile(join(second, 'scene.excalidraw'), 'utf8'))
  expect(scene.elements).toContainEqual(expect.objectContaining({
    customData: expect.objectContaining({ inkshell: expect.objectContaining({ kind: 'svg' }) })
  }))
})

test('a circle drawn while answering points at something and is never kept', async ({ desk }) => {
  await desk.launch()
  await desk.draw([600, 300], [720, 300])
  await desk.type('What about ')
  await desk.draw([580, 270], [740, 270], [740, 330], [580, 330], [580, 272])
  await expect(desk.page.locator('.board-loop path')).toHaveAttribute('d', /^M/)
  await desk.say('this?')
  await expect(desk.page.locator('.message')).toContainText('something circled')
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)
})

test('dictated words wait for Return, like typed ones', async ({ desk }) => {
  await desk.launch()
  await desk.page.keyboard.insertText('I think the sign is wrong.')
  await desk.page.waitForTimeout(3500)
  await expect(desk.page.getByLabel('Answer the tutor')).toHaveValue('I think the sign is wrong.')
  await expect(desk.page.locator('.message')).toHaveText('What are you working on?')
  await desk.page.keyboard.press('Enter')
  await expect(desk.page.locator('.message')).toContainText('What is')
})

test('Claude Code tutors when it is the one installed, and the next launch resumes its conversation', async ({ desk }) => {
  const claude = resolve('tests/e2e/fake-claude.mjs')
  await desk.launch('/nowhere/agy', claude)
  await desk.draw([600, 300], [720, 300])
  await desk.say('Is this right?')
  await expect(desk.page.locator('.message')).toContainText('Claude new. I was given 1 image. What is')
  await desk.app.close()
  expect((await desk.saved()).map((element) => element.customData?.inkshell?.kind)).toContain('highlight')

  await desk.launch('/nowhere/agy', claude)
  await desk.say('And now?')
  await expect(desk.page.locator('.message').last()).toContainText('Claude resumed')
})

test('without a tutor the card says so and the board still works', async ({ desk }) => {
  await desk.launch('/nowhere/agy')
  await expect(desk.page.locator('.note-command code')).toHaveText([/antigravity\.google/, /claude\.ai/])
  await desk.page.getByRole('button', { name: 'Copy the command for Claude Code' }).click()
  await expect(desk.page.getByText('Copied')).toBeVisible()
  await desk.type('Hello')
  await expect(desk.page.getByRole('button', { name: 'Send' })).toHaveAttribute('data-ready', 'false')
  await desk.draw([600, 300], [720, 300])
  await desk.app.close()
  expect(await desk.savedInk()).toHaveLength(1)
})

test('with both installed the student picks the tutor, once', async ({ desk }) => {
  const both = [resolve('tests/e2e/fake-agy.mjs'), resolve('tests/e2e/fake-claude.mjs')] as const
  await desk.launch(...both)
  await expect(desk.page.locator('.note')).toContainText('Which one')
  await desk.type('Hello')
  await expect(desk.page.getByRole('button', { name: 'Send' })).toHaveAttribute('data-ready', 'false')
  await desk.page.getByRole('button', { name: 'Claude Code' }).click()
  await expect(desk.page.locator('.note')).toHaveCount(0)
  await desk.page.keyboard.press('Enter')
  await expect(desk.page.locator('.message')).toContainText('Claude new')
  await desk.app.close()
  await desk.launch(...both)
  await expect(desk.page.locator('.message')).toContainText('Claude new')
  await expect(desk.page.locator('.note')).toHaveCount(0)
})

test('the built-in adapter for Claude Code runs on the app’s own Node.js', async () => {
  const child = spawn(electron as unknown as string, ['out/main/claude-adapter.js'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['pipe', 'pipe', 'ignore'] })
  child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{}}}\n')
  const [line] = await once(createInterface({ input: child.stdout }), 'line')
  expect(JSON.parse(line).result).toMatchObject({ protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true }, mcpCapabilities: { http: true } } })
  child.stdin.end()
  expect(await once(child, 'exit')).toEqual([0, null])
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
  await desk.menu('settings')
  await expect(desk.page.getByRole('button', { name: 'Crosshair' })).toHaveAttribute('aria-pressed', 'true')
})

test('the pointer says what the next press will do', async ({ desk }) => {
  await desk.launch()
  // What macOS is told to show. Pictures of our own come as 'custom'.
  await desk.app.evaluate(({ BrowserWindow }) => {
    const seen = globalThis as { pointer?: string }
    BrowserWindow.getAllWindows()[0]!.webContents.on('cursor-changed', (_event, type, image) => (seen.pointer = type === 'custom' ? image!.toDataURL() : type))
  })
  const pointerAt = async (x: number, y: number) => {
    await desk.move([x, y], 2)
    await desk.page.waitForTimeout(150)
    return desk.app.evaluate(() => (globalThis as { pointer?: string }).pointer)
  }
  // Off the board first, so that coming onto it is a change.
  expect(await pointerAt(150, 20)).toBe('pointer')
  await desk.draw([600, 300], [700, 305])
  const pen = await pointerAt(640, 500)
  await desk.press('right')
  const erasing = await pointerAt(660, 510)
  await desk.release()
  expect(erasing).not.toBe(pen)
  expect(await pointerAt(640, 500)).toBe(pen)

  await desk.menu('eraser')
  await expect(desk.page.locator('.board')).toHaveAttribute('data-tool', 'eraser')
  expect(await pointerAt(660, 510)).toBe(erasing)

  await desk.menu('select')
  await expect(desk.page.locator('.board')).toHaveAttribute('data-tool', 'select')
  expect(await pointerAt(640, 500)).toBe('crosshair')
  await desk.tap([650, 302])
  expect(await pointerAt(655, 303)).toBe('grab')
  await desk.press()
  expect(await pointerAt(680, 340)).toBe('grabbing')
})

test('the mock backend is not in the production build', async () => {
  const files = await readdir('out/renderer', { recursive: true })
  expect(files.filter((name) => name.endsWith('.html'))).toEqual(['index.html'])
  for (const name of files.filter((name) => name.endsWith('.js'))) {
    expect((await readFile(join('out/renderer', name), 'utf8')).includes('agy 1.2.0 is older'), name).toBe(false)
  }
})
