/// <reference types="electron-vite/node" />
import type { Worker } from 'node:worker_threads'
import createWorker from './math?nodeWorker'
import type { renderContent } from './math'

type Formula = ReturnType<typeof renderContent>

// One warm worker amortizes loading MathJax. Serialize jobs so a pathological
// expression can be terminated without losing work from another notebook.
export class FormulaWorker {
  private worker?: Worker
  private tail = Promise.resolve()

  render = (content: string) => {
    const job = this.tail.then(() => this.convert(content))
    this.tail = job.then(
      () => {},
      () => {}
    )
    return job
  }

  private convert(content: string) {
    const worker = (this.worker ??= createWorker({ resourceLimits: { maxOldGenerationSizeMb: 160 } }))
    return new Promise<Formula>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timeout)
        worker.off('message', complete)
        worker.off('error', failed)
        worker.off('exit', exited)
      }
      const failed = (error: Error) => {
        cleanup()
        this.close()
        reject(error)
      }
      const exited = () => failed(new Error('Board rendering stopped'))
      const timeout = setTimeout(
        () => failed(new Error('Simplify this content. Rendering timed out.')),
        5000
      )
      const complete = (result: { value: Formula } | { error: string }) => {
        cleanup()
        if ('error' in result) reject(new Error(result.error))
        else resolve(result.value)
      }
      worker.once('message', complete)
      worker.once('error', failed)
      worker.once('exit', exited)
      worker.postMessage({ content })
    })
  }

  close() {
    void this.worker?.terminate()
    this.worker = undefined
  }
}
