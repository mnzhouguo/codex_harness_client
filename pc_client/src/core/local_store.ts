import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function appRootDir(): string {
  const home = process.env.LOCALAPPDATA || process.env.USERPROFILE || '.'
  return join(home, '企业AI空间')
}

export class LocalStore {
  constructor(private readonly file: string) {}

  static open(fileName: string, root = appRootDir()): LocalStore {
    mkdirSync(root, { recursive: true })
    return new LocalStore(join(root, fileName))
  }

  read(): string | null {
    if (!existsSync(this.file)) return null
    return readFileSync(this.file, 'utf8')
  }

  write(contents: string): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.${process.pid}.tmp`
    writeFileSync(tmp, contents, 'utf8')
    renameSync(tmp, this.file)
  }
}

export function clearResidualRunning<
  T extends { messages?: Array<{ running?: boolean; paths?: string[]; edits?: unknown[] }> },
>(conversations: T[]): T[] {
  for (const conv of conversations) {
    for (const msg of conv.messages ?? []) {
      msg.running = false
      msg.paths = msg.paths ?? []
      msg.edits = msg.edits ?? []
    }
  }
  return conversations
}
