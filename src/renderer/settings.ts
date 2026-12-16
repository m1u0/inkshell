import { useCallback, useEffect, useState } from 'react'
import type { Settings } from '../shared/types'

/** The student's choices. Null only for a moment at launch, so the first thing shown is already right. */
export function useSettings(): [Settings | null, (change: Partial<Settings>) => void] {
  const [settings, setSettings] = useState<Settings | null>(null)
  useEffect(() => void window.inkshell.settings.get().then(setSettings), [])
  const change = useCallback((part: Partial<Settings>) => {
    setSettings((now) => now && { ...now, ...part })
    void window.inkshell.settings.set(part).catch(console.error)
  }, [])
  return [settings, change]
}
