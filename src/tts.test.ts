import { expect, it, vi } from 'vitest'
import { createSpeechController } from './tts'

it('speaks a fresh request without cancelling and ignores stale completions', () => {
  vi.useFakeTimers()
  try {
    let speaking = false
    const spoken: SpeechSynthesisUtterance[] = []
    const voice = { lang: 'ja-JP', localService: true } as SpeechSynthesisVoice
    const cancel = vi.fn(() => { speaking = false })
    const synth = {
      get speaking() { return speaking }, pending: false, cancel, getVoices: () => [voice],
      speak(u: SpeechSynthesisUtterance) { spoken.push(u); speaking = true },
    } as unknown as SpeechSynthesis
    const controller = createSpeechController(synth, text => ({ text }) as SpeechSynthesisUtterance)
    const settings = { ttsLanguage: 'auto', ttsRate: 1.25 } as const
    controller.speak('こんにちは', settings)
    expect(cancel).not.toHaveBeenCalled()
    expect(spoken[0]).toMatchObject({ lang: 'ja-JP', rate: 1.25, voice })
    controller.speak('older', settings)
    controller.speak('latest', settings)
    vi.runAllTimers()
    expect(spoken.map(u => u.text)).toEqual(['こんにちは', 'latest'])
    spoken[0].onend?.(null as unknown as SpeechSynthesisEvent)
    controller.stop()
    expect(cancel).toHaveBeenCalledTimes(2)
  } finally { vi.useRealTimers() }
})
