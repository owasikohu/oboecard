import type { AppData, AutoTtsMode, Card, Dictionary, ReviewFilter } from './types'

export const STORAGE_KEY = 'oboecard.appData.v1'

export const defaultData: AppData = {
  dictionaries: [],
  settings: {
    selectedDictionaryId: null,
    flipMode: 'normal',
    shuffle: true,
    ttsLanguage: 'auto',
    ttsRate: 1,
    autoTtsMode: 'off',
    reviewFilter: 'unanswered',
  },
}

export function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function createDictionary(name: string, cards: Card[] = [], fileName?: string): Dictionary {
  const now = new Date().toISOString()
  return { id: createId(), name: name.trim(), fileName, createdAt: now, updatedAt: now, cards }
}

export function selectCards(cards: Card[], filter: ReviewFilter): Card[] {
  switch (filter) {
    case 'unanswered': return cards.filter((card) => card.correctCount === 0 && card.incorrectCount === 0)
    case 'incorrect': return cards.filter((card) => card.incorrectCount > 0)
    case 'correct': return cards.filter((card) => card.correctCount > 0)
    case 'bookmarked': return cards.filter((card) => card.bookmarked)
    case 'all': return cards
  }
}

export function shuffled<T>(items: T[], random = Math.random): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1))
    ;[result[index], result[target]] = [result[target], result[index]]
  }
  return result
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

export function isAppData(value: unknown): value is AppData {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<AppData>
  if (!Array.isArray(candidate.dictionaries) || !candidate.settings || typeof candidate.settings !== 'object') return false
  const settings = candidate.settings as Record<string, unknown>
  const validSettings =
    (settings.selectedDictionaryId === null || isString(settings.selectedDictionaryId)) &&
    (settings.flipMode === 'normal' || settings.flipMode === 'always') &&
    typeof settings.shuffle === 'boolean' &&
    ['auto', 'ja', 'en'].includes(String(settings.ttsLanguage)) &&
    typeof settings.ttsRate === 'number' && Number.isFinite(settings.ttsRate) && settings.ttsRate >= 0.5 && settings.ttsRate <= 2 &&
    ['off', 'front', 'back', 'both'].includes(String(settings.autoTtsMode)) &&
    ['unanswered', 'incorrect', 'correct', 'all', 'bookmarked'].includes(String(settings.reviewFilter))
  if (!validSettings) return false

  return candidate.dictionaries.every((dictionary) => {
    if (!dictionary || typeof dictionary !== 'object') return false
    const item = dictionary as Record<string, unknown>
    return isString(item.id) && isString(item.name) && isString(item.createdAt) && isString(item.updatedAt) &&
      (item.fileName === undefined || isString(item.fileName)) && Array.isArray(item.cards) &&
      item.cards.every((card) => {
        if (!card || typeof card !== 'object') return false
        const entry = card as Record<string, unknown>
        return isString(entry.id) && isString(entry.front) && isString(entry.back) &&
          typeof entry.correctCount === 'number' && Number.isInteger(entry.correctCount) && entry.correctCount >= 0 &&
          typeof entry.incorrectCount === 'number' && Number.isInteger(entry.incorrectCount) && entry.incorrectCount >= 0 &&
          (entry.lastReviewedAt === null || isString(entry.lastReviewedAt)) && typeof entry.bookmarked === 'boolean'
      })
  })
}

export function parseAppData(value: unknown): AppData | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as { settings?: Record<string, unknown> }
  if (!candidate.settings) return null
  const settings = { ...candidate.settings }
  if (settings.autoTtsMode === undefined) settings.autoTtsMode = settings.autoTts === true ? 'both' : 'off'
  if (settings.ttsRate === undefined) settings.ttsRate = 1
  const migrated = { ...value, settings }
  return isAppData(migrated) ? migrated : null
}

export function shouldAutoRead(mode: AutoTtsMode, side: 'front' | 'back'): boolean {
  return mode === 'both' || mode === side
}

export function recordAnswer(card: Card, correct: boolean, filter: ReviewFilter, reviewedAt: string): Card {
  return {
    ...card,
    correctCount: card.correctCount + (correct ? 1 : 0),
    incorrectCount: correct && filter === 'incorrect'
      ? 0
      : card.incorrectCount + (correct ? 0 : 1),
    lastReviewedAt: reviewedAt,
  }
}

export function loadData(storage: Pick<Storage, 'getItem'> = localStorage): AppData {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) return defaultData
    const parsed: unknown = JSON.parse(raw)
    return parseAppData(parsed) ?? defaultData
  } catch {
    return defaultData
  }
}

export function saveData(data: AppData, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(data))
}
