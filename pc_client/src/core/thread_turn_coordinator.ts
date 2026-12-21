export type TurnPhase = 'idle' | 'running' | 'stopping'

export class ThreadTurnCoordinator {
  threadId: string | null = null
  turnId: string | null = null
  phase: TurnPhase = 'idle'
  queued: string[] = []

  startThread(id: string): void {
    this.threadId = id
  }

  clearThread(): void {
    this.threadId = null
    this.turnId = null
    this.phase = 'idle'
  }

  beginTurn(turnId: string): void {
    this.turnId = turnId
    this.phase = 'running'
  }

  completeTurn(): string | null {
    this.turnId = null
    this.phase = 'idle'
    return this.queued.shift() ?? null
  }

  queue(text: string): void {
    this.queued.push(text)
  }

  takeQueuedBackToComposer(): string {
    const text = this.queued.join('\n')
    this.queued = []
    return text
  }
}
