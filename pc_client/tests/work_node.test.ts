import { describe, expect, it } from 'vitest'
import { assertWorkBase } from '../src/main/work_node'

describe('work_node', () => {
  it('rejects non-https remote work platform', () => {
    expect(() => assertWorkBase('http://example.com')).toThrow(/HTTPS/)
  })

  it('allows local work platform over http', () => {
    expect(() => assertWorkBase('http://127.0.0.1:3781')).not.toThrow()
  })
})
