import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const appUrl = process.env.OBOECARD_TEST_URL ?? 'http://127.0.0.1:4173/'
const port = 9333
const profile = mkdtempSync(join(process.cwd(), '.browser-profile-'))
const browser = spawn('/snap/bin/chromium', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, appUrl,
], { stdio: 'ignore' })

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const assert = (condition, message) => { if (!condition) throw new Error(message) }

async function connect() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json())
      const page = pages.find((entry) => entry.type === 'page')
      if (page) return new Cdp(page.webSocketDebuggerUrl)
    } catch { /* Browser is still starting. */ }
    await delay(250)
  }
  throw new Error('Chromium DevToolsへ接続できませんでした')
}

class Cdp {
  constructor(url) {
    this.socket = new WebSocket(url)
    this.nextId = 1
    this.pending = new Map()
    this.socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      if (!message.id) return
      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      if (message.error) pending.reject(new Error(message.error.message))
      else pending.resolve(message.result)
    })
    this.ready = new Promise((resolve, reject) => {
      this.socket.addEventListener('open', resolve, { once: true })
      this.socket.addEventListener('error', reject, { once: true })
    })
  }

  async send(method, params = {}) {
    await this.ready
    const id = this.nextId++
    const result = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
    this.socket.send(JSON.stringify({ id, method, params }))
    return result
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'ブラウザ内評価に失敗しました')
    return result.result.value
  }

  close() { this.socket.close() }
}

const seed = {
  dictionaries: [{
    id: 'browser-dictionary', name: 'ブラウザ確認用の英単語辞書', fileName: 'sample.csv',
    createdAt: '2026-08-05T00:00:00.000Z', updatedAt: '2026-08-05T00:00:00.000Z',
    cards: [
      { id: 'card-1', front: 'ephemeral', back: '一時的', correctCount: 0, incorrectCount: 0, lastReviewedAt: null, bookmarked: false },
      { id: 'card-2', front: 'reliable', back: '信頼できる', correctCount: 0, incorrectCount: 0, lastReviewedAt: null, bookmarked: false },
    ],
  }],
  settings: { selectedDictionaryId: 'browser-dictionary', flipMode: 'normal', shuffle: false, ttsLanguage: 'auto', ttsRate: 1, autoTtsMode: 'off', reviewFilter: 'all' },
}

let cdp
try {
  cdp = await connect()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await delay(700)
  await cdp.evaluate(`localStorage.setItem('oboecard.appData.v1', ${JSON.stringify(JSON.stringify(seed))}); location.reload()`)
  await delay(900)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await delay(300)

  const mobile = await cdp.evaluate(`(() => {
    const brand = document.querySelector('.brand').getBoundingClientRect()
    const answers = [...document.querySelectorAll('.answer-button')].map((element) => element.getBoundingClientRect())
    return {
      title: document.querySelector('.brand-main').textContent.trim(),
      dictionary: document.querySelector('.dictionary-trigger > span').textContent.trim(),
      brandCenter: brand.left + brand.width / 2,
      viewportCenter: innerWidth / 2,
      answerHeights: answers.map((rect) => rect.height),
      answerWidths: answers.map((rect) => rect.width),
      overflow: document.documentElement.scrollWidth > innerWidth,
      question: document.querySelector('.card-text').textContent,
    }
  })()`)
  assert(mobile.title === 'OboeCard', '中央ロゴの表記が不正です')
  assert(mobile.dictionary === seed.dictionaries[0].name, '辞書名がヘッダー左側にありません')
  assert(Math.abs(mobile.brandCenter - mobile.viewportCenter) < 2, '中央ロゴが画面中央にありません')
  assert(mobile.answerHeights.every((height) => height >= 56), '回答ボタンの高さが56px未満です')
  assert(mobile.answerHeights.every((height) => height <= 80), '回答ボタンが縦に引き伸ばされています')
  assert(mobile.answerWidths.every((width) => width >= 120), '回答ボタンの幅が不足しています')
  assert(!mobile.overflow, 'スマホ幅で横スクロールが発生しています')
  assert(mobile.question === 'ephemeral', '最初のカードが表示されていません')

  await cdp.evaluate(`(() => {
    window.__spoken = []
    window.speechSynthesis.speak = (utterance) => window.__spoken.push({ text: utterance.text, rate: utterance.rate })
    document.querySelector('.topbar .icon-button').click()
  })()`)
  await delay(150)
  await cdp.evaluate(`(() => {
    const rateRow = [...document.querySelectorAll('.setting-row')].find((element) => element.textContent.includes('読み上げ速度'))
    const rate = rateRow.querySelector('input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(rate, '1.5')
    rate.dispatchEvent(new Event('input', { bubbles: true }))
    rate.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await delay(150)
  await cdp.evaluate(`(() => {
    const row = [...document.querySelectorAll('.setting-row')].find((element) => element.textContent.includes('自動読み上げ'))
    const select = row.querySelector('select')
    select.value = 'both'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    document.querySelector('.manager-header .icon-button').click()
  })()`)
  await delay(200)
  await cdp.evaluate(`document.querySelector('.reveal-button').click()`)
  await delay(200)
  await cdp.evaluate(`document.querySelector('.flashcard').click()`)
  await delay(150)
  const returnedToFront = await cdp.evaluate(`document.querySelector('.card-text').textContent`)
  assert(returnedToFront === 'ephemeral', '答えから問題へ戻せません')
  await cdp.evaluate(`document.querySelector('.flashcard').click()`)
  await delay(150)
  const spoken = await cdp.evaluate(`window.__spoken`)
  const expectedSpeech = [
    { text: 'ephemeral', rate: 1.5 }, { text: '一時的', rate: 1.5 },
    { text: 'ephemeral', rate: 1.5 }, { text: '一時的', rate: 1.5 },
  ]
  assert(JSON.stringify(spoken) === JSON.stringify(expectedSpeech), `自動読み上げ対象または速度が不正です: ${JSON.stringify(spoken)}`)

  await cdp.evaluate(`document.querySelector('.answer-button.correct').click()`)
  await delay(200)
  const answerResult = await cdp.evaluate(`(() => {
    const saved = JSON.parse(localStorage.getItem('oboecard.appData.v1'))
    return { question: document.querySelector('.card-text').textContent, correct: saved.dictionaries[0].cards[0].correctCount }
  })()`)
  assert(answerResult.question === 'reliable', '正解後すぐに次のカードへ進みません')
  assert(answerResult.correct === 1, '正解数がlocalStorageへ保存されません')

  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await delay(200)
  await cdp.evaluate(`document.querySelector('.topbar .icon-button').click()`)
  await delay(150)
  await cdp.evaluate(`document.querySelector('.dictionary-edit-toggle').click()`)
  await delay(150)
  const desktop = await cdp.evaluate(`(() => {
    const answerHeight = document.querySelector('.answer-button').getBoundingClientRect().height
    const item = document.querySelector('.dictionary-item').getBoundingClientRect()
    const edit = document.querySelector('.dictionary-edit').getBoundingClientRect()
    return {
      overflow: document.documentElement.scrollWidth > innerWidth,
      cardWidth: document.querySelector('.flashcard').getBoundingClientRect().width,
      answerHeight,
      editorContained: edit.left >= item.left && edit.right <= item.right,
      editorInputWidth: document.querySelector('.dictionary-edit input').getBoundingClientRect().width,
    }
  })()`)
  assert(!desktop.overflow, 'デスクトップ幅で横スクロールが発生しています')
  assert(desktop.cardWidth >= 900, 'デスクトップでカード表示面積が不足しています')
  assert(desktop.answerHeight >= 56 && desktop.answerHeight <= 80, 'デスクトップの回答ボタン高さが不正です')
  assert(desktop.editorContained && desktop.editorInputWidth > 200, '辞書編集欄が管理パネルから見切れています')

  console.log('Browser smoke test passed: mobile layout, centered brand, auto TTS, answer persistence, desktop layout')
} finally {
  cdp?.close()
  browser.kill('SIGTERM')
  await delay(250)
  if (!browser.killed) browser.kill('SIGKILL')
  rmSync(profile, { recursive: true, force: true })
}
