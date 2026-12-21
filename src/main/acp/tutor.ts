import type { Provider, TutorState, TutorStatus } from '../../shared/types'
import type { CanvasServer } from '../mcp/server'
import type { Sessions } from '../storage/sessions'
import { antigravity, claude, findCommand } from './agent'
import { AcpClient, type Config, type Turn } from './client'

const kinds = { antigravity, claude }

/** The tutor, whichever program runs it. A turn that has begun stays with the one it began with. */
export class Tutor {
  private clients: Record<Provider, AcpClient>
  private configs: Partial<Record<Provider, Config>> = {}
  /** What to use until the student chooses. */
  private found: Provider = 'antigravity'
  private looking?: Promise<void>
  onStatus = (_status: TutorStatus) => {}
  /** The provider or what it offers has changed. */
  onConfig = () => {}

  constructor(
    root: string,
    server: CanvasServer,
    private store: Sessions
  ) {
    const client = (provider: Provider) => {
      const made = new AcpClient(kinds[provider], root, server, () => store.lastSession(provider))
      made.onStatus = () => {
        if (provider === this.provider) this.onStatus(this.status)
      }
      made.onConfig = (config) => {
        this.configs[provider] = config
        this.onConfig()
      }
      return made
    }
    this.clients = { antigravity: client('antigravity'), claude: client('claude') }
  }

  get provider(): Provider {
    return this.store.settings.value.provider ?? this.found
  }
  get status(): TutorStatus {
    const state: TutorState = this.clients[this.provider].status
    return { ...state, provider: this.provider }
  }
  get config(): Config {
    return this.configs[this.provider] ?? []
  }

  /** The provider to use now, once it is known which are installed. */
  async settled() {
    await this.looking
    return this.provider
  }

  private async look() {
    if (this.store.settings.value.provider) return
    const before = this.provider
    search: for (const isThorough of [false, true])
      for (const kind of [antigravity, claude])
        if (await findCommand(kind, isThorough)) {
          this.found = kind.provider
          break search
        }
    if (this.provider !== before) this.onConfig()
  }

  async check() {
    this.looking ??= this.look().finally(() => (this.looking = undefined))
    await this.clients[await this.settled()].check()
    return this.status
  }

  async warm() {
    await this.clients[await this.settled()].warm()
  }

  signIn() {
    return this.clients[this.provider].signIn()
  }

  /** Ends the process of a tutor that is no longer in use, once it is done. */
  private async retire(provider: Provider) {
    await this.clients[provider].settled()
    if (provider !== this.provider) this.clients[provider].leave()
  }

  async choose(provider: Provider) {
    const before = this.provider
    const saved = this.store.settings.update({ provider })
    if (provider !== before) {
      void this.retire(before)
      this.onConfig()
      await this.check()
    }
    await saved
  }

  async run(provider: Provider, turn: Turn) {
    try {
      return await this.clients[provider].run(turn)
    } finally {
      void this.retire(provider)
    }
  }

  async close() {
    await Promise.all(Object.values(this.clients).map((client) => client.close()))
  }
}
