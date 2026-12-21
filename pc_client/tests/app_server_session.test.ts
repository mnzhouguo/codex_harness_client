import { describe, expect, it } from 'vitest'
import { ThreadTurnCoordinator } from '../src/core/thread_turn_coordinator'

describe('app_server_session coordinator', () => {
  it('clears thread id on runtime restart semantics', () => {
    const c = new ThreadTurnCoordinator()
    c.startThread('t1')
    c.beginTurn('u1')
    c.clearThread()
    expect(c.threadId).toBeNull()
    expect(c.phase).toBe('idle')
  })
})
