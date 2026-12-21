import type { Provider, TutorState, TutorStatus } from '../../shared/types'
import type { CanvasServer } from '../mcp/server'
import type { Sessions } from '../storage/sessions'
import { antigravity, claude, findCommand, stopAsking, type AgentKind } from './agent'
import { AcpClient, type Config, type Turn } from './client'

const kinds = { antigravity, claude }

async function installed(isThorough: boolean) {
  const paths = await Promise.all(Object.values(kinds).map((kind) => findCommand(kind, isThorough)))
  return Object.values(kinds).flatMap(({ provider }, i) => (paths[i] ? [provider] : []))
}

/** The tutor, whichever program runs it. A turn that has begun stays with the one it began with. */
export class Tutor {
  private clients: Record<Provider, AcpClient>
  private configs: Partial<Record<Provider, Config>> = {}
  /** What to use until the student picks one: the only one that is installed. */
  private found: Provider = 'antigravity'
  /** What the student has to pick from, if there is not just one. */
  private choice?: Extract<TutorStatus, { state: 'choose' }>
  private isUsed = false
  /** No window is open. */
  private isAway = false
  private looking?: Promise<void>
  onStatus = (_status: TutorStatus) => {}
  /** The provider or what it offers has changed. */
  onConfig = () => {}

  constructor(
    private root: string,
    server: CanvasServer,
    private store: Sessions
  ) {
    const client = (provider: Provider) => {
      const made = new AcpClient(kinds[provider], root, server, () => store.lastSession(provider))
      made.onStatus = () => {
        if (provider === this.provider) this.onStatus(this.status)
      }
      made.onSignedIn = () => void this.check()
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
  /** It is for the student to say which one to use. */
  get isOpen() {
    return !!this.choice && !this.store.settings.value.provider
  }
  get status(): TutorStatus {
    if (this.choice && this.isOpen) return this.choice
    const state: TutorState = this.clients[this.provider].status
    return { ...state, provider: this.provider }
  }
  get config(): Config {
    return (!this.isOpen && this.configs[this.provider]) || []
  }

  /** The provider to use now, once it is known which are installed. */
  async settled() {
    await this.looking
    return this.provider
  }

  private async look() {
    if (this.store.settings.value.provider) return
    const quick = await installed(false)
    this.offer(quick.length ? quick : await installed(true))
    // The other may be where only the student's shell finds it. This one need not wait for that.
    if (quick.length === 1) void installed(true).then((all) => this.offer(all))
  }

  private offer(all: Provider[]) {
    // Too late to ask: the conversation has begun.
    if (this.store.settings.value.provider || this.isUsed) return
    const before = [this.provider, this.isOpen]
    this.choice = all.length === 1 ? undefined : { state: 'choose', isInstalled: all.length > 1 }
    if (all[0] && !all.includes(this.found)) this.found = all[0]
    if (this.provider === before[0] && this.isOpen === before[1]) return
    this.onConfig()
    this.onStatus(this.status)
  }

  /** Without a window nothing needs the tutor, once it has finished its reply. Its processes are large. */
  async pause() {
    this.isAway = true
    await this.retire(this.provider)
  }

  async check() {
    this.looking ??= this.look().finally(() => (this.looking = undefined))
    const provider = await this.settled()
    if (this.isOpen) this.onStatus(this.status)
    else {
      await this.clients[provider].check()
      void this.tidy(provider)
    }
    return this.status
  }

  /** A notebook was opened. */
  async open() {
    this.isAway = false
    await this.warm()
  }

  /** The student will probably say something next. */
  async warm() {
    if (this.isAway) return
    const provider = await this.settled()
    if (this.isOpen) return
    await this.clients[provider].warm()
    // The window may have closed meanwhile, or the tutor changed.
    await this.retire(provider)
  }

  signIn() {
    return this.clients[this.provider].signIn()
  }

  /** Ends the process of a tutor that is no longer in use, once it is done. */
  private async retire(provider: Provider) {
    await this.clients[provider].settled()
    if (provider !== this.provider) this.clients[provider].leave()
    else if (this.isAway) this.clients[provider].rest()
  }

  /** Has the provider delete what it still keeps of deleted notebooks. What fails is tried again the next time. */
  private async forget(provider: Provider) {
    const ids = this.store.abandoned(provider)
    if (!ids.length || provider !== this.provider || this.clients[provider].status.state !== 'ready') return
    try {
      await this.clients[provider].forget(ids)
      await this.store.forget(provider, ids)
    } catch (error) {
      console.error(error)
    }
  }

  private async tidy(provider: Provider) {
    await this.forget(provider)
    await this.retire(provider)
  }

  async choose(provider: Provider) {
    const { provider: before, isOpen: wasOpen } = this
    const saved = this.store.settings.update({ provider })
    if (provider !== before) void this.retire(before)
    if (provider !== before || wasOpen) {
      this.onConfig()
      if (provider === before && this.clients[provider].status.state === 'ready') this.onStatus(this.status)
      else await this.check()
    }
    await saved
  }

  async run(provider: Provider, turn: Turn) {
    this.isUsed = true
    try {
      return await this.clients[provider].run(turn)
    } finally {
      void this.tidy(provider)
    }
  }

  async close() {
    stopAsking()
    // Usually done in a moment. Quitting does not wait for more.
    let timer: NodeJS.Timeout | undefined
    await Promise.race([this.forget(this.provider), new Promise((resolve) => (timer = setTimeout(resolve, 2000)))])
    clearTimeout(timer)
    await Promise.all(Object.values(this.clients).map((client) => client.close()))
    const { inUse } = this.store
    for (const kind of Object.values<AgentKind>(kinds)) if (inUse) await kind.sweep?.(this.root, inUse).catch(console.error)
  }
}
