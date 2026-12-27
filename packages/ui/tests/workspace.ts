import assert from 'node:assert/strict'

export const workspace = { cwd: 'C:/project', dataRoot: '.sanji' }
export const useProjection = (key: string) => key === 'workingDirectory' ? workspace.cwd : null

export function relative(location: { path: string, hostId?: string }) {
  assert.equal(location.hostId, undefined)
  assert.match(location.path, /^C:\/project(?:\/|$)/)
  return location.path.slice(workspace.cwd.length + 1) || '.'
}

export function withWorkspace(face: Record<string, any>, active = workspace) {
  return {
    ...face,
    useProjection,
    readView: (source?: string) => face.readView(source, active),
    openFile: (path: string) => face.openFile(path, undefined, active),
    watch: (notify: () => void, root?: string) => face.watch(notify, root, active),
  }
}
