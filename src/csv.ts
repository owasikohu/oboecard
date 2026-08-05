import { createId } from './data'
import type { Card } from './types'

export class CsvError extends Error {
  constructor(public readonly line: number, message: string) {
    super(`${line}行目: ${message}`)
    this.name = 'CsvError'
  }
}

type CsvField = { value: string; line: number }

function parseRows(source: string): CsvField[][] {
  const text = source.replace(/^\uFEFF/, '')
  const rows: CsvField[][] = []
  let row: CsvField[] = []
  let field = ''
  let line = 1
  let fieldLine = 1
  let quoted = false
  let afterQuote = false

  const pushField = () => {
    row.push({ value: field, line: fieldLine })
    field = ''
    afterQuote = false
  }
  const pushRow = () => {
    pushField()
    rows.push(row)
    row = []
    fieldLine = line
  }

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          quoted = false
          afterQuote = true
        }
      } else {
        field += char
        if (char === '\n') line += 1
      }
      continue
    }
    if (afterQuote && char !== ',' && char !== '\n' && char !== '\r') {
      throw new CsvError(line, '引用符の後に不正な文字があります')
    }
    if (char === '"' && field.length === 0 && !afterQuote) {
      quoted = true
    } else if (char === ',') {
      pushField()
      fieldLine = line
    } else if (char === '\n') {
      pushRow()
      line += 1
      fieldLine = line
    } else if (char === '\r') {
      if (text[index + 1] === '\n') continue
      pushRow()
      line += 1
      fieldLine = line
    } else {
      field += char
    }
  }
  if (quoted) throw new CsvError(fieldLine, '引用符が閉じられていません')
  if (field.length > 0 || row.length > 0 || afterQuote) pushRow()
  return rows
}

export function parseCsv(source: string): Card[] {
  const rows = parseRows(source)
  if (rows.length === 0) throw new CsvError(1, 'ヘッダーがありません')
  if (rows[0].length !== 2) throw new CsvError(1, '列数が2列ではありません')

  return rows.slice(1).map((row) => {
    const line = row[0]?.line ?? 1
    if (row.length !== 2) throw new CsvError(line, '列数が2列ではありません')
    if (row[0].value.trim() === '') throw new CsvError(line, '表が空です')
    if (row[1].value.trim() === '') throw new CsvError(line, '裏が空です')
    return {
      id: createId(),
      front: row[0].value,
      back: row[1].value,
      correctCount: 0,
      incorrectCount: 0,
      lastReviewedAt: null,
      bookmarked: false,
    }
  })
}

function escapeField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

export function cardsToCsv(cards: Card[]): string {
  const body = cards.map((card) => `${escapeField(card.front)},${escapeField(card.back)}`)
  return ['表,裏', ...body].join('\r\n')
}
