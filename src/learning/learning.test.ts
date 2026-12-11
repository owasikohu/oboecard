import { expect, it } from 'vitest'
import { createDictionary, resetCard } from '../data'
import { grade, MAX_INTERVAL } from './scheduler'
import { emptyQueue, plan, SKIP_COOLDOWN } from './planner'
import { startSession, gradeSession, undoSession, skipSession, wakeSession, visibleSide } from './session'

const now = Date.parse('2026-12-31T23:55:00Z')
const rnd = () => 0
const card = (id: number) => resetCard({ id: String(id), front: `front ${id}`, back: `back ${id}` })
it('uses absolute times, four levels and bounded growth', () => {
  let c = card(1)
  const expected = [[1, 30], [2, 1440], [3, 4320], [3, 10080]]
  for (const [mastery, minutes] of expected) {
    c = grade(c, true, now)
    expect(c.mastery).toBe(mastery)
    expect(Date.parse(c.dueAt!)).toBe(now + minutes * 60_000)
    expect(grade(c, false, now)).toMatchObject({ mastery: 0, intervalMs: 300_000, streak: 0 })
  }
  for (let i = 0; i < 10; i++) c = grade(c, true, now)
  expect(c.intervalMs).toBe(MAX_INTERVAL)
  expect(grade(card(2), false, now).mastery).toBe(0)
  expect(grade(grade(card(2), false, now), true, now).mastery).toBe(1)
})
it('handles no cards, large new batches, and not-yet-due cards', () => {
  const future = grade(card(1), false, now)
  expect(plan([], emptyQueue(), now, rnd).card).toBeNull()
  expect(plan([future], emptyQueue(), now, rnd)).toEqual({ card: null, nextAt: now + 300_000 })
  expect(plan([future], emptyQueue(), now + 300_000, rnd).card).toBe(future)
  expect(plan([future], emptyQueue(), now + 6.048e8, rnd).card).toBe(future)
  const many = Array.from({ length: 100 }, (_, i) => card(i))
  const dictionary = createDictionary('100', many)
  let d = dictionary
  let s = startSession(d, now, rnd)
  const seen = new Set()
  for (let i = 0; i < many.length; i++) {
    expect(seen.has(s.cardId)).toBe(false)
    seen.add(s.cardId)
    const result = gradeSession(d, { ...s, revealed: true }, true, now, rnd)!
    d = result.dictionary
    s = result.session
  }
  expect(s.cardId).toBeNull()
})
it('prioritizes weak overdue cards without starving new cards', () => {
  const weak = grade(card(1), false, now - 60 * 60_000)
  const stronger = grade(card(2), true, now - 60 * 60_000)
  const fresh = card(3)
  const queue = emptyQueue()
  expect(plan([stronger, weak, fresh], queue, now, rnd).card).toBe(weak)
  expect(plan([weak, fresh], { ...queue, dueRun: 3 }, now, rnd).card).toBe(fresh)
  expect(plan([weak, fresh], { ...queue, dueRun: 3, misses: [true, true] }, now, rnd).card).toBe(weak)
  expect(plan([weak, fresh], { ...queue, dueRun: 5, misses: [true, true] }, now, rnd).card).toBe(fresh)
})
it.each([true, false])('undoes final-card grading (%s), restoring queue and allowing a new answer', correct => {
  const d = createDictionary('one', [card(1)])
  const s = startSession(d, now, rnd)
  expect(gradeSession(d, s, true, now, rnd)).toBeNull()
  const result = gradeSession(d, { ...s, revealed: true }, correct, now, rnd)!
  expect(result.session.cardId).toBeNull()
  expect(gradeSession(result.dictionary, result.session, correct, now, rnd)).toBeNull()
  const undone = undoSession(result.session)!
  expect(undone.dictionary).toEqual(d)
  expect(undone.session).toMatchObject({ cardId: s.cardId, queue: s.queue, revealed: true, undo: null })
  expect(gradeSession(undone.dictionary, undone.session, correct, now, rnd)).not.toBeNull()
})
it('holds a skipped card, then resumes without persisting a grade', () => {
  const d = createDictionary('one', [card(1)])
  const s = startSession(d, now, rnd)
  const skipped = skipSession(d, s, now, rnd)
  expect(d.cards[0].mastery).toBeNull()
  expect(skipped.cardId).toBeNull()
  expect(wakeSession(d, skipped, now + SKIP_COOLDOWN - 1, rnd).cardId).toBeNull()
  expect(wakeSession(d, skipped, now + SKIP_COOLDOWN, rnd).cardId).toBe(s.cardId)
  expect(visibleSide({ ...d, direction: 'back' }, false)).toBe('back')
  expect(visibleSide({ ...d, direction: 'back' }, true)).toBe('front')
})
