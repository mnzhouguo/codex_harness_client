import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { resolveCodexPaths } from '../src/core/path_defaults'
import { SettingsService } from '../src/main/settings/settings_service'

const root = resolve('workspace', 'client')
const cwd = join(root, 'pc_client')
const target = join(root, '..', 'codex_harness', 'codex-rs', 'target')
const debug = join(target, 'debug', 'codex.exe')
const release = join(target, 'release', 'codex.exe')

it('uses the sibling build and repository home even when the home does not exist yet', () => {
  const exists = (path: string) => [debug, release].includes(path)
  expect(resolveCodexPaths({ cwd, exists })).toEqual({
    binary: debug,
    home: join(root, 'runtime', 'codex-home'),
  })
  expect(resolveCodexPaths({ cwd, exists: p => p === release }).binary).toBe(release)
  expect(resolveCodexPaths({ cwd, exists: () => false }).binary).toBe('')
})

it('packages release first and falls back to the sibling debug build', () => {
  const options = { cwd: root, releaseFirst: true }
  expect(resolveCodexPaths({ ...options, exists: () => true }).binary).toBe(release)
  expect(resolveCodexPaths({ ...options, exists: p => p === debug }).binary).toBe(debug)
})

it('uses the repository engine for development and packaging without a sibling build', () => {
  const binary = join(root, 'runtime', 'engine', 'codex.exe')
  const exists = (path: string) => path === binary
  expect(resolveCodexPaths({ cwd, exists }).binary).toBe(binary)
  expect(resolveCodexPaths({ cwd: root, releaseFirst: true, exists }).binary).toBe(binary)
})

it('persists custom paths without pinning automatic defaults to one machine', () => {
  const settings = new SettingsService()
  const saved = JSON.parse(JSON.stringify(settings.serialize()))
  expect(saved).not.toHaveProperty('codexBinaryPath')
  expect(saved).not.toHaveProperty('codexHomePath')
  const paths = { codexBinaryPath: release, codexHomePath: join(root, 'custom-home') }
  settings.update(paths)
  const restored = new SettingsService()
  restored.load(settings.serialize())
  expect(restored.runtimeSettings()).toMatchObject({ binary: release, home: paths.codexHomePath })
})

it('uses only bundled resources in the installed app regardless of cwd', () => {
  const resourcesPath = resolve('installed', 'resources')
  expect(resolveCodexPaths({ cwd, resourcesPath, exists: () => true })).toEqual({
    binary: join(resourcesPath, 'engine', 'codex.exe'),
    home: join(resourcesPath, 'runtime', 'codex-home'),
  })
  expect(resolveCodexPaths({ cwd, resourcesPath, exists: p => p === debug }).binary).toBe('')
})
