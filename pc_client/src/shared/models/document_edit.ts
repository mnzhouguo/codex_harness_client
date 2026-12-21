export type EditOperation = 'replace' | 'delete' | 'insertAfter' | 'insertBefore'

export type DocumentEdit = {
  path: string
  op: EditOperation
  oldText: string
  newText: string
  line: number | null
  baseline: string | null
  status: string
}
