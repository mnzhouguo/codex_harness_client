import { useMemo } from 'react'
import { create } from 'zustand'
import { useScope } from './room'

type Preferences = { view?: 'list' | 'cards'; focusedId?: string }
const usePreferences = create<Record<string, Preferences>>(() => ({}))

function read(key: string): Preferences {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

export function useProjectPreferences() {
  const key = 'project-preferences:' + useScope()
  const cached = usePreferences(s => s[key])
  const current = useMemo(() => cached ?? read(key), [cached, key])
  function update(patch: Preferences) {
    const next = { ...current, ...patch }
    usePreferences.setState({ [key]: next })
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch { /* 本地存储不可用时，本次使用仍可切换视图和关注项目。 */ }
  }
  return { ...current, update }
}
