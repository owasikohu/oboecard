import { describe, expect, it } from 'vitest'
import { defaultData, isAppData, loadData, parseAppData, recordAnswer, saveData, selectCards, shouldAutoRead, shuffled, STORAGE_KEY } from './data'
import type { Card } from './types'

const cards: Card[] = [
  { id: 'new', front: 'a', back: 'A', correctCount: 0, incorrectCount: 0, lastReviewedAt: null, bookmarked: false },
  { id: 'wrong', front: 'b', back: 'B', correctCount: 0, incorrectCount: 1, lastReviewedAt: '2025-01-01', bookmarked: true },
  { id: 'right', front: 'c', back: 'C', correctCount: 2, incorrectCount: 0, lastReviewedAt: '2025-01-01', bookmarked: false },
  { id: 'both', front: 'd', back: 'D', correctCount: 1, incorrectCount: 1, lastReviewedAt: '2025-01-01', bookmarked: true },
]

describe('selectCards', () => {
  it('各フィルタを仕様どおり選択する', () => {
    expect(selectCards(cards, 'unanswered').map((card) => card.id)).toEqual(['new'])
    expect(selectCards(cards, 'incorrect').map((card) => card.id)).toEqual(['wrong', 'both'])
    expect(selectCards(cards, 'correct').map((card) => card.id)).toEqual(['right', 'both'])
    expect(selectCards(cards, 'bookmarked').map((card) => card.id)).toEqual(['wrong', 'both'])
    expect(selectCards(cards, 'all')).toEqual(cards)
  })
})

describe('shuffled', () => {
  it('元配列を変更せず対象だけを並べ替える', () => {
    const original = ['a', 'b', 'c']
    expect(shuffled(original, () => 0)).toEqual(['b', 'c', 'a'])
    expect(original).toEqual(['a', 'b', 'c'])
  })
})

describe('isAppData', () => {
  it('完全なアプリデータのみ許可する', () => {
    expect(isAppData(defaultData)).toBe(true)
    expect(isAppData({ ...defaultData, settings: { ...defaultData.settings, shuffle: 'yes' } })).toBe(false)
    expect(isAppData({
      ...defaultData,
      dictionaries: [{ id: 'd', name: '辞書', createdAt: '', updatedAt: '', cards: [{ ...cards[0], correctCount: -1 }] }],
    })).toBe(false)
  })

  it('旧自動読み上げ設定を両面へ安全に移行する', () => {
    const oldSettings = { ...defaultData.settings } as Partial<typeof defaultData.settings>
    delete oldSettings.autoTtsMode
    delete oldSettings.ttsRate
    const migrated = parseAppData({ ...defaultData, settings: { ...oldSettings, autoTts: true } })
    expect(migrated?.settings.autoTtsMode).toBe('both')
    expect(migrated?.settings.ttsRate).toBe(1)
  })
})

describe('recordAnswer', () => {
  it('間違った問題の復習中に正解すると不正解状態を解除する', () => {
    const reviewed = recordAnswer(cards[3], true, 'incorrect', '2026-08-06T00:00:00.000Z')
    expect(reviewed.correctCount).toBe(2)
    expect(reviewed.incorrectCount).toBe(0)
  })

  it('通常の出題では累積不正解数を維持する', () => {
    const reviewed = recordAnswer(cards[3], true, 'all', '2026-08-06T00:00:00.000Z')
    expect(reviewed.correctCount).toBe(2)
    expect(reviewed.incorrectCount).toBe(1)
  })
})

describe('shouldAutoRead', () => {
  it('表、裏、両面の指定を区別する', () => {
    expect(shouldAutoRead('off', 'front')).toBe(false)
    expect(shouldAutoRead('front', 'front')).toBe(true)
    expect(shouldAutoRead('front', 'back')).toBe(false)
    expect(shouldAutoRead('back', 'front')).toBe(false)
    expect(shouldAutoRead('back', 'back')).toBe(true)
    expect(shouldAutoRead('both', 'front')).toBe(true)
    expect(shouldAutoRead('both', 'back')).toBe(true)
  })
})

describe('localStorage persistence', () => {
  it('同じ形式で保存して再読込できる', () => {
    let stored: string | null = null
    saveData(defaultData, { setItem: (key, value) => { if (key === STORAGE_KEY) stored = value } })
    expect(loadData({ getItem: () => stored })).toEqual(defaultData)
  })

  it('壊れた保存データでは安全に初期値を返す', () => {
    expect(loadData({ getItem: () => '{broken' })).toEqual(defaultData)
  })
})
