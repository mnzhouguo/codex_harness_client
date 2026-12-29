import { isProjectMember } from '../project/team_client'
import { readProjectContext } from './ontology_mcp'
import type { WorkSnapshot } from '../../shared/models/project'

export async function ontologyContext(
  work: WorkSnapshot,
  projectId: string,
  space: number,
  bridge?: { bridgeUrl: string; keyFile: string },
) {
  const p = work.projects?.find(item => item.id === projectId)
  if (!p || p.phase === 'archived' || work.error || !work.me || !isProjectMember(p, work.me)) return
  const scope = {
    project: projectId, space, member: work.me, today: new Date().toLocaleDateString('sv-SE'),
    context: undefined, mappingVersion: undefined,
  }
  if (!bridge) return scope
  try {
    const result = await readProjectContext(projectId, work.me, space, true, bridge)
    if (result.project !== projectId || result.space !== space ||
        !result.members?.some((m: { id: string }) => m.id === work.me)) return scope
    return { ...scope, ontology: result.ontology, modelVersion: result.modelVersion,
      mappingVersion: result.mappingVersion, limited: result.limited, context: result.context }
  } catch {
    // Discovery tools still use independently authorized calls.
    return scope
  }
}
