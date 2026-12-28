import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
})

it(
  'renders Chinese nodes and architecture diagrams locally and identifies malformed syntax',
  { timeout: 15000 },
  async () => {
    const postMessage = vi.fn()
    vi.stubGlobal('self', { postMessage })
    await import('../src/renderer/src/components/conversation/diagram.worker')
    const draw = (data: string) => self.onmessage!(new MessageEvent('message', { data }))
    await draw('flowchart LR\n A[订单服务] --> B[(缓存)]')
    expect(postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ svg: expect.stringContaining('订单服务') }),
    )
    await draw('architecture-beta\n service api(server)[API]\n service db(database)[Data]\n api:R --> L:db')
    expect(postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ svg: expect.stringContaining('mermaid-architecture') }),
    )
    for (const [source, label] of [
      ['erDiagram\n CUSTOMER ||--o{ ORDERS : "拥有"', 'CUSTOMER'],
      ['stateDiagram-v2\n [*] --> 待审核\n 待审核 --> 已通过 : 批准', '待审核'],
      [
        'gantt\n dateFormat YYYY-MM-DD\n section 研发\n 前端 :a, 2027-03-01, 4d\n 后端 :b, 2027-03-01, 5d',
        '后端',
      ],
    ]) {
      await draw(source)
      expect(postMessage).toHaveBeenLastCalledWith(
        expect.objectContaining({ svg: expect.stringContaining(label) }),
      )
    }
    await draw('flowchart LR\n A[broken')
    expect(postMessage).toHaveBeenLastCalledWith({ error: expect.stringContaining('第 2 行') })
  },
)
