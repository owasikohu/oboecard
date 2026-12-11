import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const appUrl = process.env.OBOECARD_TEST_URL ?? 'http://127.0.0.1:4173/'
const port = Number(process.env.OBOECARD_CDP_PORT ?? 9333)
const profile = mkdtempSync(join(tmpdir(), '.browser-profile-'))
const browser = spawn(process.env.OBOECARD_CHROMIUM ?? (existsSync('/snap/bin/chromium') ? '/snap/bin/chromium' : 'chromium'), [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, appUrl,
], { stdio: 'ignore', env: { ...process.env, HOME: profile, XDG_CONFIG_HOME: profile, XDG_CACHE_HOME: profile } })
let spawnError
let spawnExit
browser.on('error', error => { spawnError = error })
browser.on('exit', code => { spawnExit = code })

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
const assert = (condition, message) => { if (!condition) throw new Error(message) }

async function connect() {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (spawnError || spawnExit !== undefined) throw spawnError ?? new Error(`Chromium exited: ${spawnExit}`)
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

let cdp
const key = 'oboecard.appData.v2'
const click = selector => cdp.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`)
const read = () => cdp.evaluate(`JSON.parse(localStorage.getItem('${key}'))`)
async function until(expression) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (await cdp.evaluate(expression)) return
    await delay(100)
  }
  throw new Error(`Timed out: ${expression}`)
}
function upload(selector, name, content) {
  return cdp.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)})
    const files = new DataTransfer()
    files.items.add(new File([${JSON.stringify(content)}], ${JSON.stringify(name)}))
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
}
try {
  cdp = await connect()
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await until("!!document.querySelector('.welcome')")
  await cdp.evaluate("localStorage.setItem('oboecard.appData.v1', 'v1-preserved'); window.confirm = () => true")
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 640, deviceScaleFactor: 1, mobile: true })
  await upload('input[accept^=".csv"]', '辞書.csv', '表,裏\nephemeral,一時的')
  await until("document.querySelector('.card-text')?.textContent === 'ephemeral'")
  const clean = await read()
  const mobile = await cdp.evaluate(`(() => {
    const brand = document.querySelector('.brand').getBoundingClientRect()
    const answers = [...document.querySelectorAll('.answer-button')].map(el => el.getBoundingClientRect())
    const navs = [...document.querySelectorAll('.nav-button')].map(el => el.getBoundingClientRect())
    return { centered: Math.abs(brand.left + brand.width / 2 - innerWidth / 2) < 2,
      overflow: document.documentElement.scrollWidth > innerWidth,
      height: answers.every(r => r.height >= 76), width: answers.every(r => r.width >= 120),
      nav: navs.every(r => r.height >= 44) }
  })()`)
  assert(mobile.centered && !mobile.overflow && mobile.height && mobile.width && mobile.nav, 'Mobile layout')
  assert(await cdp.evaluate("document.querySelector('.answer-button.correct').disabled"), 'Grading unlocked before reveal')
  await cdp.evaluate(`window.__spoken = []; window.speechSynthesis.speak = u => window.__spoken.push(u.text)`)
  await click('.tool-button')
  assert(await cdp.evaluate("window.__spoken[0] === 'ephemeral' && document.querySelector('.card-text').textContent === 'ephemeral'"), 'Manual TTS must not flip the card')
  await click('.card-content')
  await until("document.querySelector('.card-text')?.textContent === '一時的'")
  await cdp.evaluate("document.querySelector('.answer-button.correct').click(); document.querySelector('.answer-button.correct').click()")
  await until("!!document.querySelector('.empty-state')")
  const graded = await read()
  assert(graded.dictionaries[0].cards[0].mastery === 1 && graded.dictionaries[0].cards[0].streak === 1, 'Grade persisted exactly once')
  await click('.nav-button')
  await until("document.querySelector('.card-text')?.textContent === '一時的'")
  assert(JSON.stringify(await read()) === JSON.stringify(clean), 'Undo restores full saved state')
  await click('.answer-button.incorrect')
  await until("!!document.querySelector('.empty-state')")
  const missed = await read()
  assert(missed.dictionaries[0].cards[0].mastery === 0, 'Incorrect persisted')
  await click('.topbar .icon-button')
  await click('.dictionary-edit-toggle')
  await cdp.evaluate(`{ window.confirm = () => false; const s = document.querySelector('.dictionary-edit select'); s.value = 'back'; s.dispatchEvent(new Event('change', { bubbles: true })); }`)
  assert(JSON.stringify(await read()) === JSON.stringify(missed), 'Cancelled reversal must preserve data')
  await cdp.evaluate(`{ window.confirm = () => true; const s = document.querySelector('.dictionary-edit select'); s.value = 'back'; s.dispatchEvent(new Event('change', { bubbles: true })); }`)
  await until("document.querySelector('.card-text')?.textContent === '一時的'")
  const reversed = await read()
  assert(reversed.dictionaries[0].direction === 'back' && reversed.dictionaries[0].cards[0].mastery === null, 'Direction change resets learning')
  await upload('input[accept^=".json"]', 'invalid.json', '{"version":1}')
  await until("document.querySelector('.notice')?.textContent.includes('失敗')")
  assert(JSON.stringify(await read()) === JSON.stringify(reversed), 'Malformed backup preserved existing data')
  await upload('input[accept^=".json"]', 'backup.json', JSON.stringify(clean))
  await until("!document.querySelector('.manager') && document.querySelector('.card-text')?.textContent === 'ephemeral'")
  assert(await cdp.evaluate("localStorage.getItem('oboecard.appData.v1') === 'v1-preserved'"), 'v1 untouched')
  await click('.answer-dock .nav-button:nth-child(2)')
  await until("!!document.querySelector('.empty-state')")
  assert(JSON.stringify(await read()) === JSON.stringify(clean), 'Skip must not persist a grade')

  await until("!!navigator.serviceWorker.controller")
  await until("caches.open('oboecard-v2').then(async cache => (await cache.keys()).some(r => r.url.includes('/assets/') && r.url.endsWith('.js')))")
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
  await cdp.send('Page.reload')
  await until("document.querySelector('.card-text')?.textContent === 'ephemeral'")
  assert(await cdp.evaluate('navigator.onLine === false'), 'Offline mode must apply')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await until("innerWidth === 1280 && document.querySelector('.flashcard').getBoundingClientRect().width >= 900")
  console.log('Browser smoke passed: CSV import, mobile/desktop, manual TTS, grade/undo/skip, direction, backups, v1 data intact, offline reload')
} finally {
  cdp?.close()
  browser.kill('SIGTERM')
  await delay(300)
  if (browser.exitCode === null && browser.signalCode === null) browser.kill('SIGKILL')
  rmSync(profile, { recursive: true, force: true })
}
