import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function loadBrainstormSkill(protocolPath: string): string {
  return readFileSync(join(dirname(protocolPath), 'brainstorm-minutes/SKILL.md'), 'utf8')
}
