// @sanji/core 唯一对外面

// 运行时上下文（工具层注入数据根与 fs）
export { runCommand } from './infra/command.ts'
export { runInContext, ctxDataRoot, ctxFS } from './infra/context.ts'
export type { FsLike, FsStat, FsDirEntry, SandboxLike, FsWriteIntent } from './infra/context.ts'

// 数据根目录名的正本
// DATA_ROOT_DIR_RE 是 dataRootDir 值卫生的唯一判据，不出门会让 preset 另写一条规则，
// 两份规则结论不一致，'C:' / 'a:b' 会拼成 mkdir 必失败的数据根名字
export { DATA_ROOT_DIR, DATA_ROOT_DIR_RE } from './infra/paths.ts'
// entityDir 不导出，渲染目录要用引擎交出的 r.dir 而不是按 yaml 的 name 重算

// 错误
export { SanjiError, isSanjiError, formatSanjiError } from './infra/errors.ts'
export type { SanjiErrorCode } from './infra/errors.ts'

// 类型
export type { SanjiEntity, Source, EventLogEntry, SanjiEventType, EntryInfo } from './domain/entity.ts'
export type { ConsumerInfo } from './domain/relations.ts'
export type { ListRow } from './app/list.ts'
export type { StatusResult, StatusOpts, DecisionEvent } from './app/status.ts'
export type { LookupOpts, LookupScope, LookupRole, LookupHit, LookupGroup, LookupResult } from './app/lookup.ts'
export type { MarkResult, UpdateInput, UpdateResult, UpdateChanges, EntityStatus } from './app/mark.ts'
export type { InitResult } from './app/init.ts'
export type { NoteResult, NoteKind, NoteOrigin } from './app/note.ts'

// 用例
export { initCmd } from './app/init.ts'
export { listCmd, countByStatus } from './app/list.ts'
export { statusCmd, humanizeSince } from './app/status.ts'
export { lookupCmd } from './app/lookup.ts'
export { markCmd, updateCmd } from './app/mark.ts'
// NOTE_KINDS 必须出门，preset 的 tools.ts 零运行时依赖，靠 tests/tools.test.ts 与手写 enum 对齐
export { noteCmd, NOTE_KINDS } from './app/note.ts'

// 视图模型（派生快照，不是账本的一部分）
export { buildViewModel, writeViewModel, VIEW_FILE_NAME } from './app/view.ts'
export type { ViewModel, ViewEntity } from './app/view.ts'

// scanEntities 也供工作区的实体快照及状态桥接复用。
export { scanEntities, loadEntity } from './domain/entity.ts'

export { createDocument, documentInventory, handoffSummary, readCatalog, scaffold } from './app/documents.ts'
export { searchMarkdown } from './app/markdown.ts'

export { topicContext } from './app/topic.ts'
export { reviseDocument, checkRelations } from './app/relations.ts'
