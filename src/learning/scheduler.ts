import type { Card, Mastery } from '../types'

const MINUTE = 60_000
const DAY = 1440 * MINUTE
export const MAX_INTERVAL = 90 * DAY

export function grade(card: Card, correct: boolean, now: number): Card {
  let mastery: Exclude<Mastery, null>
  let intervalMs: number
  if (!correct) { mastery = 0; intervalMs = 5 * MINUTE }
  else if (card.mastery === null || card.mastery === 0) { mastery = 1; intervalMs = 30 * MINUTE }
  else if (card.mastery === 1) { mastery = 2; intervalMs = DAY }
  else if (card.mastery === 2) { mastery = 3; intervalMs = 3 * DAY }
  else { mastery = 3; intervalMs = Math.min(MAX_INTERVAL, Math.max(7 * DAY, 2 * card.intervalMs)) }
  return {
    ...card, mastery, intervalMs, streak: correct ? card.streak + 1 : 0,
    lastReviewedAt: new Date(now).toISOString(), dueAt: new Date(now + intervalMs).toISOString(),
  }
}
