export type SearchParams = Promise<Record<string, string | string[] | undefined>>

export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''

export function catalogQuery(sp: Record<string, string | string[] | undefined>) {
  const q = one(sp.q).slice(0, 100)
  const sort = one(sp.sort)
  const page = Math.max(1, Number.parseInt(one(sp.page), 10) || 1)
  return { q, sort, page }
}
