import { describe, expect, it } from 'vitest'
import {
  decodeHref,
  FileOpenResolver,
  parseCitations,
  toMarkdownWithLinks,
  webLink,
} from '../src/core/file_citation'

describe('file_citation', () => {
  it('leaves closed and streaming fences intact, including file names', () => {
    const code = '~~~ts\nconst path = "src/app.ts"\n~~~\n'
    const partial = '```sh\ncat src/file.ts'
    expect(parseCitations(code + partial)).toEqual([])
    expect(toMarkdownWithLinks(code + 'src/x.ts\n' + partial)).toBe(code + '[x.ts](codex-file:src%2Fx.ts)\n' + partial)
    expect(decodeHref('codex-file:%E0')).toBeNull()
  })

  it('parses citation attributes', () => {
    const cites = parseCitations('见 :codex-file-citation{path="src/main.ts" line=12 purpose="入口"} 与说明')
    expect(cites).toHaveLength(1)
    expect(cites[0].path).toBe('src/main.ts')
    expect(cites[0].line).toBe(12)
  })

  it('does not treat version numbers as file paths', () => {
    expect(parseCitations('当前稳定版本是 `Python 3.15.3`')).toHaveLength(0)
  })

  it('keeps API field paths as inline code and still links known file types', () => {
    const refs = parseCitations('`data.orderNo` `data.items[0].price` `user.timezone` `data.json` `src/log.custom`')
    expect(refs.map(r => r.path)).toEqual(['data.json', 'src/log.custom'])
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

  it('only passes absolute HTTP and HTTPS links without embedded credentials to the browser', () => {
    expect(webLink('HTTP://example.com/天气')).toBe('http://example.com/%E5%A4%A9%E6%B0%94')
    expect(webLink('https://example.com/day?city=cs#week')).toBe('https://example.com/day?city=cs#week')
    for (const url of ['file:///D:/天气.png', 'javascript:alert(1)', 'data:text/html,test', 'https://', '//example.com', 'https://name@example.com/']) {
      expect(webLink(url)).toBeNull()
    }
  })

  it('keeps paths inside cwd and rejects escape', () => {
    const resolver = new FileOpenResolver('D:\\work\\demo')
    expect(resolver.resolve('src/a.ts')?.toLowerCase()).toContain('demo')
    expect(resolver.resolve('..\\secret.txt')).toBeNull()
    expect(resolver.resolve('D:\\other\\a.txt')).toBeNull()
    expect(
      resolver.resolve('link.txt', () => 'D:\\outside\\link.txt'),
    ).toBeNull()
  })
})
