import type { AppData, AutoTtsMode, Card, Dictionary, Side } from './types'

export const STORAGE_KEY = 'oboecard.appData.v2'
export const defaultData: AppData = {
  version: 2,
  dictionaries: [],
  settings: { selectedDictionaryId: null, ttsLanguage: 'auto', ttsRate: 1, autoTtsMode: 'off' },
}

export function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function resetCard(card: Pick<Card, 'id' | 'front' | 'back'>): Card {
  const { id, front, back } = card
  return { id, front, back, mastery: null, intervalMs: 0, dueAt: null, lastReviewedAt: null, streak: 0 }
}

export function createDictionary(name: string, cards: Card[] = [], fileName?: string): Dictionary {
  const now = new Date().toISOString()
  return { id: createId(), name: name.trim(), fileName, createdAt: now, updatedAt: now, direction: 'front', cards }
}

const obj = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const str = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const instant = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function validCard(card: unknown): card is Card {
  if (!obj(card) || !str(card.id) || !str(card.front) || !str(card.back) || !integer(card.intervalMs) || !integer(card.streak)) return false
  if (card.mastery === null) return card.intervalMs === 0 && card.dueAt === null && card.lastReviewedAt === null && card.streak === 0
  return [0, 1, 2, 3].some(level => level === card.mastery) && card.intervalMs > 0 &&
    instant(card.dueAt) && instant(card.lastReviewedAt) &&
    Date.parse(card.dueAt) - Date.parse(card.lastReviewedAt) === card.intervalMs &&
    (card.mastery === 0 ? card.streak === 0 : card.streak > 0)
}

function validDictionary(value: unknown): value is Dictionary {
  if (!obj(value) || !str(value.id) || !str(value.name) || !instant(value.createdAt) || !instant(value.updatedAt) ||
      (value.fileName !== undefined && !str(value.fileName)) || (value.direction !== 'front' && value.direction !== 'back')) return false
  const cards = value.cards
  return Array.isArray(cards) && cards.every(validCard) && new Set(cards.map(card => card.id)).size === cards.length
}

export function parseAppData(value: unknown): AppData | null {
  if (!obj(value) || value.version !== 2 || !obj(value.settings) || !Array.isArray(value.dictionaries)) return null
  const { selectedDictionaryId, ttsLanguage, ttsRate, autoTtsMode } = value.settings
  if ((selectedDictionaryId !== null && !str(selectedDictionaryId)) ||
      (ttsLanguage !== 'auto' && ttsLanguage !== 'ja' && ttsLanguage !== 'en') ||
      typeof ttsRate !== 'number' || !Number.isFinite(ttsRate) || ttsRate < 0.5 || ttsRate > 2 ||
      (autoTtsMode !== 'off' && autoTtsMode !== 'front' && autoTtsMode !== 'back' && autoTtsMode !== 'both')) return null
  const dictionaries = value.dictionaries
  if (!dictionaries.every(validDictionary)) return null
  const ids = new Set(dictionaries.map(item => item.id))
  if (ids.size !== dictionaries.length || (selectedDictionaryId !== null && !ids.has(selectedDictionaryId))) return null
  return { version: 2, dictionaries, settings: { selectedDictionaryId, ttsLanguage, ttsRate, autoTtsMode } }
}

export function shouldAutoRead(mode: AutoTtsMode, side: Side): boolean {
  return mode === 'both' || mode === side
}

export function loadData(storage: Pick<Storage, 'getItem'> = localStorage): AppData {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    return raw === null ? defaultData : parseAppData(JSON.parse(raw)) ?? defaultData
  } catch { return defaultData }
}

export function saveData(data: AppData, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(data))
}
