# OboeCard v2 設計書

> Status: v2 specification · 2026-12-04
> Base: `main` at `555219f862ac239be3568805492b138c6fb01d56`  
> Target: `v2` (develop here); `v1` preserves the existing release. **`main` is the production branch; publish only on explicit approval.**

## 1. Product goal

**辞書を選んだら、あとは答えるだけ。**

- 既存のOboeCardの配色・タイポグラフィ・カード中心のUIとPWA / offline-firstを維持する。
- 「Auto」だけで出題し、学習者が出題条件・シャッフル・日次ノルマ等を設定する必要をなくす。
- 1回数問でも何十問でも、毎日でも数週間おきでも自然に使える。
- 主な辞書はLLM等で難易度別に分割した約100語の二列CSV。同一辞書内の客観的難易度は概ね揃っていると仮定する。巨大辞書向け最適化・頻度推定・AI APIは対象外。
- 学習アルゴリズムをUI・永続化・TTSから独立させ、テスト可能な純粋関数を中心に実装する。

## 2. Explicit scope

### Keep / implement
- CSV import/export (whole selected dictionary, `表,裏` header and two columns; robust CSV parsing), multiple dictionaries, rename, delete.
- Per-dictionary fixed direction (`front`→`back` default, or reverse); **one learning state per word**, not separate state for both directions. Direction change resets that dictionary's progress, with confirmation. Cancel leaves it unchanged.
- Four mastery levels plus 'unlearned', simple spaced review using actual timestamps.
- Fully automatic choice between due reviews and never-seen cards; no target daily quantity or manual mode.
- Correct/incorrect self-grading only. No answer-time measurements.
- Undo of immediately preceding graded answer with complete scheduling/state rollback; skip without grading; persistence after answers.
- Existing TTS settings: language (`auto|ja|en`), speed (0.5–2), auto reading (`off|front|back|both`) plus manual playback.
- Keyboard support (Space to flip, 1 incorrect, 2 correct, an intuitive Undo/Skip shortcut), responsive mobile layout, large thumb-friendly answer buttons.
- Export and restore complete **v2** JSON backup including learning state; explicit confirmation before replacing existing data; reset learning progress per dictionary with confirmation.
- Production static Vite/PWA, suitable for **existing Cloudflare Pages method after merging**.

### Remove / do not build
- User-selectable learning modes, review filters (未回答/正解/不正解/全件/ブックマーク), shuffle/ordered setting, bookmarks and bookmark UI.
- CSV export of selected/filtered/bookmarked cards; retain whole-dictionary CSV export only.
- Main-screen progress counter, daily goal/streak, forced daily learning workflow, '答えを見る' button (flip by tapping card).
- FSRS dependency, response time tracking, two-direction independent learning state, advanced statistics, IndexedDB, huge-dictionary optimizations, backend/cloud sync, AI grading.
- v1 data migration/JSON backward compatibility is **not required**. Use a new localStorage key; do not delete old v1 storage.

## 3. User-facing flow

1. Select/create/import a dictionary.
2. Card face shows question; tap card anywhere (except tools) to flip; TTS may play according to settings. Clicking on a TTS control must not flip the card.
3. After flipping, show large `不正解` and `正解` buttons; keep disabled until answer is revealed. Undo and Skip are separate, smaller but accessible buttons.
4. After grading, persist updated learning state, choose next eligible card, hide answer. Undo restores previous graded card **with answer revealed** and re-enables grading. Skip leaves mastery/due state untouched and excludes the card from immediate re-presentation.
5. If all unseen cards have been introduced and no reviewed card is currently due, display a simple `いま復習するカードはありません` state (optionally next due time; no day-specific language). Do not force premature reviews. If unseen cards remain, continue introducing them when no review is due.
6. User can close the app at any time. Only actual grading changes learning state. On reopen, recompute from current time rather than relying on a frozen session index.
7. Hide progress counts and mode/ordering settings from study UI.

## 4. Learning data model (illustrative)

```ts
type Mastery = null | 0 | 1 | 2 | 3; // null = unlearned
type Card = {
  id: string; front: string; back: string;
  mastery: Mastery;
  intervalMs: number;
  dueAt: string | null;           // ISO UTC; null for unlearned
  lastReviewedAt: string | null;
  streak: number;                 // successful responses since last failure
};
type Dictionary = {
  id: string; name: string; createdAt: string; updatedAt: string;
  direction: 'front' | 'back'; cards: Card[];
};
```

Persist dictionaries/settings as a versioned `oboecard.appData.v2` JSON blob in localStorage. Define a single validated v2 schema and parser. Choose reasonable migration-free validation (malformed backup must not erase current data). Keep any existing v1 key intact. Avoid overengineering with extra stores or databases. If preserving review-event history is easy, it is optional; correctness of current state and Undo is mandatory.

## 5. Scheduler: simple v2 starting rules

Define pure functions `grade(card, correct, now)`, `getDueCards(cards, now)`, `chooseNext(...)`, etc., using an injectable clock/RNG for repeatable tests.

Baseline parameters (initial hypotheses, adjust only with documented tests):

| Event | Mastery after event | New interval |
| --- | --- | --- |
| first ever correct | 1 | 30 minutes |
| incorrect at any level | 0 | 5 minutes |
| correct at level 0 | 1 | 30 minutes |
| correct at level 1 | 2 | 1 day |
| correct at level 2 | 3 | 3 days |
| correct at level 3 | 3 | grow current interval (at least 7 days; multiply ~2, cap ~90 days) |

- Successful graded answer increments streak; failure resets streak to 0. Do **not** prematurely treat an initial correct as fully mastered.
- Store absolute `dueAt = now + interval`; there is no midnight reset.
- A failure from Lv.3 deliberately drops to Lv.0. Subsequent successful answer recovers one level at a time.
- When a card is not due, do not arbitrarily show it just to fill a session. When due, it is eligible even after weeks of absence.
- Separate the **mastery level** (display/classification) from its scheduling interval and due time.
- Keep configurable algorithm constants in code (not exposed as user settings).

## 6. Auto Planner: minimal robust policy

- Candidate pools: reviewed cards with `dueAt <= now`; never-graded cards; reviewed-but-not-yet-due cards.
- Prioritize due cards, favoring low mastery and overdue age, and randomize ties to avoid deterministic clumping. No need for prediction models or per-word difficulty estimation.
- Gradually introduce new cards when available, without a daily limit. A simple bounded fairness policy is sufficient: when both due and unseen exist, normally choose several due cards for each unseen one; adjust conservatively when many recent answers are incorrect. If no cards are due, pick an unseen card. **No hard daily/session cap** and no permanent starvation of unseen cards.
- Recently incorrect cards cannot reappear until due, e.g. 5 minutes; if possible, interleave other cards. Do not use round-based immediate self-quizzing.
- Keep skip suppression session-only (or until a short cooling period), ensure a skipped card does not instantly recur, and avoid permanent lockout if all remaining candidates are skipped.
- If nothing is currently eligible, show the completion/next-due state. Never busy-loop, automatically grade, or revise due timestamps as a side-effect of mere viewing.
- Do not build a complex machine-learning load predictor. Start with small deterministic logic and refine through tests.

## 7. Undo semantics & data integrity

- Support one-step Undo for the **most recent grading operation**. Immediately after a correct/incorrect response, Undo reverts that card's old mastery/interval/streak/due/lastReviewedAt, as well as session queue/selection state so the user can grade it again.
- Undo available after the final card/when completion is shown; clear/invalidate Undo when another grading occurs or switching dictionaries/resetting. For simplicity, non-grading navigation may invalidate it; document behavior and keep UI consistent.
- A single action must update React state and localStorage consistently, with no double-grading due to rapid clicks/keyboard repeats.
- Skip doesn't change the card's study progress. Flipping, reading TTS, closing the page without grading don't change it either.
- Don't replay grades after restoration/reload. Ensure restoring a JSON backup and switching dictionaries clear transient session state.

## 8. UI constraints

- Preserve current card-first visual style and color palette from `src/styles.css`; this is a refinement, not a redesign.
- Remove `review-controls`, bookmark control, progress counter, and `答えを見る` button.
- Mobile bottom dock: two prominent correct/incorrect buttons ~76–80px high, equal widths; Undo and Skip secondary row at least 44–48px high. Respect `env(safe-area-inset-bottom)` and small phone widths. Avoid covering card/answer when viewport is short.
- Desktop keyboard shortcuts retained; show relevant guidance in settings, not in an intrusive overlay.
- Preserve accessible focus state; tappable card needs keyboard equivalents and semantic accessibility.

## 9. TTS reliability

- Current `App.tsx` calls `speechSynthesis.cancel()` immediately before each `speak()` and cancels from effect cleanup. This may cause races; investigate rather than assuming it is the sole cause of clipped first phoneme.
- Create a small playback controller with request identity, voice readiness/selection and handlers (`onstart`, `onend`, `onerror`) to avoid stale-playback races. Avoid unnecessary cancel-restart sequences.
- Verify first utterance, rapid card transitions, manual and auto replay, language settings, reverse direction and cleanup; behavior depends on browser/device. Manual Android Chrome / PWA verification should be documented if hardware tests cannot be run.
- Retain the existing side semantics: auto-reading selection refers to original CSV front/back, even when a dictionary is studied in reverse.

## 10. Testing / acceptance

Existing scripts: `npm run typecheck`, `npm test`, `npm run build`, `npm run test:browser` (when browser tooling is available). Follow `.node-version` unless there is a reason to update; avoid new dependencies unless necessary.

Automated tests should include:
- First correct (Lv.1), repeated correct transitions, failure from every level (Lv.0), Lv.3 interval growth and cap.
- Actual timestamp handling across midnight, long gaps, clock injection.
- Planner: 0/1/100 cards, all unseen, all future-due, overdue and unseen mixed, many failures, skip cooldown, no infinite loops/starvation.
- Undo of right/wrong including the last available card; no duplicate grading; switch dictionary/reset.
- CSV import and whole-dictionary export; v2 backup restore, invalid input not overwriting state; new key leaves v1 data untouched.
- Direction change confirmation/reset and TTS original-side behavior; keyboard/mouse event bubbling.
- Responsive mobile smoke tests and a documented manual TTS check.

## 11. Release/deployment boundary

- Implement **only on `v2`**. Do not commit to `main`, do not merge to `main`, do not modify the `v1` branch. Do not alter production deployment settings or deploy as part of this task.
- Once ready, prepare a PR `v2` → `main` for review. Release is an explicit later user decision.
- Keep the existing Cloudflare Pages *static* deployment: React/Vite build `npm run build`, output `dist`, repo root, no Pages Functions, Workers, SSR or new hosting stack. Existing service worker / PWA behavior should work after merge.
- Keep credentials / remote APIs out of the code. Explain any remaining browser-specific TTS caveat and validation limitations in the PR.

## 12. Out of scope / further simplifications

No v1 schema migration, bookmarks, filtered CSV, daily quotas, response-time grading, dual-direction mastery, FSRS, IndexedDB, large-dictionary performance optimization, account login, cloud features, or advanced dashboard. Prioritize small understandable modules, deterministic tests, and reliable simple UX.
