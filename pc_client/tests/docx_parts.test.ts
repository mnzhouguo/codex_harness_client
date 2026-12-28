import { expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { splitDocx } from '../src/renderer/src/components/preview/docxParts'

const start =
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="urn:rels"><w:body>'
const end = '<w:sectPr><w:pgSz w:w="11906"/></w:sectPr></w:body></w:document>'
const paragraph = (s: string) => '<w:p><w:r><w:t>' + s + '</w:t></w:r></w:p>'
const table = '<w:tbl><w:tr><w:tc>' + paragraph('表格内容') + '</w:tc></w:tr></w:tbl>'
const title = '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>第二章 &amp; 附录</w:t></w:r></w:p>'
const many = paragraph('多页内容'.repeat(600)).repeat(170)
const picture = (id: string) => '<w:p><w:r><w:drawing r:embed="' + id + '"/></w:r></w:p>'
const pack = (body: string) =>
  zipSync(
    {
      'word/document.xml': strToU8(start + body + end),
      'word/_rels/document.xml.rels': strToU8(
        '<Relationships><Relationship Id="r1" Target="media/a.png"/><Relationship Id="r2" Target="media/b.png"/></Relationships>',
      ),
      'word/styles.xml': strToU8('<styles/>'),
      'word/media/a.png': new Uint8Array([1]),
      'word/media/b.png': new Uint8Array([2]),
    },
    { level: 0 },
  )

it('reassembles all top-level blocks exactly once, including nested paragraphs, and indexes headings', () => {
  const body = paragraph('首页 📄') + picture('r1') + table.repeat(60) + title + picture('r2') + many
  const parts = splitDocx(pack(body))!
  expect(parts.index.count).toBe(3)
  expect(parts.index.outline).toEqual([{ label: '第二章 & 附录', depth: 1, part: 1, block: 0 }])
  const groups = [0, 1, 2].map((i) => unzipSync(parts.read(i)))
  expect(groups[0]['word/media/a.png']).toBeDefined()
  expect(groups[0]['word/media/b.png']).toBeUndefined()
  expect(groups[1]['word/media/b.png']).toBeDefined()
  const combined = groups
    .map((group) => {
      expect(group['word/styles.xml']).toBeDefined()
      const xml = strFromU8(group['word/document.xml'])
      expect(xml.startsWith(start) && xml.endsWith(end)).toBe(true)
      return xml.slice(start.length, -end.length)
    })
    .join('')
  expect(combined).toEqual(body)
  expect(strFromU8(unzipSync(parts.read(0))['word/document.xml'])).toContain('首页 📄')
})

it('leaves short documents, multi-section layouts and single oversized blocks to the complete viewer', () => {
  expect(splitDocx(pack(paragraph('短文')))).toBeUndefined()
  expect(splitDocx(pack('<w:p><w:pPr><w:sectPr/></w:pPr></w:p>' + many))).toBeUndefined()
  expect(splitDocx(pack('<w:tbl><w:tr><w:tc>' + many + '</w:tc></w:tr></w:tbl>'))).toBeUndefined()
})
