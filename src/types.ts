export type Card = {
  id: string
  front: string
  back: string
  correctCount: number
  incorrectCount: number
  lastReviewedAt: string | null
  bookmarked: boolean
}

export type Dictionary = {
  id: string
  name: string
  fileName?: string
  createdAt: string
  updatedAt: string
  cards: Card[]
}

export type ReviewFilter = 'unanswered' | 'incorrect' | 'correct' | 'all' | 'bookmarked'
export type AutoTtsMode = 'off' | 'front' | 'back' | 'both'

export type Settings = {
  selectedDictionaryId: string | null
  flipMode: 'normal' | 'always'
  shuffle: boolean
  ttsLanguage: 'auto' | 'ja' | 'en'
  ttsRate: number
  autoTtsMode: AutoTtsMode
  reviewFilter: ReviewFilter
}

export type AppData = {
  dictionaries: Dictionary[]
  settings: Settings
}
