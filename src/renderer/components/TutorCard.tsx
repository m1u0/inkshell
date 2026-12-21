import { type ReactNode, type RefObject, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import type { CardPlace, Rect } from '../../shared/types'
import { distanceTo, holds, overlaps } from '../canvas/geometry'
import type { Reply } from '../input/reply'
import { amount, token } from '../styles/tokens'
import { moved, placeOf } from './card-place'
import { CollapseIcon, ExpandIcon } from './icons'
import { SendButton } from './SendButton'
import type { Menu } from './TopRow'
import { useThread } from './use-thread'

export interface CardHandle {
  /** Where the card rests over the board, in the window. */
  rect(): Rect
  /** The tutor marked this part of the window. If the card is on it, it can be seen through for a moment. */
  reveal(area: Rect): void
  toggle(): void
  /** Goes back to its place over the board. False if it is already there. */
  collapse(): boolean
  /** Goes back to the last message. */
  rest(): void
}

interface Props {
  handle: RefObject<CardHandle | null>
  box: RefObject<HTMLTextAreaElement | null>
  canSend: boolean
  canCheck: boolean
  reply: Reply
  place: CardPlace | null
  onPlace(place: CardPlace): void
  /** It shows the whole conversation. */
  isExpanded: boolean
  onExpand(isExpanded: boolean): void
  isInking: boolean
  /** The tutor is at work. */
  isBusy: boolean
  onStop(): void
  /** A menu opens over the card, which makes room for it. */
  menu: Menu
  /** The conversation. */
  children: ReactNode
}

const rectOf = (element: Element): Rect => {
  const { x, y, width, height } = element.getBoundingClientRect()
  return { x, y, width, height }
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The last message, on a card that stays where the student puts it. Expanded, it is a page with the whole conversation
 * and the board behind it.
 */
export function TutorCard({ canSend, canCheck, handle, box, reply, place: saved, onPlace, isExpanded, onExpand, isInking, isBusy, onStop, menu, children }: Props) {
  const lane = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLElement>(null)
  const page = useRef<HTMLDivElement>(null)
  const toggler = useRef<HTMLButtonElement>(null)
  const { scroller, scrollBy, glide, rest } = useThread()
  const [place, setPlace] = useState<CardPlace>(() => saved ?? { side: 'left', x: 0, y: 0 })
  /** The same, before it is on the screen: the pointer can be let go in between. */
  const latest = useRef(place)
  const put = (next: CardPlace) => setPlace((latest.current = next))
  const [isCovered, setCovered] = useState(false)
  const replying = !!reply.draft

  const drag = useRef<{ x: number; y: number; lastY: number; /** Null on the page, where a drag scrolls. */ from: Rect | null; moved: boolean } | null>(null)

  // ---- Expanding

  /** Where the card rests over the board, while it is not there. */
  const compact = useRef<Rect | null>(null)
  /** Ends the motion where it was going. */
  const land = useRef(() => {})

  const layOut = useCallback(
    (asPage: boolean) => {
      lane.current!.dataset.page = String(asPage)
      rest()
    },
    [rest]
  )

  /**
   * The last message glides from the card to its place on the page, while the card grows around it and the rest of the
   * conversation appears. If its lines are longer there, the one set fades away before the other comes. Called again before it is
   * done, it turns around.
   */
  const toggle = useCallback(() => {
    const element = card.current!
    const view = scroller.current!
    const thread = view.firstElementChild!
    const turns = [...thread.children]
    const last = turns.pop()!
    const words = last.firstElementChild!
    const box = view.parentElement!.lastElementChild!
    const opens = !isExpanded
    drag.current = null
    delete element.dataset.dragging

    const look = () => {
      const [onCard, onTurn, inTurn, onReply] = [rectOf(element), rectOf(last), rectOf(words), rectOf(box)]
      const reply = getComputedStyle(box)
      const { paddingLeft, paddingTop, backgroundColor, color } = getComputedStyle(words)
      return {
        card: onCard,
        turn: { x: onTurn.x - onCard.x, y: onTurn.y - onCard.y },
        words: { x: inTurn.x + Number.parseFloat(paddingLeft) - onTurn.x, y: inTurn.y + Number.parseFloat(paddingTop) - onTurn.y },
        paint: { backgroundColor, color },
        reply: { x: onReply.x - onCard.x, y: onReply.y - onCard.y },
        replyLook: { width: `${onReply.width}px`, padding: reply.padding, backgroundColor: reply.backgroundColor, boxShadow: reply.boxShadow },
        above: `${Math.min(Number.parseFloat(getComputedStyle(view).getPropertyValue('--above')), amount('--leading-talk') * 1.5)}px`
      }
    }

    // From far back in the conversation, it is one page to the end.
    const away = rectOf(last).y - rectOf(view).y - view.clientHeight
    if (!opens && away > view.clientHeight) scrollBy(away - view.clientHeight)
    const from = look()
    const before = last.querySelector('.small-words')
    const [shown, long] = [turns.at(-1) ?? words, words].map((part) => (compact.current ? getComputedStyle(part).opacity : '0'))
    const short = before ? getComputedStyle(before).opacity : opens ? '1' : '0'
    for (const running of element.getAnimations({ subtree: true })) if (!(running instanceof CSSAnimation || running instanceof CSSTransition)) running.cancel()
    before?.remove()
    if (!compact.current) compact.current = from.card

    const { scrollTop } = view
    layOut(opens)
    let to = look()
    if (!opens) {
      compact.current = to.card
      layOut(true)
      scrollBy(scrollTop - view.scrollTop)
    }
    const laid = opens ? to : look()
    const small = last.getAttribute('data-author') !== 'student' && words.clientWidth > amount('--card-width') - 2 * amount('--card-pad-x') ? (words.cloneNode(true) as HTMLElement) : null
    if (small) {
      small.className = 'small-words'
      small.ariaHidden = 'true'
      last.append(small)
    }
    onExpand(opens)

    const end = () => {
      for (const animation of motion) animation.cancel()
      small?.remove()
      land.current = () => {}
      if (opens) return
      layOut(false)
      compact.current = null
    }
    const timing = { duration: calm() ? 0 : amount('--t-expand'), easing: token('--ease'), fill: 'both' } as const
    const fade = opens ? timing : { ...timing, duration: timing.duration / 2 }
    const leave = { ...timing, duration: timing.duration / 5, easing: 'linear' }
    const come = { ...timing, duration: timing.duration / 2, delay: timing.duration / 5, easing: 'ease-out' }
    const shift = (part: 'turn' | 'words' | 'reply') => (at: typeof from) => `${at[part].x - laid[part].x}px ${at[part].y - laid[part].y}px`
    const place = ({ card: { x, y, width, height } }: typeof from) => ({ left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`, position: 'fixed', margin: 0, maxWidth: 'none', maxHeight: 'none' })
    const { width, height } = laid.card
    const nearby = turns.filter((turn) => Math.abs(rectOf(turn).y - laid.card.y) < height * 2)
    const grows = element.animate([place(from), place(to)], timing)
    const motion = [
      grows,
      page.current!.animate({ width: [`${width}px`, `${width}px`], height: [`${height}px`, `${height}px`], flexShrink: [0, 0] }, timing),
      view.animate({ '--above': [from.above, to.above] }, timing),
      thread.animate({ translate: [from, to].map(shift('turn')) }, timing),
      words.animate([from, to].map((at) => ({ translate: shift('words')(at), ...at.paint })), timing),
      box.animate([from, to].map((at) => ({ translate: shift('reply')(at), ...at.replyLook })), timing),
      ...nearby.map((other) => other.animate({ opacity: [shown!, opens ? '1' : '0'] }, fade)),
      ...(small ? [words.animate({ opacity: [long!, opens ? '1' : '0'] }, opens ? come : leave), small.animate({ opacity: [short, opens ? '0' : '1'] }, opens ? leave : come)] : [])
    ]
    land.current = end
    grows.onfinish = end
  }, [isExpanded, onExpand, layOut, scrollBy, scroller])

  // ---- What else is on the screen

  const peek = useRef(0)
  const seeThrough = (on: boolean) => void (card.current!.dataset.through = String(on))
  useEffect(() => () => clearTimeout(peek.current), [])

  useImperativeHandle(handle, () => ({
    rect: () => compact.current ?? rectOf(card.current!),
    reveal: (area) => {
      if (compact.current || !overlaps(rectOf(card.current!), area)) return
      seeThrough(true)
      clearTimeout(peek.current)
      peek.current = window.setTimeout(() => seeThrough(false), amount('--t-peek'))
    },
    toggle,
    collapse: () => {
      if (!isExpanded) return false
      toggle()
      return true
    },
    rest
  }))

  // A stroke that runs under the card stays in sight.
  useEffect(() => {
    if (!isInking) return
    const follow = (event: PointerEvent) => seeThrough(holds(rectOf(card.current!), [event.clientX, event.clientY]))
    window.addEventListener('pointermove', follow, true)
    return () => {
      window.removeEventListener('pointermove', follow, true)
      seeThrough(false)
    }
  }, [isInking])

  /** The last stroke ended near the card. */
  const wrote = useRef(false)
  // The button comes when the pointer does. Only its distance counts, so the board around the card can still be written on.
  useEffect(() => {
    const show = (on: boolean) => void (card.current!.dataset.near = String(on))
    if (isInking) {
      wrote.current = true
      return show(false)
    }
    const follow = ({ clientX: x, clientY: y }: PointerEvent) => {
      const away = Math.min(...[card.current!, toggler.current!].map((part) => distanceTo(rectOf(part), x, y)))
      const isNear = away < amount('--near')
      // While the student writes beside the card, it would only be in the way.
      if (!isNear) wrote.current = false
      show(isNear && (!wrote.current || holds(rectOf(card.current!), [x, y])))
    }
    // A pen that is lifted has not gone anywhere.
    const leave = (event: PointerEvent) => event.pointerType === 'mouse' && show(false)
    const root = document.documentElement
    window.addEventListener('pointermove', follow, true)
    window.addEventListener('pointerdown', follow, true)
    root.addEventListener('pointerleave', leave)
    return () => {
      window.removeEventListener('pointermove', follow, true)
      window.removeEventListener('pointerdown', follow, true)
      root.removeEventListener('pointerleave', leave)
    }
  }, [isInking])

  useLayoutEffect(() => {
    const open = menu && document.querySelector('header .card')
    setCovered(!!open && !isExpanded && overlaps(rectOf(open), rectOf(card.current!)))
  }, [menu, isExpanded])

  // ---- Moving. On the page the same drag scrolls, because a pen has no wheel.

  const onPointerDown = (event: React.PointerEvent) => {
    const target = event.target as HTMLElement
    if (event.button > 0 || target.closest('button, a') || (target === box.current && replying)) return
    // Taken hold of while it still grows or shrinks, it is at once where it was going.
    land.current()
    const from = rectOf(card.current!)
    const room = rectOf(lane.current!)
    drag.current = { x: event.clientX, y: event.clientY, lastY: event.clientY, from: isExpanded ? null : { ...from, x: from.x - room.x, y: from.y - room.y }, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: React.PointerEvent) => {
    const now = drag.current
    if (!now) return
    const dx = event.clientX - now.x
    const dy = event.clientY - now.y
    if (!now.moved && Math.hypot(dx, dy) < amount('--slack')) return
    now.moved = true
    if (!now.from) {
      scrollBy(now.lastY - event.clientY)
      now.lastY = event.clientY
      return
    }
    card.current!.dataset.dragging = 'true'
    const room = rectOf(lane.current!)
    put(placeOf(moved(now.from, dx, dy, room), room))
  }

  const onPointerUp = () => {
    const now = drag.current
    drag.current = null
    if (!now) return
    delete card.current!.dataset.dragging
    if (now.from && now.moved) onPlace(latest.current)
  }

  const onDoubleClick = (event: React.MouseEvent) => {
    if (!(event.target as Element).closest('button, a, textarea')) toggle()
  }

  // ---- The keyboard

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && (!event.shiftKey || event.metaKey)) {
      event.preventDefault()
      if (!event.repeat) reply.send()
      return
    }
    if (reply.draft) {
      if (!/^(Shift|Meta|Control|Alt|Fn|CapsLock)$/.test(event.key)) reply.hold()
      return
    }
    const line = amount('--leading-talk')
    const step = { ArrowUp: -3 * line, ArrowDown: 3 * line, PageUp: line - scroller.current!.clientHeight, PageDown: scroller.current!.clientHeight - line }[event.key]
    if (!step) return
    event.preventDefault()
    glide(step)
  }

  const { side, x, y } = place
  return (
    <>
      {isExpanded && <div className="beside-page" onPointerDown={toggle} />}
      <div ref={lane} className="card-lane" data-side={side} style={{ '--x': `${x}px`, '--y': y === null ? '100%' : `${y}px` } as React.CSSProperties}>
        <section
          ref={card}
          className="card tutor-card"
          aria-label="Conversation with the tutor"
          data-hidden={isCovered}
          data-inking={isInking}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={onDoubleClick}
        >
          <div className="card-clip">
            <div ref={page} className="card-page">
              <div ref={scroller} className="message" aria-live="polite">
                {children}
              </div>
              <div className="reply">
                <textarea
                  ref={box}
                  value={reply.draft}
                  onChange={(event) => reply.change(event.target.value)}
                  onKeyDown={onKeyDown}
                  rows={1}
                  aria-label="Answer the tutor"
                  placeholder={canCheck ? 'Talk or send' : 'Talk or draw'}
                  autoComplete="off"
                />
                <SendButton canSend={canSend} canCheck={canCheck} reply={reply} isBusy={isBusy} onStop={onStop} />
              </div>
            </div>
          </div>
          <button ref={toggler} className="button card-toggle" onClick={toggle} aria-label={isExpanded ? 'Back to the board' : 'Expand conversation'} title={isExpanded ? 'Back to the board  ⌘E' : 'Expand conversation  ⌘E'}>
            {isExpanded ? <CollapseIcon /> : <ExpandIcon />}
          </button>
        </section>
      </div>
    </>
  )
}
