import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export function loadBrainstormSkill(): string {
  return readFileSync(join(__dirname, '../../src/assets/prompts/brainstorm-minutes/SKILL.md'), 'utf8')
}
