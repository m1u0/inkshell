import { useEffect, useRef, useState } from 'react'
import type { Activity } from '../../shared/types'
import { amount } from '../styles/tokens'
import { ActivityIcon } from './ActivityIcon'

const WORDS: Record<Activity['kind'], string> = {
  starting: 'Thinking',
  reading: 'Looking at your work',
  thinking: 'Thinking',
  inspecting: 'Taking a closer look',
  'writing-math': 'Writing on the board',
  drawing: 'Drawing',
  marking: 'Marking a spot',
  erasing: 'Tidying up'
}

/** What the tutor is doing, in a few words. */
export const describe = ({ kind, about }: Activity): string => (kind === 'drawing' && about ? `Drawing: ${about}` : WORDS[kind])

/** One quiet line under the student's words while the tutor works. */
export function ActivityLine({ activity }: { activity: Activity }) {
  const { kind, about } = useSteady(activity)
  const words = describe({ kind, about })
  return (
    <p key={words} className="activity" role="status">
      <ActivityIcon kind={kind} />
      <span className="activity-words">{words}</span>
    </p>
  )
}

const isTool = ({ kind }: Activity): boolean => kind !== 'starting' && kind !== 'reading' && kind !== 'thinking'

/** What is still to be shown once something new happens. Tools keep their turn; "thinking" in between says nothing new. */
export const inTurn = (waiting: readonly Activity[], news: Activity): Activity[] => [...waiting.filter(isTool), news]

/** Follows the activity, but shows each step long enough to read: a tool can come and go within milliseconds. */
function useSteady(activity: Activity): Activity {
  const [shown, setShown] = useState(activity)
  const waiting = useRef<Activity[]>([])
  const since = useRef(0)
  const timer = useRef(0)
  const latest = useRef(activity)

  useEffect(() => {
    if (activity === latest.current) return
    latest.current = activity
    waiting.current = inTurn(waiting.current, activity)
    const advance = () => {
      timer.current = window.setTimeout(() => {
        timer.current = 0
        since.current = Date.now()
        setShown(waiting.current.shift()!)
        if (waiting.current.length) advance()
      }, Math.max(0, since.current + amount('--t-activity') - Date.now()))
    }
    if (!timer.current) advance()
  }, [activity])
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      timer.current = 0
    },
    []
  )
  return shown
}
