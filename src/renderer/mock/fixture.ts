import type { CanvasCommand, Message, Notebook, Point } from '../../shared/types'
import data from './board.json'

/** The notebooks from the design, as real strokes, with replies of a realistic length. */

const DAY = 86_400_000
const ink = data.ink as unknown as Record<string, Point[][]>
let serial = 0

function stroke(points: Point[], strokeWidth = 0.667) {
  const [x, y] = points[0]!
  const local = points.map(([px, py]) => [px - x, py - y])
  const xs = local.map((p) => p[0]!)
  const ys = local.map((p) => p[1]!)
  serial++
  return {
    id: `stroke-${serial}`, type: 'freedraw', x, y, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), angle: 0,
    strokeColor: '#1e222b', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth, strokeStyle: 'solid', roughness: 0, opacity: 100,
    groupIds: [], frameId: null, index: null, roundness: null, seed: serial, version: 1, versionNonce: serial, isDeleted: false, boundElements: null,
    updated: 1, link: null, locked: false, points: local, pressures: [], simulatePressure: true, lastCommittedPoint: local.at(-1)
  }
}

const circuit = {
  ...stroke([[510, 80], [1005, 320]]), id: 'circuit', type: 'image', x: 510, y: 80, width: 495, height: 240, fileId: 'circuit', status: 'saved', scale: [1, 1], crop: null,
  customData: { inkshell: { author: 'tutor', objectId: 'obj_rc', kind: 'svg', turnId: 'old', label: 'RC low-pass circuit', source: null, createdAt: 0 } }
}

const say = (prefix: string, ...texts: [Message['author'], string][]): Message[] =>
  texts.map(([author, text], i) => ({ id: `${prefix}-${i}`, author, text, createdAt: 0 }))

function book(prefix: string, title: string, age: number, strokes: Point[][], messages: Message[], view: string, extra: object[] = []): Notebook {
  const path = strokes.map((points) => `M${points.map((p) => p.join(' ')).join('L')}`).join('')
  return {
    id: crypto.randomUUID(), title, named: true, createdAt: Date.now() - age, updatedAt: Date.now() - age,
    preview: { viewBox: view, path },
    scene: JSON.stringify({
      type: 'excalidraw', version: 2, source: 'inkshell', appState: {},
      elements: [...extra, ...strokes.map((points) => stroke(points))] as never,
      files: { circuit: { id: 'circuit', mimeType: 'image/svg+xml', dataURL: `data:image/svg+xml;base64,${btoa(data.circuit)}`, created: 0 } }
    }),
    scroll: { x: 0, y: 0 }, messages, activeTurn: null
  }
}

export const notebooks = (): Notebook[] => [
  book('rc', 'RC low-pass transfer function', 120_000, [...ink.scratch!, ...ink.rc!], say('rc',
    ['tutor', 'Find $V_{\\text{out}}(s)/V_{\\text{in}}(s)$ for this circuit. Start with KVL around the loop.'],
    ['student', 'I get one over sRC minus one.'],
    ['tutor', 'Your loop equation is sound, and so is taking the output across the capacitor. But your result has a pole at $s = +1/RC$, which says something about how the circuit behaves on its own.\n\nIf $V_{\\text{in}}$ steps to 1 V, what does $v_{\\text{out}}(t)$ do as $t \\to \\infty$, and does that fit a resistor and a capacitor?']
  ), '535 342 343 245', [circuit]),
  book('long', 'Block on a rough incline', DAY, ink.incline!, say('long', ['tutor', LONG]), '541 424 336 240'),
  book('eig', 'Eigenvalues of a 2×2 matrix', 3 * DAY, ink.eig!, say('eig', ['tutor', '$\\lambda = 2, 5$ is right. Before you look for the eigenvectors, what should $(A - 2I)v = 0$ tell you about the two rows of $A - 2I$?']), '539 339 427 305'),
  book('four', 'Fourier series, square wave', 13 * DAY, ink.four!, say('four', ['tutor', 'Every even $b_n$ vanishes. Can you see that from the drawing, without the integral?']), '541 392 392 280')
]

const LONG =
  'You used $f = \\mu N$ with $N = mg\\cos\\theta$, and that is the right normal force, because the block does not leave the surface and nothing else pushes along that direction.\n\nThe step I want to look at is the next one. You wrote $ma = mg\\sin\\theta - f$ for a block that is already moving, but the problem says it starts from rest. Friction at rest is not always $\\mu N$. It is only as large as it needs to be, up to $\\mu_s N$, so the equation you wrote assumes something you have not shown yet.\n\nThink about the two cases separately. When the slope is gentle, the block sits still and friction exactly balances the pull of gravity along the incline. When it is steep, friction runs out and the block starts to slide.\n\nAt which angle does the first case turn into the second, and what does your equation give for $a$ just below it?'

type Reply = { text: string; draw: CanvasCommand[] }

export const REPLIES: Reply[] = [
  {
    text: 'Exactly, a resistor only burns energy and a capacitor only gives back what it stored, so nothing here can grow without limit. That means the pole has to sit on the other side.\n\nLook at the term I marked on line 2. What happened to its sign when you moved it across the equals sign?',
    draw: [
      { type: 'highlight', objectId: 'obj_mark1', target: { x: 701, y: 474, width: 90, height: 98 }, style: 'circle', label: 'sign on line 2' },
      { type: 'insert-svg', objectId: 'obj_splane', kind: 'svg', label: 's-plane', source: '', width: 360, height: 300, placement: 'right_of_work',
        svg: '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="300" viewBox="0 0 360 300"><g fill="none" stroke="#1E222B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M0 150H356M180 6V296M350 145l7 5-7 5M175 12l5-7 5 7M100 145v10M260 145v10"/></g><g fill="#1E222B" font-family="Times New Roman, serif" font-style="italic" font-size="18"><text x="338" y="136">σ</text><text x="192" y="18">jω</text></g></svg>' }
    ]
  },
  { text: 'Try it. Change that sign on line 2, carry it down through the algebra, and see where the pole lands. Then tell me what $v_{\\text{out}}(t)$ does after a step.', draw: [{ type: 'remove', objectId: 'obj_mark1' }] },
  { text: 'Where on the board does that come from? Circle it for me, and say what each side of it stands for.', draw: [] }
]
