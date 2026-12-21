import { describe, expect, it } from 'vitest'
import { createTimelineItem } from '../src/shared/models/message'
import { collectDeliveredFiles } from '../src/core/file_delivery'

describe('file_delivery', () => {
  it('collects fileChange, citations and document edits', () => {
    const files = collectDeliveredFiles(
      [
        createTimelineItem({
          id: 'f1',
          kind: 'fileChange',
          paths: ['src/a.dart', 'readme.md'],
        }),
        createTimelineItem({
          id: 'a1',
          kind: 'assistantText',
          text: '见 :codex-file-citation{path="src/a.dart" line=9} 与 `extra.txt`',
          phase: 'final_answer',
          edits: [
            {
              path: 'notes.md',
              op: 'replace',
              oldText: '旧',
              newText: '新',
              line: 2,
              baseline: null,
              status: '待确认',
            },
          ],
        }),
      ],
      'D:\\proj',
    )
    expect(files.map((f) => f.basename)).toEqual(expect.arrayContaining(['a.dart', 'readme.md', 'extra.txt', 'notes.md']))
    expect(files.find((f) => f.basename === 'a.dart')?.source).toBe('fileChange')
  })

  it('collects command patch paths', () => {
    const files = collectDeliveredFiles(
      [
        createTimelineItem({
          id: 'c1',
          kind: 'command',
          title: 'apply_patch *** Update File: notes.txt',
          text: 'Success. Updated the following files:\nM notes.txt\n',
        }),
      ],
      'D:\\proj',
    )
    expect(files.map((f) => f.basename)).toContain('notes.txt')
  })
})
