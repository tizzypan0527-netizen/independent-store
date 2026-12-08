import * as db from './db'
import { nowIso } from './lib/util'

// 内容变更历史：商品 / 页面 / 文章在保存前先存一份快照，
// 后台可以对比「改了什么」，也能把某一版文案恢复回去。
// 只跟踪内容和 SEO 相关字段，价格库存等业务数据不进历史，避免误恢复。

export type RevisionEntity = 'product' | 'page' | 'post'

export const ENTITY_TABLE: Record<RevisionEntity, string> = {
  product: 'products',
  page: 'pages',
  post: 'posts',
}

/** 每次保存都会对比这些列；只有真的变了才记一条历史 */
const SNAPSHOT_FIELDS: Record<RevisionEntity, string[]> = {
  product: [
    'name', 'slug', 'status', 'meta_title', 'meta_description', 'meta_keywords', 'h1',
    'short_description', 'content_html', 'key_points', 'faq', 'images',
  ],
  page: [
    'title', 'slug', 'status', 'meta_title', 'meta_description', 'meta_keywords', 'h1',
    'content_html', 'key_points', 'faq',
  ],
  post: [
    'title', 'slug', 'status', 'meta_title', 'meta_description', 'meta_keywords', 'h1',
    'excerpt', 'content_html', 'key_points', 'faq', 'cover_image', 'cover_alt',
  ],
}

/** 恢复时允许写回的列（不含 slug 和 status：避免恢复历史时把网址改回去或把文章下线） */
const RESTORE_FIELDS: Record<RevisionEntity, string[]> = {
  product: ['name', 'meta_title', 'meta_description', 'meta_keywords', 'h1', 'short_description', 'content_html', 'key_points', 'faq', 'images'],
  page: ['title', 'meta_title', 'meta_description', 'meta_keywords', 'h1', 'content_html', 'key_points', 'faq'],
  post: ['title', 'meta_title', 'meta_description', 'meta_keywords', 'h1', 'excerpt', 'content_html', 'key_points', 'faq', 'cover_image', 'cover_alt'],
}

export const FIELD_LABELS: Record<string, string> = {
  name: '名称',
  title: '标题',
  slug: 'URL 别名',
  status: '状态',
  meta_title: 'Meta 标题',
  meta_description: 'Meta 描述',
  meta_keywords: 'Meta 关键词',
  h1: 'H1',
  short_description: '短描述',
  excerpt: '摘要',
  content_html: '正文',
  key_points: '要点摘要',
  faq: 'FAQ',
  images: '图片',
  cover_image: '封面图',
  cover_alt: '封面 Alt',
}

const MAX_PER_ENTITY = 50

export interface Revision {
  id: number
  entity: RevisionEntity
  entityId: string
  label: string
  source: string
  changed: string[]
  createdAt: string
}

const rowOf = async (entity: RevisionEntity, id: string) =>
  db.get<db.Row>(`SELECT * FROM ${ENTITY_TABLE[entity]} WHERE id = ?`, id)

const labelOf = (row: db.Row) => String(row.name ?? row.title ?? '').slice(0, 200)

/** 把一行的跟踪字段整理成快照 */
function snapshotOf(entity: RevisionEntity, row: db.Row) {
  const out: Record<string, unknown> = {}
  for (const field of SNAPSHOT_FIELDS[entity]) out[field] = row[field] ?? ''
  return out
}

/**
 * 保存前调用：传入「修改前」的原始行，保存后再调用 finish。
 * 为了少写一次查询，这里在保存前抓取快照，保存后用同一份快照和当前行对比。
 */
export async function captureBefore(entity: RevisionEntity, id: string | undefined): Promise<db.Row | null> {
  if (!id) return null
  return (await rowOf(entity, id)) ?? null
}

/** 保存后调用：和快照对比，有变化就记一条历史 */
export async function recordRevision(
  entity: RevisionEntity,
  id: string,
  before: db.Row | null,
  source = 'save',
): Promise<Revision | null> {
  if (!before) return null
  const after = await rowOf(entity, id)
  if (!after) return null

  const snapshot = snapshotOf(entity, before)
  const changed: string[] = []
  for (const field of SNAPSHOT_FIELDS[entity]) {
    if (String(before[field] ?? '') !== String(after[field] ?? '')) changed.push(field)
  }
  if (!changed.length) return null

  // 只保留变化字段的旧值，恢复时也只写回这些字段
  const trimmed: Record<string, unknown> = {}
  for (const field of changed) trimmed[field] = snapshot[field]

  const createdAt = nowIso()
  await db.run(
    'INSERT INTO revisions (entity, entity_id, label, source, snapshot, changed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    entity, id, labelOf(before), source, JSON.stringify(trimmed), JSON.stringify(changed), createdAt,
  )
  // 每个对象最多保留最近 N 条，防止数据库无限增长
  await db.run(
    `DELETE FROM revisions WHERE entity = ? AND entity_id = ? AND id <= (
       SELECT MAX(id) FROM revisions WHERE entity = ? AND entity_id = ?) - ?`,
    entity, id, entity, id, MAX_PER_ENTITY,
  )
  return {
    id: (await db.get<{ id: number }>('SELECT MAX(id) AS id FROM revisions'))?.id ?? 0,
    entity,
    entityId: id,
    label: labelOf(before),
    source,
    changed,
    createdAt,
  }
}

export async function listRevisions(opts: { entity?: string; entityId?: string; limit?: number; offset?: number }) {
  const where: string[] = []
  const params: db.Param[] = []
  if (opts.entity) { where.push('entity = ?'); params.push(opts.entity) }
  if (opts.entityId) { where.push('entity_id = ?'); params.push(opts.entityId) }
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM revisions ${sql}`, ...params))?.n ?? 0
  const rows = await db.all<{
    id: number; entity: string; entity_id: string; label: string; source: string; changed: string; created_at: string
  }>(`SELECT * FROM revisions ${sql} ORDER BY id DESC LIMIT ? OFFSET ?`,
    ...params, Math.min(opts.limit ?? 50, 200), opts.offset ?? 0)

  return {
    total,
    items: rows.map<Revision>((r) => ({
      id: r.id,
      entity: r.entity as RevisionEntity,
      entityId: r.entity_id,
      label: r.label,
      source: r.source,
      changed: JSON.parse(r.changed || '[]') as string[],
      createdAt: r.created_at,
    })),
  }
}

/** 单条历史的对比结果：每个字段的旧值 / 当前值 */
export async function revisionDetail(id: number) {
  const row = await db.get<{ entity: string; entity_id: string; label: string; snapshot: string; changed: string; created_at: string }>(
    'SELECT * FROM revisions WHERE id = ?', id)
  if (!row) return null
  const entity = row.entity as RevisionEntity
  const current = await rowOf(entity, row.entity_id)
  const snapshot = JSON.parse(row.snapshot || '{}') as Record<string, unknown>
  const fields = (JSON.parse(row.changed || '[]') as string[]).map((field) => ({
    field,
    label: FIELD_LABELS[field] ?? field,
    before: snapshot[field] ?? '',
    current: current?.[field] ?? '',
  }))
  return {
    id,
    entity,
    entityId: row.entity_id,
    label: row.label,
    createdAt: row.created_at,
    exists: !!current,
    fields,
  }
}

/** 把某一版的内容字段写回去；恢复前也会再记一条历史，方便反悔 */
export async function restoreRevision(id: number) {
  const detail = await revisionDetail(id)
  if (!detail) return { ok: false, restored: 0, message: '历史记录不存在' }
  if (!detail.exists) return { ok: false, restored: 0, message: '原内容已被删除，无法恢复' }

  const entity = detail.entity
  const allowed = RESTORE_FIELDS[entity]
  const patch: Record<string, db.Param> = {}
  for (const field of detail.fields) {
    if (!allowed.includes(field.field)) continue
    patch[field.field] = String(field.before ?? '')
  }
  const fields = Object.keys(patch)
  if (!fields.length) return { ok: false, restored: 0, message: '这条记录没有可恢复的字段' }

  const before = await captureBefore(entity, detail.entityId)
  await db.run(
    `UPDATE ${ENTITY_TABLE[entity]} SET ${fields.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
    ...fields.map((f) => patch[f]), nowIso(), detail.entityId,
  )
  await recordRevision(entity, detail.entityId, before, 'restore')
  return { ok: true, restored: fields.length, message: `已恢复 ${fields.length} 个字段` }
}

export async function deleteRevisions(id?: number): Promise<void> {
  if (id) await db.run('DELETE FROM revisions WHERE id = ?', id)
  else await db.run('DELETE FROM revisions')
}
