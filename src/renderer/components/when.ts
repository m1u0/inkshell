const DAY = 86_400_000
const startOfDay = (time: number): number => new Date(time).setHours(0, 0, 0, 0)

/** When a notebook was last used, in the words a person would use. */
export function when(time: number, now = Date.now()): string {
  if (now - time < 60_000) return 'Just now'
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  const date = new Date(time)
  if (days < 7) return date.toLocaleDateString('en-GB', { weekday: 'long' })
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) })
}
