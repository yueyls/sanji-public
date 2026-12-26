import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { initCmd } from '../src/app/init.ts'
import { lookupCmd } from '../src/app/lookup.ts'
import { updateCmd } from '../src/app/mark.ts'
import { statusCmd } from '../src/app/status.ts'
import { runInContext } from '../src/infra/context.ts'
import { makeFakeFs } from './helpers/fake-fs.ts'

test('project / scope 可组合检索、追踪变更与清除，不覆盖同 ID 旧实体', async () => {
  const fs = makeFakeFs()
  fs.lstat = fs.stat
  const root = path.resolve('mock-root')
  const id = await runInContext(root, fs, undefined, async () => {
    const { entity, dir } = await initCmd({ name: '生成器', project: ' 项目A ', scope: '配色、材质' })
    const id = entity.id
    fs.seed(path.join(path.dirname(dir), '历史--' + id, 'entity.yaml'),
      'id: ' + id + '\nname: 旧任务\nproject: 历史\nscope: 配色\nstatus: active\nevent_log: []\n')
    const result = await lookupCmd({ query: '项目a 配色', scope: 'entity' })
    assert.deepEqual(result.groups[0].hits.map(h => [h.entityId, h.project, h.scope]), [[id, '项目A', '配色、材质']])
    await updateCmd({ id, scope: '主题', project: null, reason: '调整维护范围' })
    const fresh = (await statusCmd(id)).entity
    assert.equal(fresh.scope, '主题')
    assert.ok(!('project' in fresh))
    assert.deepEqual(fresh.event_log.at(-1)?.detail?.changes, {
      project: { from: '项目A', to: null }, scope: { from: '配色、材质', to: '主题' },
    })
    await assert.rejects(updateCmd({ id, scope: ' 主题 ', reason: '不变' }), /没有字段实际变化/)
    await assert.rejects(updateCmd({ id, project: 'a\nb', reason: '异常' }), /单行/)
    await assert.rejects(initCmd({ name: '生成器', scope: '  ' }), /非空/)
    return id
  }, 'current')
  await runInContext(root, fs, undefined, async () => {
    assert.equal((await statusCmd(id)).entity.project, '历史')
  }, 'named')
})
