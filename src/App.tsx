import { useCallback, useEffect, useRef, useState, type ChangeEvent, type MouseEvent } from 'react'
import { cardsToCsv, CsvError, parseCsv } from './csv'
import { createDictionary, loadData, parseAppData, recordAnswer, saveData, selectCards, shouldAutoRead, shuffled } from './data'
import { downloadText, safeFileName } from './files'
import type { AppData, Card, Dictionary, ReviewFilter, Settings } from './types'

const filterLabels: Record<ReviewFilter, string> = {
  unanswered: '未回答',
  incorrect: '間違った問題',
  correct: '正解した問題',
  all: 'すべて',
  bookmarked: 'ブックマーク',
}

function updateDictionary(data: AppData, dictionaryId: string, updater: (dictionary: Dictionary) => Dictionary): AppData {
  return {
    ...data,
    dictionaries: data.dictionaries.map((dictionary) => dictionary.id === dictionaryId ? updater(dictionary) : dictionary),
  }
}

function App() {
  const [data, setData] = useState<AppData>(() => loadData())
  const [managerOpen, setManagerOpen] = useState(false)
  const [editingDictionaryId, setEditingDictionaryId] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [sessionIds, setSessionIds] = useState<string[]>([])
  const [position, setPosition] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const answeredIds = useRef(new Set<string>())
  const csvInput = useRef<HTMLInputElement>(null)
  const jsonInput = useRef<HTMLInputElement>(null)

  const selectedDictionary = data.dictionaries.find((item) => item.id === data.settings.selectedDictionaryId) ?? null
  const currentId = sessionIds[position]
  const currentCard = selectedDictionary?.cards.find((card) => card.id === currentId) ?? null
  const complete = sessionIds.length > 0 && position >= sessionIds.length
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window
  const question = currentCard && (data.settings.flipMode === 'normal' ? currentCard.front : currentCard.back)
  const response = currentCard && (data.settings.flipMode === 'normal' ? currentCard.back : currentCard.front)

  const changeSettings = useCallback((settings: Partial<Settings>) => {
    setData((current) => ({ ...current, settings: { ...current.settings, ...settings } }))
  }, [])

  useEffect(() => saveData(data), [data])

  useEffect(() => {
    if (!selectedDictionary) {
      setSessionIds([])
      setPosition(0)
      return
    }
    const selected = selectCards(selectedDictionary.cards, data.settings.reviewFilter).map((card) => card.id)
    setSessionIds(data.settings.shuffle ? shuffled(selected) : selected)
    setPosition(0)
    setRevealed(false)
    answeredIds.current.clear()
    // A review session is deliberately a snapshot. Answer counts do not reshuffle it mid-session.
  }, [selectedDictionary?.id, data.settings.reviewFilter, data.settings.shuffle])

  useEffect(() => {
    setRevealed(false)
  }, [data.settings.flipMode])

  useEffect(() => {
    if (!managerOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setManagerOpen(false)
    }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = ''
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [managerOpen])

  const goPrevious = useCallback(() => {
    setPosition((value) => Math.max(0, value - 1))
    setRevealed(false)
  }, [])

  const goNext = useCallback(() => {
    setPosition((value) => Math.min(sessionIds.length, value + 1))
    setRevealed(false)
  }, [sessionIds.length])

  const answer = useCallback((correct: boolean) => {
    if (!selectedDictionary || !currentCard || !revealed || answeredIds.current.has(currentCard.id)) return
    answeredIds.current.add(currentCard.id)
    const reviewedAt = new Date().toISOString()
    setData((current) => updateDictionary(current, selectedDictionary.id, (dictionary) => ({
      ...dictionary,
      updatedAt: reviewedAt,
      cards: dictionary.cards.map((card) => card.id === currentCard.id
        ? recordAnswer(card, correct, data.settings.reviewFilter, reviewedAt)
        : card),
    })))
    goNext()
  }, [currentCard, data.settings.reviewFilter, goNext, revealed, selectedDictionary])

  const toggleBookmark = (event?: MouseEvent) => {
    event?.stopPropagation()
    if (!selectedDictionary || !currentCard) return
    setData((current) => updateDictionary(current, selectedDictionary.id, (dictionary) => ({
      ...dictionary,
      updatedAt: new Date().toISOString(),
      cards: dictionary.cards.map((card) => card.id === currentCard.id ? { ...card, bookmarked: !card.bookmarked } : card),
    })))
  }

  const speakText = useCallback((text: string) => {
    if (!ttsSupported) return
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    if (data.settings.ttsLanguage !== 'auto') utterance.lang = data.settings.ttsLanguage === 'ja' ? 'ja-JP' : 'en-US'
    utterance.rate = data.settings.ttsRate
    window.speechSynthesis.speak(utterance)
  }, [data.settings.ttsLanguage, data.settings.ttsRate, ttsSupported])

  const speak = (event: MouseEvent, text: string) => {
    event.stopPropagation()
    speakText(text)
  }

  useEffect(() => {
    if (managerOpen || !currentCard) return
    const visibleSide = data.settings.flipMode === 'normal'
      ? (revealed ? 'back' : 'front')
      : (revealed ? 'front' : 'back')
    if (!shouldAutoRead(data.settings.autoTtsMode, visibleSide)) return
    const text = revealed ? response : question
    if (text) speakText(text)
    return () => window.speechSynthesis?.cancel()
  }, [currentCard?.id, data.settings.autoTtsMode, data.settings.flipMode, data.settings.ttsLanguage, data.settings.ttsRate, managerOpen, question, response, revealed, speakText])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (managerOpen || target?.matches('input, textarea, select, button, [contenteditable="true"]')) return
      if (event.code === 'Space') {
        event.preventDefault()
        if (currentCard) setRevealed((current) => !current)
      } else if (event.key === '1') answer(false)
      else if (event.key === '2') answer(true)
      else if (event.key === 'ArrowLeft') goPrevious()
      else if (event.key === 'ArrowRight') goNext()
      else if (event.key.toLowerCase() === 'r') changeSettings({ flipMode: data.settings.flipMode === 'normal' ? 'always' : 'normal' })
      else if (event.key.toLowerCase() === 's') changeSettings({ shuffle: !data.settings.shuffle })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [answer, changeSettings, currentCard, data.settings.flipMode, data.settings.shuffle, goNext, goPrevious, managerOpen])

  const createNewDictionary = () => {
    const name = newName.trim()
    if (!name) return
    const dictionary = createDictionary(name)
    setData((current) => ({
      dictionaries: [...current.dictionaries, dictionary],
      settings: { ...current.settings, selectedDictionaryId: dictionary.id },
    }))
    setNewName('')
    setNotice(`「${name}」を作成しました`)
  }

  const importCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const cards = parseCsv(await file.text())
      const name = file.name.replace(/\.csv$/i, '') || '新しい辞書'
      const dictionary = createDictionary(name, cards, file.name)
      setData((current) => ({
        dictionaries: [...current.dictionaries, dictionary],
        settings: { ...current.settings, selectedDictionaryId: dictionary.id },
      }))
      setNotice(`「${name}」を読み込みました（${cards.length}枚）`)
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
      if (!window.confirm('バックアップを復元しますか？\n現在の全データはバックアップの内容で置き換わります。')) return
      setData(candidate)
      const restoredDictionary = candidate.dictionaries.find((item) => item.id === candidate.settings.selectedDictionaryId)
      const restoredIds = restoredDictionary ? selectCards(restoredDictionary.cards, candidate.settings.reviewFilter).map((card) => card.id) : []
      setSessionIds(candidate.settings.shuffle ? shuffled(restoredIds) : restoredIds)
      setPosition(0)
      setRevealed(false)
      answeredIds.current.clear()
      setManagerOpen(false)
      setNotice('バックアップを復元しました')
    } catch {
      setNotice('バックアップの読み込みに失敗しました\n現在のデータは変更されていません。')
    }
  }

  const renameDictionary = (dictionaryId: string, name: string) => {
    if (!name.trim()) return
    setData((current) => updateDictionary(current, dictionaryId, (dictionary) => ({
      ...dictionary, name: name.trim(), updatedAt: new Date().toISOString(),
    })))
  }

  const deleteDictionary = (dictionary: Dictionary) => {
    if (!window.confirm(`「${dictionary.name}」を削除しますか？\nこの操作は取り消せません。`)) return
    setData((current) => {
      const dictionaries = current.dictionaries.filter((item) => item.id !== dictionary.id)
      const selectedDictionaryId = current.settings.selectedDictionaryId === dictionary.id
        ? dictionaries[0]?.id ?? null
        : current.settings.selectedDictionaryId
      return { dictionaries, settings: { ...current.settings, selectedDictionaryId } }
    })
  }

  const exportCards = (cards: Card[], suffix = '') => {
    if (!selectedDictionary) return
    const fileName = `${safeFileName(selectedDictionary.name)}${suffix}.csv`
    downloadText(cardsToCsv(cards), fileName, 'text/csv;charset=utf-8', true)
  }

  const answeredCurrent = currentCard ? answeredIds.current.has(currentCard.id) : false

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="dictionary-trigger" onClick={() => setManagerOpen(true)} aria-label="辞書管理を開く">
          <span>{selectedDictionary?.name ?? '辞書を選択'}</span>
          <small aria-label="進捗">{sessionIds.length ? `${Math.min(position + 1, sessionIds.length)} / ${sessionIds.length}` : '—'}</small>
        </button>
        <button className="brand" onClick={() => setManagerOpen(true)} aria-label="辞書管理を開く">
          <span className="brand-main"><img src="/icon.svg" alt="" /><span>OboeCard</span></span>
        </button>
        <button className="icon-button" onClick={() => setManagerOpen(true)} aria-label="設定と辞書管理">設定</button>
      </header>

      {notice && <div className="notice" role="status"><span>{notice}</span><button onClick={() => setNotice(null)}>閉じる</button></div>}

      {selectedDictionary ? (
        <>
          <section className="review-controls" aria-label="復習設定">
            <label>出題対象
              <select value={data.settings.reviewFilter} onChange={(event) => changeSettings({ reviewFilter: event.target.value as ReviewFilter })}>
                {Object.entries(filterLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>出題順
              <select value={data.settings.shuffle ? 'shuffle' : 'ordered'} onChange={(event) => changeSettings({ shuffle: event.target.value === 'shuffle' })}>
                <option value="shuffle">シャッフル</option><option value="ordered">辞書順</option>
              </select>
            </label>
          </section>

          <section className="study-area">
            {selectedDictionary.cards.length === 0 ? (
              <EmptyState title="この辞書にはカードがありません" detail="CSVを読み込んで新しい辞書を作成してください。" action={() => setManagerOpen(true)} />
            ) : sessionIds.length === 0 ? (
              <EmptyState title="この条件に合うカードがありません" detail="出題対象を変更してみてください。" />
            ) : complete ? (
              <EmptyState title="今回の復習が終わりました" detail={`${sessionIds.length}枚のカードを確認しました。`} action={() => {
                const cards = selectCards(selectedDictionary.cards, data.settings.reviewFilter).map((card) => card.id)
                setSessionIds(data.settings.shuffle ? shuffled(cards) : cards)
                setPosition(0); setRevealed(false); answeredIds.current.clear()
              }} actionLabel="もう一度" />
            ) : currentCard ? (
              <article className={`flashcard ${revealed ? 'is-revealed' : ''}`} onClick={() => setRevealed((current) => !current)} aria-live="polite">
                <div className="card-tools">
                  <button className={`tool-button ${currentCard.bookmarked ? 'active' : ''}`} onClick={toggleBookmark} aria-pressed={currentCard.bookmarked}>
                    {currentCard.bookmarked ? '★ 保存済み' : '☆ ブックマーク'}
                  </button>
                  <button className="tool-button" onClick={(event) => speak(event, revealed ? response || '' : question || '')} disabled={!ttsSupported}>
                    読み上げ
                  </button>
                </div>
                <div className="card-content">
                  <p className="side-label">{revealed ? '答え' : '問題'}</p>
                  <p className="card-text">{revealed ? response : question}</p>
                  {!revealed && <button className="reveal-button" onClick={(event) => { event.stopPropagation(); setRevealed(true) }}>答えを見る</button>}
                  {revealed && <p className="answer-hint">カードをタップすると問題に戻ります</p>}
                </div>
              </article>
            ) : null}
          </section>

          <nav className="answer-dock" aria-label="カード操作">
            <button className="nav-button" onClick={goPrevious} disabled={position === 0}>前へ</button>
            <button className="answer-button incorrect" onClick={() => answer(false)} disabled={!revealed || !currentCard || answeredCurrent}>不正解 <kbd>1</kbd></button>
            <button className="answer-button correct" onClick={() => answer(true)} disabled={!revealed || !currentCard || answeredCurrent}>正解 <kbd>2</kbd></button>
            <button className="nav-button" onClick={goNext} disabled={position >= sessionIds.length}>次へ</button>
          </nav>
        </>
      ) : (
        <section className="welcome">
          <span className="welcome-mark" aria-hidden="true">表 / 裏</span>
          <h1>最初の辞書を用意しましょう</h1>
          <p>空の辞書を作るか、表と裏の2列CSVを読み込みます。データはこの端末だけに保存されます。</p>
          <div className="welcome-actions">
            <button className="primary-button" onClick={() => setManagerOpen(true)}>辞書を作成</button>
            <button className="secondary-button" onClick={() => csvInput.current?.click()}>CSVを読み込む</button>
          </div>
        </section>
      )}

      {managerOpen && (
        <div className="overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setManagerOpen(false) }}>
          <section className="manager" role="dialog" aria-modal="true" aria-labelledby="manager-title">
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
                        <button className="dictionary-select" onClick={() => { changeSettings({ selectedDictionaryId: dictionary.id }); setManagerOpen(false) }}>
                          <strong>{dictionary.name}</strong><small>{dictionary.cards.length}枚</small>
                        </button>
                        <button className="dictionary-edit-toggle" aria-expanded={editingDictionaryId === dictionary.id} onClick={() => setEditingDictionaryId((current) => current === dictionary.id ? null : dictionary.id)}>編集</button>
                      </div>
                      {editingDictionaryId === dictionary.id && (
                        <div className="dictionary-edit">
                          <label>辞書名<input defaultValue={dictionary.name} onBlur={(event) => renameDictionary(dictionary.id, event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} /></label>
                          <button className="danger-text" onClick={() => deleteDictionary(dictionary)}>辞書を削除</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <section className="manager-section">
                <h3>復習設定</h3>
                <label className="setting-row"><span>出題方向</span><select value={data.settings.flipMode} onChange={(event) => changeSettings({ flipMode: event.target.value as Settings['flipMode'] })}><option value="normal">通常</option><option value="always">常に反転</option></select></label>
                <label className="setting-row"><span>読み上げ言語</span><select value={data.settings.ttsLanguage} onChange={(event) => changeSettings({ ttsLanguage: event.target.value as Settings['ttsLanguage'] })}><option value="auto">自動</option><option value="ja">日本語</option><option value="en">英語</option></select></label>
                <label className="setting-row rate-setting"><span><strong>読み上げ速度</strong><small>0.5〜2.0倍</small></span><span className="rate-control"><input type="range" min="0.5" max="2" step="0.1" value={data.settings.ttsRate} onChange={(event) => changeSettings({ ttsRate: Number(event.target.value) })} disabled={!ttsSupported} /><output>{data.settings.ttsRate.toFixed(1)}倍</output></span></label>
                <label className="setting-row"><span><strong>自動読み上げ</strong><small>CSV本来の表・裏を指定</small></span><select value={data.settings.autoTtsMode} onChange={(event) => changeSettings({ autoTtsMode: event.target.value as Settings['autoTtsMode'] })} disabled={!ttsSupported}><option value="off">しない</option><option value="front">表</option><option value="back">裏</option><option value="both">両面</option></select></label>
                {!ttsSupported && <p className="manager-note">このブラウザは読み上げに対応していません。</p>}
              </section>

              <section className="manager-section">
                <h3>書き出し</h3>
                <div className="button-stack">
                  <button disabled={!selectedDictionary} onClick={() => selectedDictionary && exportCards(selectedDictionary.cards)}>現在の辞書をCSV出力</button>
                  <button disabled={!selectedDictionary} onClick={() => selectedDictionary && exportCards(selectCards(selectedDictionary.cards, data.settings.reviewFilter), `_${filterLabels[data.settings.reviewFilter]}`)}>現在の出題対象をCSV出力</button>
                  <button disabled={!selectedDictionary} onClick={() => selectedDictionary && exportCards(selectedDictionary.cards.filter((card) => card.bookmarked), '_ブックマーク')}>ブックマークだけをCSV出力</button>
                  <button onClick={() => downloadText(JSON.stringify(data, null, 2), `oboecard_backup_${new Date().toISOString().slice(0, 10)}.json`, 'application/json')}>全データをJSONバックアップ</button>
                  <button onClick={() => jsonInput.current?.click()}>JSONバックアップを復元</button>
                </div>
                <p className="manager-note">復元すると、現在の全データがバックアップ内容で置き換わります。</p>
              </section>

              <section className="manager-section shortcuts">
                <h3>キーボード</h3>
                <p><kbd>Space</kbd> 表裏切替　<kbd>1</kbd> 不正解　<kbd>2</kbd> 正解</p>
                <p><kbd>←</kbd><kbd>→</kbd> 移動　<kbd>R</kbd> 反転　<kbd>S</kbd> シャッフル</p>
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
