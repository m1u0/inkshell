import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { amount } from '../styles/tokens'

interface ThreadScroll {
  scroller: RefObject<HTMLDivElement | null>
  scrollBy(by: number): void
  /** The same, smoothly. Called again before it is done, it goes further. */
  glide(by: number): void
  /** Back to the last message. */
  rest(): void
}

/** Scrolls what is on the card. At rest the last message starts at the top, so a long one is read from its beginning. */
export function useThread(): ThreadScroll {
  const scroller = useRef<HTMLDivElement>(null)
  /** The last message stays in place as it grows. False once the student has scrolled somewhere else. */
  const follows = useRef(true)

  const end = () => scroller.current!.scrollHeight - scroller.current!.clientHeight
  const home = () => Math.min(end(), scroller.current!.querySelector<HTMLElement>('[data-last="true"]')!.offsetTop)

  /** Text fades where it is cut, the more of it the further it goes on. */
  const shade = useCallback(() => {
    const element = scroller.current!
    element.style.setProperty('--above', `${element.scrollTop}px`)
    element.style.setProperty('--below', `${Math.max(0, end() - element.scrollTop)}px`)
  }, [])

  const scrollTo = useCallback(
    (top: number) => {
      scroller.current!.scrollTop = top
      follows.current = Math.abs(scroller.current!.scrollTop - home()) < 1
      shade()
    },
    [shade]
  )

  const fit = useCallback(() => (follows.current ? scrollTo(home()) : shade()), [scrollTo, shade])
  useLayoutEffect(fit)
  useEffect(() => {
    // The card's size, the reply, and formulas whose fonts have just loaded.
    const observer = new ResizeObserver(fit)
    observer.observe(scroller.current!)
    observer.observe(scroller.current!.firstElementChild!)
    return () => observer.disconnect()
  }, [fit])

  const scrollBy = useCallback((by: number) => scrollTo(scroller.current!.scrollTop + by), [scrollTo])

  const frame = useRef(0)
  const left = useRef(0)
  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current)
    left.current = 0
  }, [])
  const glide = useCallback(
    (by: number) => {
      const isMoving = left.current !== 0
      left.current += by
      if (isMoving) return
      const step = () => {
        const part = Math.abs(left.current) < 2 ? left.current : left.current * amount('--glide')
        left.current -= part
        scrollBy(part)
        if (left.current) frame.current = requestAnimationFrame(step)
      }
      step()
    },
    [scrollBy]
  )
  useEffect(() => stop, [stop])

  useEffect(() => {
    const card = scroller.current!.closest('section')!
    const wheel = (event: WheelEvent) => {
      // Sideways belongs to a wide formula, and over a long draft the draft scrolls.
      const target = event.target as Element
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || (target instanceof HTMLTextAreaElement && target.scrollHeight > target.clientHeight)) return
      event.preventDefault()
      if (event.ctrlKey) return
      stop()
      scrollBy(event.deltaY)
    }
    card.addEventListener('wheel', wheel, { passive: false })
    return () => card.removeEventListener('wheel', wheel)
  }, [scrollBy, stop])

  const rest = useCallback(() => {
    stop()
    scrollTo(home())
  }, [scrollTo, stop])

  return { scroller, scrollBy, glide, rest }
}
