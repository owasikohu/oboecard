import { describe, expect, it } from 'vitest'
import { cardsToCsv, CsvError, parseCsv } from './csv'

describe('parseCsv', () => {
  it('ヘッダーを除き、重複を残してカードを作る', () => {
    const cards = parseCsv('表,裏\nephemeral,一時的\nephemeral,一時的')
    expect(cards).toHaveLength(2)
    expect(cards.map(({ front, back }) => ({ front, back }))).toEqual([
      { front: 'ephemeral', back: '一時的' },
      { front: 'ephemeral', back: '一時的' },
    ])
    expect(cards[0].id).not.toBe(cards[1].id)
  })

  it('引用符、カンマ、改行、二重引用符を解釈する', () => {
    const cards = parseCsv('表,裏\r\n"hello, world","1行目\r\n2行目 ""引用"""')
    expect(cards[0].front).toBe('hello, world')
    expect(cards[0].back).toBe('1行目\r\n2行目 "引用"')
  })

  it.each([
    ['表,裏\na,\nb,c', 2, '裏が空です'],
    ['表,裏\na,b,c', 2, '列数が2列ではありません'],
    ['表,裏\na,b\n\nc,d', 3, '列数が2列ではありません'],
    ['表,裏\n"a,b', 2, '引用符が閉じられていません'],
  ])('不正なCSV %s を行番号付きで拒否する', (source, line, message) => {
    expect(() => parseCsv(source)).toThrow(new CsvError(line as number, message as string))
  })
})

describe('cardsToCsv', () => {
  it('学習履歴を含めず表裏だけを書き出す', () => {
    const [card] = parseCsv('表,裏\n"a,b","x\ny"')
    card.correctCount = 4
    card.bookmarked = true
    expect(cardsToCsv([card])).toBe('表,裏\r\n"a,b","x\ny"')
  })
})
