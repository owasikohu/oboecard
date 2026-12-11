import { describe, expect, it } from 'vitest'
import { createDictionary, defaultData, loadData, parseAppData, resetCard, saveData, shouldAutoRead, STORAGE_KEY } from './data'
import { grade } from './learning/scheduler'

const card = resetCard({ id: 'a', front: 'hello', back: 'こんにちは' })
const dict = createDictionary('単語', [grade(card, true, Date.UTC(2026, 11, 9))])
const backup = { ...defaultData, dictionaries: [dict], settings: { ...defaultData.settings, selectedDictionaryId: dict.id } }
describe('v2 data', () => {
  it('restores its own backup', () => expect(parseAppData(JSON.parse(JSON.stringify(backup)))).toEqual(JSON.parse(JSON.stringify(backup))))
  it('does not read or replace v1 storage', () => {
    const store = new Map([['oboecard.appData.v1', 'old']])
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) } }
    expect(loadData(storage)).toEqual(defaultData)
    saveData(backup, storage)
    expect(store.get('oboecard.appData.v1')).toBe('old')
    expect(loadData(storage).dictionaries[0].cards).toEqual(dict.cards)
    store.set(STORAGE_KEY, '{broken')
    expect(loadData(storage)).toEqual(defaultData)
    expect(store.get(STORAGE_KEY)).toBe('{broken')
  })
  it.each([
    { version: 1 },
    { dictionaries: [dict, dict] },
    { dictionaries: [{ ...dict, cards: [...dict.cards, ...dict.cards] }] },
    { dictionaries: [{ ...dict, cards: [{ ...dict.cards[0], dueAt: 'invalid' }] }] },
    { dictionaries: [{ ...dict, cards: [{ ...dict.cards[0], dueAt: '2026-02-30T00:00:00.000Z' }] }] },
    { settings: { ...backup.settings, selectedDictionaryId: 'missing' } },
    { settings: { ...backup.settings, ttsRate: Infinity } },
    { settings: { ...backup.settings, ttsLanguage: ['ja'] } },
  ])('rejects invalid changes: %j', patch => expect(parseAppData({ ...backup, ...patch })).toBeNull())
  it('resets cards without changing the original text or ID', () => expect(resetCard(dict.cards[0])).toEqual(card))
  it('uses original side for auto-TTS', () => {
    expect(shouldAutoRead('front', 'front')).toBe(true)
    expect(shouldAutoRead('front', 'back')).toBe(false)
    expect(shouldAutoRead('both', 'back')).toBe(true)
    expect(shouldAutoRead('off', 'front')).toBe(false)
  })
})
