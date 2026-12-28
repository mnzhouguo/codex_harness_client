// Run inside pc_client using the same Electron application name as the desktop.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import electron from 'electron'
import { rm } from 'node:fs/promises'
import { rolldown } from 'rolldown'

const dir = resolve('node_modules/.cache/ontology-desktop')
mkdirSync(dir, { recursive: true })
writeFileSync(resolve(dir, 'package.json'), JSON.stringify({ name: 'pc_client', main: 'desktop.cjs' }))
const bundle = await rolldown({
  input: process.argv.includes('--acceptance')
    ? 'tests/live/ontology_acceptance.ts'
    : 'tests/live/ontology_desktop.ts',
  platform: 'node',
  external: ['electron'],
})
await bundle.write({ file: resolve(dir, 'desktop.cjs'), format: 'cjs' })
await bundle.close()
const temp = process.argv.includes('--acceptance') ? mkdtempSync(resolve(dir, 'run-')) : undefined
const child = spawn(electron, [dir], {
  windowsHide: true,
  stdio: 'inherit',
  env: { ...process.env, ONTOLOGY_ACCEPTANCE_TEMP: temp },
})
child.on('exit', async (code) => {
  if (temp) {
    for (let n = 0; n < 5; n++) {
      try {
        await rm(temp, { recursive: true, force: true, maxRetries: 0 })
        break
      } catch {
        if (n === 4) console.warn('验收目录被占用，未清理', temp)
        else await new Promise((resolve) => setTimeout(resolve, 500 * (n + 1)))
      }
    }
  }
  process.exitCode = code ?? 1
})
