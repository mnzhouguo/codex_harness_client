import type { Asset } from './project_asset'

export type Task = {
  id: string
  title: string
  assignee: string
  status: string
  criteria?: string
  skills?: string[]
  connectors?: string[]
  experts?: { id: string }[]
}

export type Project = {
  id: string
  title: string
  goal?: string
  criteria?: string[]
  phase?: string
  knowledge?: string
  connectors?: string[]
  skills?: string[]
  experts?: { id: string }[]
  plans?: Plan[]
  canManage?: boolean
  owner?: string
  developer?: string
  tester?: string
  members?: string[]
  tasks?: Task[]
  events?: {
    op: string
    actor: string
    rev: number
    created: number
    detail?: { report?: string; reason?: string }
  }[]
  created?: number
  updatedAt?: number
  assets?: Asset[]
  assetStatus?: string
  assetConflict?: { count: number; last: string }
}

export type Plan = {
  id: string
  title: string
  stage: string
  assignee?: string
  due?: string
  description?: string
}
export type WorkSnapshot = {
  agents?: { id: string; role: string }[]
  catalog?: {
    skills: Record<string, { name: string; description: string }>
    connectors: Record<string, { name: string }>
  }
  account?: { name: string; avatarUrl?: string; workspaceName?: string; canCreate: boolean; admin: boolean }
  people?: {
    id: string
    name: string
    fullName?: string | null
    position?: string | null
    external?: boolean
    disabled?: boolean
  }[]
  me?: string
  projects?: Project[]
  error?: string | null
}
