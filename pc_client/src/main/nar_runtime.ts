import koffi from 'koffi'
import { detectDefaultNarLibraryPath } from '../core/path_defaults'

export function loadNarRuntime(): unknown | null {
  const path = detectDefaultNarLibraryPath()
  if (!path) return null
  try {
    return koffi.load(path)
  } catch {
    return null
  }
}
