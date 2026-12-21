import { randomUUID } from 'node:crypto'
import type { CanvasCommand, CanvasResult, Message, Notebook, TurnRequest, TutorEvent } from '../shared/types'
import { seenInk, type Memory } from './acp/context'
import { TurnActivity } from './acp/activity'
import { duringTurn, tutorError } from './acp/client'
import type { Tutor } from './acp/tutor'
import type { Sessions } from './storage/sessions'

interface Active {
  turnId: string
  text: string
  activity: TurnActivity
  controller: AbortController
  finished?: Promise<void>
}

export class Turns {
  private active = new Map<string, Active>()
  constructor(
    private store: Sessions,
    private tutor: Tutor,
    private canvas: (
      notebookId: string,
      turnId: string,
      command: CanvasCommand,
      signal: AbortSignal
    ) => Promise<CanvasResult>,
    private emit: (event: TutorEvent) => void
  ) {}

  withActive(book: Notebook) {
    const turn = this.active.get(book.id)
    if (turn) book.activeTurn = { turnId: turn.turnId, text: turn.text, activity: turn.activity.current }
    return book
  }

  async send(request: TurnRequest) {
    const { notebookId, turnId, text } = request
    if (this.active.has(notebookId)) throw new Error('A turn is already running')
    const controller = new AbortController()
    const activity = new TurnActivity((value) => {
      if (!controller.signal.aborted) this.emit({ notebookId, turnId, type: 'activity', activity: value })
    })
    const active: Active = { turnId, text: '', controller, activity }
    this.active.set(notebookId, active)
    // Escape can arrive while the message is being made durable. Let that
    // write finish in queue order, but release the card immediately.
    const cancelBeforeStart = () => {
      this.active.delete(notebookId)
      this.emit({ notebookId, turnId, type: 'cancelled', message: null })
    }
    controller.signal.addEventListener('abort', cancelBeforeStart, { once: true })
    this.emit({ notebookId, turnId, type: 'activity', activity: activity.current })
    try {
      const context = await this.store.append(notebookId, {
        id: turnId,
        author: 'student',
        text,
        createdAt: Date.now()
      })
      if (controller.signal.aborted) return
      controller.signal.removeEventListener('abort', cancelBeforeStart)
      active.finished = this.run(request, active, context).finally(() => {
        controller.abort()
        this.active.delete(notebookId)
      })
    } catch (error) {
      if (this.active.get(notebookId) === active) this.active.delete(notebookId)
      throw error
    }
  }

  private async run(request: TurnRequest, active: Active, context: Awaited<ReturnType<Sessions['append']>>) {
    const { notebookId, turnId } = request
    const ids = { notebookId, turnId }
    const { signal } = active.controller
    let memory: Memory | undefined
    const problems = new Set<string>()
    try {
      try {
        const provider = await duringTurn(signal, this.tutor.settled())
        const { sessionFor, ...past } = context
        const reply = await this.tutor.run(provider, {
          request,
          ...past,
          sessionId: sessionFor(provider),
          mode: this.store.settings.value.mode,
          ...this.store.settings.choice(provider),
          signal,
          activity: active.activity,
          persist: (id) => this.store.setSession(notebookId, id, provider),
          dispatch: async (command, call) => {
            const result = await this.canvas(notebookId, turnId, command, call ? AbortSignal.any([signal, call]) : signal)
            if (result.ok && result.type === 'placed' && command.type === 'place' && command.role === 'problem')
              problems.add(result.objectId)
            if (result.ok && result.type === 'removed') problems.delete(result.objectId)
            return result
          },
          text: (text) => {
            active.text = text
            this.emit({ ...ids, type: 'text', text })
          }
        })
        active.text = reply.text
        memory = reply.memory
      } catch (error) {
        if (!signal.aborted) throw error
      }
      const message: Message = { id: randomUUID(), author: 'tutor', text: active.text, createdAt: Date.now() }
      if (problems.size) message.problems = [...problems]
      if (message.text) await this.store.append(notebookId, message, signal.aborted ? undefined : memory)
      if (signal.aborted) this.emit({ ...ids, type: 'cancelled', message: message.text ? message : null })
      else this.emit({ ...ids, type: 'done', message, seenInk: seenInk(memory) })
    } catch (error) {
      this.emit({ ...ids, type: 'error', error: tutorError(error).kind })
    }
  }

  cancel(turnId: string) {
    for (const turn of this.active.values()) if (turn.turnId === turnId) turn.controller.abort()
  }

  async stop(id: string) {
    const active = this.active.get(id)
    active?.controller.abort()
    await active?.finished
  }

  async stopAll() {
    await Promise.all([...this.active.keys()].map((id) => this.stop(id)))
  }

  async close() {
    await Promise.all([this.stopAll(), this.tutor.close()])
  }
}
