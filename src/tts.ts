import type { Settings } from './types'

export function createSpeechController(engine: SpeechSynthesis, make: (text: string) => SpeechSynthesisUtterance) {
  let request = 0
  let active: SpeechSynthesisUtterance | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  function stop() {
    request++
    clearTimeout(timer)
    if (active && (engine.speaking || engine.pending)) engine.cancel()
    active = null
  }
  function speak(text: string, settings: Pick<Settings, 'ttsLanguage' | 'ttsRate'>) {
    if (!text.trim()) return
    const interrupting = !!active && (engine.speaking || engine.pending)
    stop()
    const id = request
    function start() {
      if (id !== request) return
      const u = make(text)
      const lang = settings.ttsLanguage === 'ja' || (settings.ttsLanguage === 'auto' && /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(text)) ? 'ja-JP' : 'en-US'
      u.lang = lang
      const voices = engine.getVoices()
      u.voice = voices.find(v => v.lang.toLowerCase() === lang.toLowerCase() && v.localService)
        ?? voices.find(v => v.lang.toLowerCase() === lang.toLowerCase()) ?? null
      u.rate = settings.ttsRate
      u.onstart = () => { if (id !== request) return; active = u }
      u.onend = u.onerror = () => { if (id === request) active = null }
      active = u
      engine.speak(u)
    }
    if (interrupting) timer = setTimeout(start, 70)
    else start()
  }
  return { stop, speak }
}
