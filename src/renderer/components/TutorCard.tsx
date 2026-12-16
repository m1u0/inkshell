import { type ReactNode, type RefObject, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import type { Rect } from '../../shared/types'
import { distanceTo, grow, overlaps } from '../canvas/geometry'
import type { Reply } from '../input/reply'
import { amount, token } from '../styles/tokens'
import type { Menu } from './TopRow'
import { awayFrom, type Frame, nearestSlot, type Slot, slotRect, stepAside } from './card-position'

export interface CardHandle {
  /** Where the card is in the window right now. */
  rect(): Rect | null
  /** The tutor marked this part of the window. If the card is on it, the card steps aside. */
  uncover(area: Rect): void
}

interface Props {
  handle: RefObject<CardHandle | null>
  box: RefObject<HTMLTextAreaElement | null>
  /** Changes whenever a different message is shown, so a long one starts at its top. */
  messageKey: string
  isPast: boolean
  reply: Reply
  /** The card has a button, so it must hold still to be pressed. */
  hasAction: boolean
  isInking: boolean
  /** A menu is open: the card neither moves nor covers it. */
  menu: Menu
  /** Looks at the board once, and answers how much is drawn under any part of the window. */
  crowd(): (area: Rect) => number
  onBack(by: number): void
  isOldest: boolean
  onForget(): void
  children: ReactNode
}

const frame = (): Frame => ({
  width: innerWidth,
  height: innerHeight,
  cardWidth: amount('--card-width'),
  edge: amount('--edge'),
  rowBottom: amount('--row-bottom')
})

/**
 * One message and the reply under it. It steps aside when the pen comes near,
 * and never moves on its own. Followed straight away, it holds still and can be dragged.
 */
export function TutorCard(props: Props) {
  const { handle, box, messageKey, isPast, reply, hasAction, isInking, menu, children } = props
  const card = useRef<HTMLElement>(null)
  const message = useRef<HTMLDivElement>(null)
  const [slot, setSlot] = useState<Slot>('lt')
  const [gone, setGone] = useState(false)
  const [held, setHeld] = useState(false)
  const [minHeight, setMinHeight] = useState(0)
  const [more, setMore] = useState({ above: false, below: false })
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const movedAt = useRef(0)

  const state = useRef({ ...props, slot, gone, held })
  useLayoutEffect(() => {
    state.current = { ...props, slot, gone, held }
  })

  const moving = useRef(0)
  /** Fades out, then in again somewhere better. */
  const moveTo = useCallback((to: Slot) => {
    setGone(true)
    clearTimeout(moving.current)
    moving.current = window.setTimeout(() => {
      movedAt.current = Date.now()
      setSlot(to)
      setGone(false)
    }, amount('--t-card-out') + 20)
  }, [])
  useEffect(() => () => clearTimeout(moving.current), [])

  useImperativeHandle(handle, () => ({
    rect: () => (card.current ? slotRect(state.current.slot, card.current.offsetHeight, frame()) : null),
    uncover: (area) => {
      const { slot: now, held: isHeld, crowd } = state.current
      const height = card.current?.offsetHeight ?? 0
      const covers = (at: Rect) => overlaps(at, grow(area, amount('--gap')))
      if (isHeld || !covers(slotRect(now, height, frame()))) return
      moveTo(stepAside(now, height, frame(), (at) => !covers(at), crowd()))
    }
  }))

  const release = useCallback(() => {
    setHeld(false)
    setMinHeight(0)
  }, [])

  useEffect(() => {
    const near = (event: PointerEvent) => {
      const now = state.current
      const element = card.current
      if (!element || drag.current || now.gone) return
      const { clientX: x, clientY: y } = event
      const height = element.offsetHeight
      const away = distanceTo(slotRect(now.slot, height, frame()), x, y)
      if (now.held) {
        if (away > amount('--let-go')) {
          release()
          now.onForget()
        }
        return
      }
      if (away > amount('--near') || y < amount('--row-bottom') || now.menu || now.hasAction) return
      if (!now.isInking && Date.now() - movedAt.current < amount('--t-catch')) {
        setHeld(true)
        setMinHeight(height)
        return
      }
      moveTo(stepAside(now.slot, height, frame(), awayFrom(x, y), now.crowd()))
    }
    window.addEventListener('pointermove', near, true)
    return () => window.removeEventListener('pointermove', near, true)
  }, [release, moveTo])

  useEffect(() => {
    if (isInking) release()
  }, [isInking, release])

  // ---- Long messages scroll inside the card, with a fade where there is more.

  const measure = useCallback(() => {
    const element = message.current
    if (!element) return
    const above = element.scrollTop > 2
    const below = element.scrollTop + element.clientHeight < element.scrollHeight - 2
    setMore((last) => (last.above === above && last.below === below ? last : { above, below }))
  }, [])

  useLayoutEffect(() => {
    if (message.current) message.current.scrollTop = 0
    measure()
  }, [messageKey, measure])

  useEffect(() => {
    const observer = new ResizeObserver(measure)
    if (message.current) {
      observer.observe(message.current)
      if (message.current.firstElementChild) observer.observe(message.current.firstElementChild)
    }
    return () => observer.disconnect()
  }, [measure])

  /** Moves a page through a long message. False when there is no more that way. */
  const page = (way: 1 | -1): boolean => {
    const element = message.current
    if (!element || !(way > 0 ? more.below : more.above)) return false
    element.scrollBy({ top: way * (element.clientHeight - amount('--leading-talk')), behavior: 'smooth' })
    return true
  }

  // ---- Dragging, and tapping to walk back through the conversation.

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button > 0 || (event.target as Element).closest('button, a')) return
    drag.current = { x: event.clientX, y: event.clientY, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: React.PointerEvent) => {
    if (!drag.current || !card.current) return
    const x = event.clientX - drag.current.x
    const y = event.clientY - drag.current.y
    if (!drag.current.moved && Math.hypot(x, y) < 5) return
    drag.current.moved = true
    card.current.style.transform = `translate(${x}px, ${y}px)`
  }
  const onPointerUp = () => {
    const element = card.current
    const moved = drag.current?.moved
    if (!drag.current || !element) return
    drag.current = null
    if (!moved) {
      if (page(1)) return
      props.onBack(props.isOldest ? -Infinity : 1)
      return
    }
    const from = element.getBoundingClientRect()
    const to = nearestSlot(from, frame())
    const rest = slotRect(to, element.offsetHeight, frame())
    element.style.transform = ''
    setSlot(to)
    setHeld(true)
    element.animate([{ transform: `translate(${from.x - rest.x}px, ${from.y - rest.y}px)` }, { transform: 'none' }], {
      duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : amount('--t-card-snap'),
      easing: token('--ease')
    })
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && (!event.shiftKey || event.metaKey)) {
      event.preventDefault()
      reply.send()
      return
    }
    if (reply.draft) {
      if (!/^(Shift|Meta|Control|Alt|Fn|CapsLock)$/.test(event.key)) reply.hold()
      return
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const down = event.key === 'ArrowDown'
      if (!page(down ? 1 : -1)) props.onBack(down ? -1 : 1)
    }
  }

  const replying = !!reply.draft && !isPast
  const covered = (menu === 'notebooks' && (slot === 'lt' || slot === 'lm')) || (menu === 'settings' && slot === 'rt')

  return (
    <section
      ref={card}
      className="card tutor-card"
      aria-label="Conversation with the tutor"
      data-slot={slot}
      data-hidden={gone || covered}
      data-gone={gone}
      data-solid={(held || hasAction) && !gone && !covered && !isInking}
      data-replying={replying}
      style={{ minHeight: minHeight || undefined }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div ref={message} className="message" aria-live="polite" data-past={isPast} data-above={more.above} data-below={more.below} onScroll={measure}>
        <div>{children}</div>
      </div>
      <label className="reply">
        <span className="visually-hidden">Answer the tutor</span>
        <textarea
          ref={box}
          value={reply.draft}
          onChange={(event) => {
            const type = (event.nativeEvent as InputEvent).inputType
            reply.change(event.target.value, type === 'insertFromPaste' || event.target.dataset.pasted === 'true')
          }}
          onKeyDown={onKeyDown}
          rows={1}
          spellCheck={false}
          autoComplete="off"
        />
      </label>
    </section>
  )
}
