export type TaskOutput = { conversation: string; path: string; name: string; updatedAt: number }
export type LibraryMarks = { visits?: Record<string, number>; favorites?: string[] }

export const assetKey = (project: string | null, id: string) => JSON.stringify(['asset', project, id])
export const outputKey = (id: string, path: string) =>
  JSON.stringify(['output', id, path.replaceAll('/', '\\').toLowerCase()])
