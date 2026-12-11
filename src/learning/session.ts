import type { Card, Dictionary } from '../types'
import { emptyQueue, plan, SKIP_COOLDOWN, type Queue } from './planner'
import { grade } from './scheduler'

type Undo = { dictionary: Dictionary; cardId: string; queue: Queue }
export type Session = { cardId: string | null; revealed: boolean; queue: Queue; undo: Undo | null; nextAt: number }

function advance(dictionary: Dictionary | null, session: Session, now: number, random: () => number): Session {
  const { card, nextAt } = plan(dictionary?.cards ?? [], session.queue, now, random)
  return { ...session, cardId: card?.id ?? null, revealed: false, nextAt }
}

export function startSession(dictionary: Dictionary | null, now: number, random = Math.random) {
  return advance(dictionary, { cardId: null, revealed: false, nextAt: Infinity, undo: null, queue: emptyQueue() }, now, random)
}

export function gradeSession(dictionary: Dictionary, session: Session, correct: boolean, now: number, random = Math.random) {
  const current = dictionary.cards.find(card => card.id === session.cardId)
  if (!session.revealed || !current) return null
  const updated = { ...dictionary, updatedAt: new Date(now).toISOString(),
    cards: dictionary.cards.map(card => card === current ? grade(card, correct, now) : card) }
  const queue = { ...session.queue, dueRun: current.mastery === null ? 0 : session.queue.dueRun + 1,
    misses: [...session.queue.misses, !correct].slice(-5) }
  const undo = { dictionary, queue: session.queue, cardId: current.id }
  return { dictionary: updated, session: advance(updated, { ...session, queue, undo }, now, random) }
}

export function undoSession(session: Session) {
  if (!session.undo) return null
  const { dictionary, cardId, queue } = session.undo
  // After Undo the restored card is intentionally in view; nextAt is used only when no card is shown.
  return { dictionary, session: { cardId, queue, revealed: true, undo: null, nextAt: Infinity } }
}

export function skipSession(dictionary: Dictionary, session: Session, now: number, random = Math.random) {
  if (!session.cardId) return session
  const skipped = new Map([...session.queue.skipped].filter(([, until]) => until > now))
  skipped.set(session.cardId, now + SKIP_COOLDOWN)
  return advance(dictionary, { ...session, undo: null, queue: { ...session.queue, skipped } }, now, random)
}

export function wakeSession(dictionary: Dictionary | null, session: Session, now: number, random = Math.random): Session {
  return session.cardId ? session : advance(dictionary, session, now, random)
}

export function visibleSide(dictionary: Dictionary, revealed: boolean): 'front' | 'back' {
  if (!revealed) return dictionary.direction
  return dictionary.direction === 'front' ? 'back' : 'front'
}

export function visibleText(card: Card, dictionary: Dictionary, revealed: boolean) {
  return card[visibleSide(dictionary, revealed)]
}
