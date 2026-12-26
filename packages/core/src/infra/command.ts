import { createHash } from 'node:crypto'
import { createServer, type ListenOptions } from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { SanjiError } from './errors.ts'

const readers = new Set(['list', 'lookup', 'status', 'handoff', 'search', 'context', 'doctor'])

function endpoint(root: string): ListenOptions {
  const absolute = path.resolve(root)
  const key = createHash('sha256').update(process.platform === 'linux' ? absolute : absolute.toLowerCase()).digest('hex')
  if (process.platform === 'win32') return { path: '\\\\.\\pipe\\sanji-' + key }
  if (process.platform === 'linux') return { path: '\0sanji-' + key }
  return { host: '127.0.0.1', port: 49152 + parseInt(key.slice(0, 4), 16) % 16384, exclusive: true }
}

export async function runCommand<T>(root: string, name: string, fn: () => Promise<T>, timeoutMs = 15000): Promise<T> {
  if (readers.has(name)) return fn()
  const address = endpoint(root)
  const deadline = performance.now() + timeoutMs
  for (;;) {
    // 只占用本机端点，进程退出由内核释放，不交换数据也不向宿主目录写锁文件。
    const server = createServer(socket => socket.destroy())
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(address, resolve)
      })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
      if (performance.now() >= deadline) throw new SanjiError('CONFLICT', '等待写入超时：' + root, '稍后重试')
      await delay(15 + Math.random() * 35)
      continue
    }
    try {
      return await fn()
    } finally {
      server.close()
    }
  }
}
