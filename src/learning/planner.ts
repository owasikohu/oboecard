import type { Card } from '../types'

export const SKIP_COOLDOWN = 30_000
export type Queue = { skipped: ReadonlyMap<string, number>; dueRun: number; misses: readonly boolean[] }
export const emptyQueue = (): Queue => ({ skipped: new Map(), dueRun: 0, misses: [] })

export function plan(cards: readonly Card[], queue: Queue, now: number, random = Math.random) {
  const due: Card[] = []
  const unseen: Card[] = []
  let nextAt = Infinity
  for (const card of cards) {
    const dueAt = card.dueAt ? Date.parse(card.dueAt) : -Infinity
    const available = Math.max(dueAt, queue.skipped.get(card.id) ?? -Infinity)
    if (available > now) { nextAt = Math.min(nextAt, available); continue }
    if (card.mastery === null) unseen.push(card)
    else due.push(card)
  }
  const pick = (list: Card[]) => list.length ? list[Math.floor(random() * list.length)] : null
  const quota = queue.misses.filter(Boolean).length >= 2 ? 5 : 3
  if (unseen.length && (!due.length || queue.dueRun >= quota)) return { card: pick(unseen), nextAt }
  due.sort((a, b) => a.mastery! - b.mastery! || Date.parse(a.dueAt!) - Date.parse(b.dueAt!))
  const first = due[0]
  return { card: first ? pick(due.filter(card => card.mastery === first.mastery && card.dueAt === first.dueAt)) : null, nextAt }
}
