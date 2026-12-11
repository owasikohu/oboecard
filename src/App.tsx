import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { cardsToCsv, CsvError, parseCsv } from './csv'
import { createDictionary, loadData, parseAppData, resetCard, saveData, shouldAutoRead } from './data'
import { downloadText, safeFileName } from './files'
import { gradeSession, skipSession, startSession, undoSession, visibleSide, visibleText, wakeSession, type Session } from './learning/session'
import { createSpeechController } from './tts'
import type { AppData, Dictionary, Settings, Side } from './types'

const selected = (data: AppData) => data.dictionaries.find(item => item.id === data.settings.selectedDictionaryId) ?? null
const replace = (data: AppData, dictionary: Dictionary): AppData =>
  ({ ...data, dictionaries: data.dictionaries.map(item => item.id === dictionary.id ? dictionary : item) })

function App() {
  const [model, setModel] = useState(() => {
    const data = loadData()
    return { data, session: startSession(selected(data), Date.now()) }
  })
  const latest = useRef(model)
  const { data, session } = model
  const [hasV1Data] = useState(() => {
    try { return localStorage.getItem('oboecard.appData.v1') !== null } catch { return false }
  })
  const [managerOpen, setManagerOpen] = useState(false)
  const [editingDictionaryId, setEditingDictionaryId] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const csvInput = useRef<HTMLInputElement>(null)
  const jsonInput = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLElement>(null)
  const tts = useRef<ReturnType<typeof createSpeechController> | null>(null)
  const ttsSupported = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window
  const selectedDictionary = selected(data)
  const currentCard = selectedDictionary?.cards.find(card => card.id === session.cardId) ?? null
  const text = (selectedDictionary && currentCard) ? visibleText(currentCard, selectedDictionary, session.revealed) : ''

  const commit = useCallback((nextData: AppData, nextSession: Session) => {
    if (nextData !== latest.current.data) {
      try { saveData(nextData) } catch {
        setNotice('データを保存できませんでした。ブラウザの空き容量や保存設定をご確認ください。')
        return false
      }
    }
    const next = { data: nextData, session: nextSession }
    latest.current = next
    setModel(next)
    return true
  }, [])

  const changeSettings = (settings: Partial<Settings>) => {
    const current = latest.current
    const changed = { ...current.data, settings: { ...current.data.settings, ...settings } }
    const changedDictionary = changed.settings.selectedDictionaryId !== current.data.settings.selectedDictionaryId
    return commit(changed, changedDictionary ? startSession(selected(changed), Date.now()) : current.session)
  }

  useEffect(() => {
    if (session.cardId || !Number.isFinite(session.nextAt)) return
    const refresh = () => {
      const current = latest.current
      if (!current.session.cardId) commit(current.data, wakeSession(selected(current.data), current.session, Date.now()))
    }
    const timer = window.setTimeout(refresh, Math.min(2_147_483_647, Math.max(0, session.nextAt - Date.now())))
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [commit, session])

  useEffect(() => {
    if (!managerOpen) return
    const previous = document.activeElement as HTMLElement | null
    dialog.current?.querySelector('button')?.focus()
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setManagerOpen(false)
      if (event.key !== 'Tab') return
      const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled])') ?? [])]
      const edge = event.shiftKey ? controls[0] : controls.at(-1)
      if (edge && document.activeElement === edge) {
        event.preventDefault()
        ;(event.shiftKey ? controls.at(-1) : controls[0])?.focus()
      }
    }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', handle)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', handle)
      previous?.focus()
    }
  }, [managerOpen])

  const flip = useCallback(() => {
    const current = latest.current
    if (current.session.cardId) commit(current.data, { ...current.session, revealed: !current.session.revealed })
  }, [commit])
  const answer = useCallback((correct: boolean) => {
    const current = latest.current
    const dictionary = selected(current.data)
    const graded = dictionary && gradeSession(dictionary, current.session, correct, Date.now())
    if (graded) commit(replace(current.data, graded.dictionary), graded.session)
  }, [commit])
  const undo = useCallback(() => {
    const current = latest.current
    const restored = undoSession(current.session)
    if (!restored) return
    // Restore scheduling and the timestamp without undoing edits made in the manager.
    const dictionary = selected(current.data)
    if (dictionary?.id !== restored.dictionary.id) return
    commit(replace(current.data, { ...dictionary, cards: restored.dictionary.cards, updatedAt: restored.dictionary.updatedAt }), restored.session)
  }, [commit])
  const skip = useCallback(() => {
    const current = latest.current
    const dictionary = selected(current.data)
    if (dictionary) commit(current.data, skipSession(dictionary, current.session, Date.now()))
  }, [commit])

  useEffect(() => {
    if (!ttsSupported) return
    const controller = createSpeechController(window.speechSynthesis, value => new SpeechSynthesisUtterance(value))
    tts.current = controller
    return () => { controller.stop(); tts.current = null }
  }, [ttsSupported])

  const side = selectedDictionary && visibleSide(selectedDictionary, session.revealed)
  const { autoTtsMode, ttsLanguage, ttsRate } = data.settings
  useEffect(() => {
    if (!managerOpen && side && shouldAutoRead(autoTtsMode, side)) tts.current?.speak(text, { ttsLanguage, ttsRate })
    else tts.current?.stop()
  }, [managerOpen, currentCard?.id, selectedDictionary?.id, side, text, autoTtsMode, ttsLanguage, ttsRate])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (managerOpen || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey ||
          target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (event.code === 'Space' && !target?.closest('button')) { event.preventDefault(); flip() }
      else if (event.key === '1') answer(false)
      else if (event.key === '2') answer(true)
      else if (event.key.toLowerCase() === 'u') undo()
      else if (event.key.toLowerCase() === 's') skip()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [answer, flip, managerOpen, skip, undo])

  function addDictionary(dictionary: Dictionary) {
    const { data } = latest.current
    return commit({ ...data, dictionaries: [...data.dictionaries, dictionary],
      settings: { ...data.settings, selectedDictionaryId: dictionary.id } }, startSession(dictionary, Date.now()))
  }

  const createNewDictionary = () => {
    const name = newName.trim()
    if (name && addDictionary(createDictionary(name))) {
      setNewName('')
      setNotice(`「${name}」を作成しました`)
    }
  }

  const importCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const cards = parseCsv(await file.text())
      const name = file.name.replace(/\.csv$/i, '').trim() || '新しい辞書'
      if (addDictionary(createDictionary(name, cards, file.name))) setNotice(`「${name}」を読み込みました（${cards.length}枚）`)
    } catch (error) {
      const detail = error instanceof CsvError ? error.message : 'ファイルを読み取れませんでした'
      setNotice(`CSVの読み込みに失敗しました\n${detail}`)
    }
  }

  const importBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const candidate = parseAppData(JSON.parse((await file.text()).replace(/^\uFEFF/, '')))
      if (!candidate) throw new Error('invalid')
      if (!window.confirm('v2バックアップを復元しますか？\n現在のv2データは置き換わります。')) return
      if (commit(candidate, startSession(selected(candidate), Date.now()))) {
        setManagerOpen(false)
        setNotice('バックアップを復元しました')
      }
    } catch {
      setNotice('v2バックアップの読み込みに失敗しました\n現在のデータは変更されていません。')
    }
  }

  const renameDictionary = (dictionaryId: string, name: string) => {
    const current = latest.current
    const dictionary = current.data.dictionaries.find(item => item.id === dictionaryId)
    if (!dictionary || !name.trim() || name.trim() === dictionary.name) return
    commit(replace(current.data, { ...dictionary, name: name.trim(), updatedAt: new Date().toISOString() }), current.session)
  }

  const deleteDictionary = (dictionary: Dictionary) => {
    if (!window.confirm(`「${dictionary.name}」を削除しますか？\nこの操作は取り消せません。`)) return
    const current = latest.current
    const dictionaries = current.data.dictionaries.filter(item => item.id !== dictionary.id)
    const selectedChanged = current.data.settings.selectedDictionaryId === dictionary.id
    const changed = { ...current.data, dictionaries, settings: { ...current.data.settings,
      selectedDictionaryId: selectedChanged ? dictionaries[0]?.id ?? null : current.data.settings.selectedDictionaryId } }
    commit(changed, selectedChanged ? startSession(selected(changed), Date.now()) : current.session)
  }

  const resetDictionary = (dictionary: Dictionary, direction: Side = dictionary.direction) => {
    if (!window.confirm(direction === dictionary.direction
      ? `「${dictionary.name}」の学習状況を初期化しますか？`
      : `「${dictionary.name}」の出題方向を変更すると学習状況が初期化されます。変更しますか？`)) return
    const current = latest.current
    const fresh = current.data.dictionaries.find(item => item.id === dictionary.id)
    if (!fresh) return
    const reset = { ...fresh, direction, updatedAt: new Date().toISOString(), cards: fresh.cards.map(resetCard) }
    commit(replace(current.data, reset), selected(current.data)?.id === fresh.id ? startSession(reset, Date.now()) : current.session)
  }

  const exportCards = () => {
    if (!selectedDictionary) return
    downloadText(cardsToCsv(selectedDictionary.cards), `${safeFileName(selectedDictionary.name)}.csv`, 'text/csv;charset=utf-8', true)
  }

  const next = Number.isFinite(session.nextAt)
    ? new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(session.nextAt) : null

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="dictionary-trigger" onClick={() => setManagerOpen(true)} aria-label="辞書管理を開く">
          <span>{selectedDictionary?.name ?? '辞書を選択'}</span>
        </button>
        <button className="brand" onClick={() => setManagerOpen(true)} aria-label="辞書管理を開く">
          <span className="brand-main"><img src="/icon.svg" alt="" /><span>OboeCard</span></span>
        </button>
        <button className="icon-button" onClick={() => setManagerOpen(true)} aria-label="設定と辞書管理">設定</button>
      </header>

      {notice && <div className="notice" role="status"><span>{notice}</span><button onClick={() => setNotice(null)}>閉じる</button></div>}

      {selectedDictionary ? (
        <>
          <section className="study-area">
            {selectedDictionary.cards.length === 0 ? (
              <EmptyState title="この辞書にはカードがありません" detail="CSVを読み込んで新しい辞書を作成してください。" action={() => setManagerOpen(true)} />
            ) : !currentCard ? (
              <EmptyState title="いま復習するカードはありません" detail={next ? `次に出題できる時刻：${next}` : '復習の時刻までお待ちください。'} />
            ) : (
              <article className={`flashcard ${session.revealed ? 'is-revealed' : ''}`}>
                <button className="card-content" onClick={flip} type="button" aria-label={`${session.revealed ? '答え' : '問題'}：${text}。タップで表裏切替`}>
                  <span className="side-label">{session.revealed ? '答え' : '問題'}</span>
                  <span className="card-text" aria-live="polite">{text}</span>
                  <span className="answer-hint">タップで表裏切替</span>
                </button>
                <div className="card-tools">
                  <button className="tool-button" onClick={() => tts.current?.speak(text, { ttsLanguage, ttsRate })} disabled={!ttsSupported}>読み上げ</button>
                </div>
              </article>
            )}
          </section>

          <nav className="answer-dock" aria-label="カード操作">
            <button className="nav-button" onClick={undo} disabled={!session.undo}>元に戻す <kbd>U</kbd></button>
            <button className="nav-button" onClick={skip} disabled={!currentCard}>スキップ <kbd>S</kbd></button>
            <button className="answer-button incorrect" onClick={() => answer(false)} disabled={!session.revealed || !currentCard}>不正解 <kbd>1</kbd></button>
            <button className="answer-button correct" onClick={() => answer(true)} disabled={!session.revealed || !currentCard}>正解 <kbd>2</kbd></button>
          </nav>
        </>
      ) : (
        <section className="welcome">
          <span className="welcome-mark" aria-hidden="true">表 / 裏</span>
          <h1>最初の辞書を用意しましょう</h1>
          <p>空の辞書を作るか、表と裏の2列CSVを読み込みます。データはこの端末だけに保存されます。</p>
          {hasV1Data && <p>v1のデータは残っています。辞書を引き継ぐには、v1で書き出したCSVを読み込んでください。</p>}
          <div className="welcome-actions">
            <button className="primary-button" onClick={() => setManagerOpen(true)}>辞書を作成</button>
            <button className="secondary-button" onClick={() => csvInput.current?.click()}>CSVを読み込む</button>
          </div>
        </section>
      )}

      {managerOpen && (
        <div className="overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setManagerOpen(false) }}>
          <section ref={dialog} className="manager" role="dialog" aria-modal="true" aria-labelledby="manager-title">
            <header className="manager-header"><h2 id="manager-title">辞書と設定</h2><button className="icon-button" onClick={() => setManagerOpen(false)}>閉じる</button></header>
            <div className="manager-scroll">
              <section className="manager-section">
                <h3>辞書</h3>
                <div className="create-row">
                  <label className="sr-only" htmlFor="new-name">新しい辞書名</label>
                  <input id="new-name" value={newName} onChange={(event) => setNewName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') createNewDictionary() }} placeholder="新しい辞書名" />
                  <button onClick={createNewDictionary} disabled={!newName.trim()}>作成</button>
                </div>
                <button className="wide-button" onClick={() => csvInput.current?.click()}>CSVから新しい辞書を作成</button>
                <div className="dictionary-list">
                  {data.dictionaries.map((dictionary) => (
                    <div className={`dictionary-item ${dictionary.id === selectedDictionary?.id ? 'selected' : ''}`} key={dictionary.id}>
                      <div className="dictionary-row">
                        <button className="dictionary-select" onClick={() => { if (changeSettings({ selectedDictionaryId: dictionary.id })) setManagerOpen(false) }}>
                          <strong>{dictionary.name}</strong><small>{dictionary.cards.length}枚</small>
                        </button>
                        <button className="dictionary-edit-toggle" aria-expanded={editingDictionaryId === dictionary.id} onClick={() => setEditingDictionaryId((current) => current === dictionary.id ? null : dictionary.id)}>編集</button>
                      </div>
                      {editingDictionaryId === dictionary.id && (
                        <div className="dictionary-edit">
                          <label>辞書名<input defaultValue={dictionary.name} onBlur={(event) => renameDictionary(dictionary.id, event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
                          <label>出題方向<select value={dictionary.direction} onChange={event => resetDictionary(dictionary, event.target.value as Side)}><option value="front">表 → 裏</option><option value="back">裏 → 表</option></select></label>
                          <div className="dictionary-actions"><button className="danger-text" onClick={() => resetDictionary(dictionary)}>学習状況をリセット</button>
                          <button className="danger-text" onClick={() => deleteDictionary(dictionary)}>辞書を削除</button></div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <section className="manager-section">
                <h3>復習設定</h3>
                <label className="setting-row"><span>読み上げ言語</span><select value={data.settings.ttsLanguage} onChange={(event) => changeSettings({ ttsLanguage: event.target.value as Settings['ttsLanguage'] })}><option value="auto">自動</option><option value="ja">日本語</option><option value="en">英語</option></select></label>
                <label className="setting-row rate-setting"><span><strong>読み上げ速度</strong><small>0.5〜2.0倍</small></span><span className="rate-control"><input type="range" min="0.5" max="2" step="0.1" value={data.settings.ttsRate} onChange={(event) => changeSettings({ ttsRate: Number(event.target.value) })} disabled={!ttsSupported} /><output>{data.settings.ttsRate.toFixed(1)}倍</output></span></label>
                <label className="setting-row"><span><strong>自動読み上げ</strong><small>CSV本来の表・裏を指定</small></span><select value={data.settings.autoTtsMode} onChange={(event) => changeSettings({ autoTtsMode: event.target.value as Settings['autoTtsMode'] })} disabled={!ttsSupported}><option value="off">しない</option><option value="front">表</option><option value="back">裏</option><option value="both">両面</option></select></label>
                {!ttsSupported && <p className="manager-note">このブラウザは読み上げに対応していません。</p>}
              </section>

              <section className="manager-section">
                <h3>書き出し</h3>
                <div className="button-stack">
                  <button disabled={!selectedDictionary} onClick={exportCards}>現在の辞書をCSV出力</button>
                  <button onClick={() => downloadText(JSON.stringify(data, null, 2), `oboecard_v2_backup_${new Date().toISOString().slice(0, 10)}.json`, 'application/json')}>全データをJSONバックアップ</button>
                  <button onClick={() => jsonInput.current?.click()}>JSONバックアップを復元</button>
                </div>
                <p className="manager-note">v2のJSONのみ復元できます。v1の辞書はv1からCSVで書き出して読み込み直せます（学習状況は引き継ぎません）。</p>
              </section>

              <section className="manager-section shortcuts">
                <h3>キーボード</h3>
                <p><kbd>Space</kbd> 表裏切替　<kbd>1</kbd> 不正解　<kbd>2</kbd> 正解</p>
                <p><kbd>U</kbd> 元に戻す　<kbd>S</kbd> スキップ</p>
              </section>
            </div>
          </section>
        </div>
      )}

      <input ref={csvInput} className="sr-only" type="file" accept=".csv,text/csv" onChange={importCsv} />
      <input ref={jsonInput} className="sr-only" type="file" accept=".json,application/json" onChange={importBackup} />
    </main>
  )
}

function EmptyState({ title, detail, action, actionLabel = '辞書管理を開く' }: { title: string; detail: string; action?: () => void; actionLabel?: string }) {
  return <div className="empty-state"><h2>{title}</h2><p>{detail}</p>{action && <button className="secondary-button" onClick={action}>{actionLabel}</button>}</div>
}

export default App
