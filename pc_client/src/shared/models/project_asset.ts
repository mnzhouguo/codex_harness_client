export const assetLimit = 10 * 1024 * 1024

export type Asset = {
  id: string
  name: string
  kind: 'folder' | 'file'
  updatedAt: number
  parent?: string
  size: number
  mime?: string
  sortIndex?: number | null
  version?: number
  available?: boolean
}

export function validDestination(assets: Asset[], id: string, parent: string) {
  const seen = new Set([id])
  while (parent) {
    if (seen.has(parent)) return false
    seen.add(parent)
    const folder = assets.find((a) => a.id === parent)
    if (folder?.kind !== 'folder') return false
    parent = folder.parent ?? ''
  }
  return true
}
