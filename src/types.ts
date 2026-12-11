export type Side = 'front' | 'back'
export type Mastery = null | 0 | 1 | 2 | 3
export type Card = {
  id: string
  front: string
  back: string
  mastery: Mastery
  intervalMs: number
  dueAt: string | null
  lastReviewedAt: string | null
  streak: number
}
export type Dictionary = {
  id: string
  name: string
  fileName?: string
  createdAt: string
  updatedAt: string
  direction: Side
  cards: Card[]
}
export type AutoTtsMode = 'off' | Side | 'both'
export type Settings = {
  selectedDictionaryId: string | null
  ttsLanguage: 'auto' | 'ja' | 'en'
  ttsRate: number
  autoTtsMode: AutoTtsMode
}
export type AppData = { version: 2; dictionaries: Dictionary[]; settings: Settings }
