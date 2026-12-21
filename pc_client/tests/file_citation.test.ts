import { describe, expect, it } from 'vitest'
import {
  decodeHref,
  FileOpenResolver,
  parseCitations,
  toMarkdownWithLinks,
} from '../src/core/file_citation'

describe('file_citation', () => {
  it('parses citation attributes', () => {
    const cites = parseCitations('见 :codex-file-citation{path="src/main.dart" line=12 purpose="入口"} 与说明')
    expect(cites).toHaveLength(1)
    expect(cites[0].path).toBe('src/main.dart')
    expect(cites[0].line).toBe(12)
  })

  it('does not treat version numbers as file paths', () => {
    expect(parseCitations('当前稳定版本是 `Python 3.15.3`')).toHaveLength(0)
  })

  it('converts citations to markdown links', () => {
    const md = toMarkdownWithLinks('打开 :codex-file-citation{path="notes/a.md" line=3} 继续')
    expect(md).toContain('[a.md:3](')
    expect(md).not.toContain('codex-file-citation')
    const href = /\((codex-file:[^)]+)\)/.exec(md)![1]
    expect(decodeHref(href)).toMatchObject({ path: 'notes/a.md', line: 3 })
  })

  it('does not rewrite file names inside web links', () => {
    const md = toMarkdownWithLinks('[中央气象台长沙预报](https://www.nmc.cn/publish/forecast/AHN/changsha.html)')
    expect(md).toBe('[中央气象台长沙预报](https://www.nmc.cn/publish/forecast/AHN/changsha.html)')
  })

  it('keeps paths inside cwd and rejects escape', () => {
    const resolver = new FileOpenResolver('D:\\work\\demo')
    expect(resolver.resolve('src/a.dart')?.toLowerCase()).toContain('demo')
    expect(resolver.resolve('..\\secret.txt')).toBeNull()
    expect(resolver.resolve('D:\\other\\a.txt')).toBeNull()
    expect(
      resolver.resolve('link.txt', () => 'D:\\outside\\link.txt'),
    ).toBeNull()
  })
})
