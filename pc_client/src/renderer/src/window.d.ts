import type { createApi } from '../../shared/api'

declare global {
  interface Window {
    api: ReturnType<typeof createApi> & { browser?: boolean }
  }
}
