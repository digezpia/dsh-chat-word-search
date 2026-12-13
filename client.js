/**
 * Browser half of chat word search: a find-in-chat control in the
 * Conversation's input dock, directly above the composer.
 *
 * Collapsed it is one magnifier button; expanded it is a search field with the
 * matching messages under it. Picking a row pages that message's turn into the
 * window through the Session's own `loadThrough()` verb and scrolls the
 * transcript to it.
 *
 * The bar belongs to one Session: it reads that Session's event window
 * (`sessions.binding(sessionId).eventSource`), pages older history through
 * `loadOlder()` so "all messages" means all of them, and keeps no index and no
 * copy of the log. It imports no Harness Client package; colours come from host
 * theme tokens, with a fallback where a token is absent.
 *
 * Jumping to a message is the one place that touches host DOM: the Conversation
 * owns scroll position and exposes no navigation API, so the plugin scrolls the
 * host's own `[data-conversation-scroll]` container to the row carrying the
 * message's `data-chat-turn` — the same attribute the host's turn rail reads.
 */
window.__ModuleLoader__.load({
  id: 'dsh-chat-word-search',

  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    /** Dictionary namespace for the bar's copy. */
    const NS = 'chatWordSearch'
    /** Typing pause before a scan. */
    const SEARCH_DEBOUNCE_MS = 160
    /** Older-history pages one query may load (~50–500 events each) before coverage is reported as partial. */
    const PAGE_LIMIT = 8
    /** Rows rendered at once; the window can hold thousands of events. */
    const SHOWN_LIMIT = 200
    /** Excerpt bound in characters, wide enough for the word to keep its sentence. */
    const SNIPPET_CHARS = 220
    /** How long a revealed row stays highlighted. */
    const REVEAL_FLASH_MS = 1600
    /** Class that pulses a row once when it is revealed, and the one it keeps while active. */
    const REVEAL_CLASS = 'cws-reveal-target'
    const ACTIVE_TARGET_CLASS = 'cws-active-target'
    /** Opening characters of a message kept as its signature for row matching. */
    const SIGNATURE_CHARS = 48
    /** Registered CSS highlight name; one target message is marked at a time. */
    const HIGHLIGHT_NAME = 'cws-find-match'
    /** Upper bound on painted ranges for one message. */
    const HIGHLIGHT_RANGE_LIMIT = 400
    /** Dock entry id, and its position after Todo (0) and Goal (10) and before the queue strip (20). */
    const ENTRY_ID = 'chat-word-search'
    const ENTRY_ORDER = 15

    const en = {
      open: 'Search in this chat',
      placeholder: 'Search in this chat',
      inputLabel: 'Search messages in this chat',
      clear: 'Clear search',
      collapse: 'Collapse search',
      reveal: 'Show this message in the chat',
      results: 'Matching messages',
      found: 'Messages: {count}',
      shown: 'Showing {shown} of {total}',
      loadingHistory: 'Loading earlier messages…',
      none: 'No results',
      exactHint: 'Exact matches only: word forms are not matched.',
      noneOlder: 'Earlier history could not be loaded; only already loaded messages were checked.',
      truncated: 'Only the loaded part of this chat was checked: earlier history was not loaded.',
      error: 'Search failed',
      user: 'You',
      context: 'Context',
      assistant: 'Assistant',
    }

    const ru = {
      open: 'Поиск в этом чате',
      placeholder: 'Поиск в этом чате',
      inputLabel: 'Поиск по сообщениям этого чата',
      clear: 'Очистить поиск',
      collapse: 'Свернуть поиск',
      reveal: 'Показать сообщение в чате',
      results: 'Найденные сообщения',
      found: 'Сообщений: {count}',
      shown: 'Показано {shown} из {total}',
      loadingHistory: 'Загрузка более ранних сообщений…',
      none: 'Нет результатов',
      exactHint: 'Ищутся точные совпадения — формы слов не учитываются.',
      noneOlder: 'Не удалось загрузить более раннюю историю: проверены только загруженные сообщения.',
      truncated: 'Проверена только загруженная часть чата: более ранняя история не загружена.',
      error: 'Ошибка поиска',
      user: 'Вы',
      context: 'Контекст',
      assistant: 'Ассистент',
    }

    // Host theme tokens only, each with a fallback so an older theme still
    // renders: the control sits between the host's Todo card and the composer.
    const STYLES = `
.cws-dock {
  display: flex;
  flex-direction: column;
  width: calc(100% - 4 * var(--dsh-composer-dock-inset, 0px));
  max-width: var(--dsh-composer-card-max-width, 100%);
  min-width: 0;
  margin: 0 auto;
}
.cws-dock[data-expanded] {
  gap: 6px;
}
.cws-launcher {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  align-self: flex-end;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #6b7280);
  cursor: pointer;
}
.cws-launcher:hover {
  background: var(--dsw-alias-bg-layer-2, #f2f3f5);
  color: var(--dsw-alias-label-primary, #0f1115);
}
.cws-launcher:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary, #0f1115));
  outline-offset: 1px;
}
.cws-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 5px 0 10px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-elevation-stroke-color, var(--dsw-alias-border-l2, #00000014));
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-specific-input-major, var(--dsw-alias-bg-layer-1, #fff));
  box-shadow: var(--dsw-elevation-soft, none);
}
.cws-bar:focus-within {
  border-color: var(--dsw-alias-brand-primary, #0f1115);
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary, #0f1115));
  outline-offset: -1px;
}
.cws-glyph {
  display: flex;
  flex: none;
  align-items: center;
  color: var(--dsw-alias-label-secondary, #6b7280);
}
.cws-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--dsh-content-font-size-secondary, 13px);
}
.cws-input::placeholder {
  color: var(--dsw-alias-label-secondary, #6b7280);
}
.cws-input::-webkit-search-cancel-button {
  display: none;
}
.cws-count {
  flex: none;
  padding-right: 2px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--dsw-alias-label-secondary, #6b7280);
  white-space: nowrap;
}
.cws-iconButton {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #6b7280);
  cursor: pointer;
}
.cws-iconButton:hover {
  background: var(--dsw-alias-bg-layer-2, #f2f3f5);
  color: var(--dsw-alias-label-primary, #0f1115);
}
.cws-iconButton:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary, #0f1115));
  outline-offset: 1px;
}
.cws-results {
  max-height: min(38vh, 320px);
  overflow-x: hidden;
  overflow-y: auto;
  margin: 0;
  padding: 4px;
  box-sizing: border-box;
  border: 1px solid var(--dsw-elevation-stroke-color, var(--dsw-alias-border-l2, #00000014));
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-specific-menu, var(--dsw-alias-bg-layer-1, #fff));
  box-shadow: var(--dsw-elevation-panel, none);
  list-style: none;
}
.cws-results:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary, #0f1115));
  outline-offset: 1px;
}
.cws-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 6px 8px;
  box-sizing: border-box;
  border: 0;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.cws-row[data-active] {
  background: var(--dsw-alias-bg-layer-2, #f2f3f5);
}
.cws-row:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-brand-primary, #0f1115));
  outline-offset: -2px;
}
.cws-row-main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.cws-row-text {
  display: -webkit-box;
  overflow: hidden;
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: 1.5;
  color: var(--dsw-alias-label-primary, #0f1115);
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
.cws-row-meta {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  padding-top: 1px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--dsw-alias-label-secondary, #6b7280);
  white-space: nowrap;
}
.cws-row-role {
  font-weight: 500;
}
.cws-mark {
  border-radius: var(--dsw-radius-xs, 4px);
  background: var(--dsw-alias-state-business-tertiary, #dfe6fd);
  color: var(--dsw-alias-label-primary, #0f1115);
  font-weight: 600;
}
.cws-notes {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 2px 2px 0;
}
.cws-note {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary, #6b7280);
}
.cws-note[data-error] {
  color: var(--dsw-alias-state-error-primary, #d92d20);
}
.cws-empty {
  padding: 8px 10px 10px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary, #6b7280);
}
/*
 * The revealed message lives in the host's transcript, so its highlight is a
 * class the plugin adds to that row for one moment and removes again.
 */
[data-chat-turn].cws-reveal-target {
  animation: cws-reveal-flash ${REVEAL_FLASH_MS}ms ease-out 1;
  border-radius: var(--dsw-radius-md, 10px);
}
@keyframes cws-reveal-flash {
  0% {
    background-color: var(--dsw-alias-bg-layer-2, #f2f3f5);
    box-shadow: inset 0 0 0 2px var(--dsw-alias-brand-primary, #0f1115);
  }
  100% {
    background-color: transparent;
    box-shadow: inset 0 0 0 2px transparent;
  }
}
@media (prefers-reduced-motion: reduce) {
  [data-chat-turn].cws-reveal-target {
    animation: none;
    outline: 2px solid var(--dsw-alias-brand-primary, #0f1115);
  }
}
/*
 * The searched words inside the revealed message. Painted through the CSS
 * Custom Highlight API, so the host's text nodes are never rewritten. The API
 * allows only a few properties, so "bold" is drawn as a text stroke on top of
 * the heavier weight where the engine honours it.
 */
::highlight(cws-find-match) {
  background-color: var(--dsw-alias-state-business-tertiary, #dfe6fd);
  color: var(--dsw-alias-label-primary, #0f1115);
  font-weight: 700;
  -webkit-text-stroke: 0.4px currentColor;
  text-decoration: underline;
}
/* The message the reader was sent to keeps a quiet outline while it is active. */
[data-chat-turn].cws-active-target {
  border-radius: var(--dsw-radius-md, 10px);
  outline: 2px solid var(--dsw-alias-brand-primary, #0f1115);
  outline-offset: 2px;
}
@media (hover: hover) {
  .cws-row:hover {
    background: var(--dsw-alias-bg-layer-2, #f2f3f5);
  }
}
`

    /** Escape one literal word for a regular expression. */
    function escapeWord(word) {
      return word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }

    /** Split a query into lowercase words; every word must appear in a message. */
    function splitWords(query) {
      return Array.from(new Set(query.toLowerCase().split(/\s+/).filter(Boolean)))
    }

    /** Render text with every searched word marked. */
    function renderMarked(text, words) {
      if (words.length === 0) return text
      const pattern = words.slice().sort((left, right) => right.length - left.length).map(escapeWord).join('|')
      if (pattern === '') return text
      return text.split(new RegExp(`(${pattern})`, 'gi')).map((part, index) => (index % 2 === 1
        ? h('mark', { key: `mark-${index}`, className: 'cws-mark' }, part)
        : part))
    }

    /** Concatenated text of one message's text blocks, or undefined when it has none. */
    function messageText(message) {
      if (message === null || typeof message !== 'object' || !Array.isArray(message.content)) return undefined
      const parts = []
      for (const block of message.content) {
        if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
          parts.push(block.text)
        }
      }
      if (parts.length === 0) return undefined
      const text = parts.join('\n')
      return text === '' ? undefined : text
    }

    /**
     * Read the user and assistant messages out of a Session event window.
     * `user/message` carries no turn number, so the walk tracks the latest
     * `turn/start`; that turn is what the transcript anchors and scrolls by.
     * @param entries - contiguous event-window entries.
     * @returns messages in conversation order with seq, turn, time, and text.
     */
    function collectMessages(entries) {
      const messages = []
      let turn = 0
      for (const entry of entries) {
        if (entry === null || typeof entry !== 'object' || entry.type !== 'event') continue
        const event = entry.event
        if (event === null || typeof event !== 'object') continue
        if (event.type === 'turn/start') {
          if (event.data !== null && typeof event.data === 'object' && typeof event.data.turn === 'number') {
            turn = event.data.turn
          }
          continue
        }
        const role = event.type === 'user/message' ? 'user'
          : event.type === 'assistant/message' ? 'assistant'
            : undefined
        if (role === undefined) continue
        const message = role === 'user' ? event.data : event.data === undefined ? undefined : event.data.message
        const text = messageText(message)
        if (text === undefined) continue
        const sourceKind = message !== null && typeof message === 'object'
          && message.source !== null && typeof message.source === 'object'
          && typeof message.source.kind === 'string'
          ? message.source.kind
          : ''
        const ownTurn = role === 'assistant'
          && event.data !== null && typeof event.data === 'object'
          && typeof event.data.turn === 'number'
          ? event.data.turn
          : turn
        messages.push({
          seq: typeof event.seq === 'number' ? event.seq : 0,
          turn: ownTurn,
          time: typeof event.time === 'number' ? event.time : 0,
          role,
          sourceKind,
          text,
        })
      }
      return messages
    }

    /**
     * Take the window around the first matching word.
     * @param text - the message text.
     * @param words - lowercase words already known to appear.
     * @returns a bounded single-line excerpt with ellipses where it was cut.
     */
    function snippetOf(text, words) {
      const lowered = text.toLowerCase()
      let index = -1
      for (const word of words) {
        const found = lowered.indexOf(word)
        if (found >= 0 && (index < 0 || found < index)) index = found
      }
      const start = index < 0 ? 0 : Math.max(0, index - Math.floor(SNIPPET_CHARS / 3))
      const slice = text.slice(start, start + SNIPPET_CHARS).replace(/\s+/g, ' ').trim()
      return `${start > 0 ? '…' : ''}${slice}${start + SNIPPET_CHARS < text.length ? '…' : ''}`
    }

    /** One line of secondary status under the results. */
    function Note({ text, error }) {
      return h('p', { className: 'cws-note', 'data-error': error === true ? '' : undefined }, text)
    }

    /**
     * The find-in-chat control: a magnifier while collapsed, and the field with
     * its matching messages while expanded.
     * @param props - session-bound reads, reveal, and localized copy.
     * @returns the dock entry.
     */
    function WordSearchDock(props) {
      const { translate: t, readWindow, readBinding, formatTime, onLoadOlder, reveal, mark, unmark } = props
      const session = props.session
      const [expanded, setExpanded] = useState(false)
      const [query, setQuery] = useState('')
      const [settled, setSettled] = useState('')
      const [attempt, setAttempt] = useState(0)
      const [revision, setRevision] = useState(0)
      const [paging, setPaging] = useState(false)
      const [activeSeq, setActiveSeq] = useState(0)
      const [results, setResults] = useState({ phase: 'idle', query: '', items: [], hasMore: false, failedPaging: false })
      /** Pages each distinct query already pulled, so Enter cannot page the log again. */
      const pagesByQuery = useRef(new Map())
      const inputRef = useRef(null)
      const normalized = query.trim()

      // The field updates per keystroke; the search waits for the typing pause.
      useEffect(() => {
        if (settled === normalized) return undefined
        const timer = setTimeout(() => { setSettled(normalized) }, SEARCH_DEBOUNCE_MS)
        return () => { clearTimeout(timer) }
      }, [normalized, settled])

      // Expanding puts the caret where the user expects it.
      useEffect(() => {
        if (!expanded) return
        inputRef.current?.focus()
      }, [expanded])

      const collapse = useCallback(() => {
        setExpanded(false)
      }, [])

      const clearQuery = useCallback(() => {
        setQuery('')
        setActiveSeq(0)
        inputRef.current?.focus()
      }, [])

      /** Filter the loaded window; the only place result rows are produced. */
      const scan = useCallback(() => {
        const snapshot = readWindow()
        const entries = snapshot === undefined || !Array.isArray(snapshot.entries) ? [] : snapshot.entries
        const words = splitWords(settled)
        if (words.length === 0) return { items: [], hasMore: false }
        const items = []
        for (const message of collectMessages(entries)) {
          const lowered = message.text.toLowerCase()
          if (!words.every(word => lowered.includes(word))) continue
          items.push({
            seq: message.seq,
            turn: message.turn,
            role: message.role,
            sourceKind: message.sourceKind,
            time: message.time,
            snippet: snippetOf(message.text, words),
            signature: normalizeForMatch(message.text).slice(0, SIGNATURE_CHARS),
          })
        }
        items.reverse()
        return { items, hasMore: snapshot !== undefined && snapshot.hasMore === true }
      }, [settled, readWindow])

      // Follow the window: a streaming answer or a paged page rescans the rows
      // without re-requesting history. A stream publishes per chunk, so bumps
      // are coalesced instead of rescanning the window on every token.
      useEffect(() => {
        let dispose
        let source
        let timer
        const bump = () => {
          if (timer !== undefined) return
          timer = setTimeout(() => {
            timer = undefined
            setRevision(value => value + 1)
          }, 120)
        }
        const attach = () => {
          const binding = readBinding()
          if (binding === undefined || binding.eventSource === source) return
          if (typeof dispose === 'function') dispose()
          source = binding.eventSource
          dispose = source.subscribe(bump)
        }
        attach()
        setRevision(value => value + 1)
        return () => {
          if (timer !== undefined) clearTimeout(timer)
          if (typeof dispose === 'function') dispose()
        }
      }, [readBinding])

      // Rows for the settled words and the current window.
      useEffect(() => {
        if (settled === '') {
          setResults({ phase: 'idle', query: '', items: [], hasMore: false, failedPaging: false })
          return
        }
        setResults((current) => {
          const next = scan()
          return {
            phase: 'ready',
            query: settled,
            items: next.items,
            hasMore: next.hasMore,
            failedPaging: current.phase === 'ready' ? current.failedPaging : false,
          }
        })
      }, [settled, revision, scan])

      // Extend the window with older pages, once per query and at most PAGE_LIMIT
      // pages: coverage is reported honestly instead of paging an endless log.
      useEffect(() => {
        if (settled === '') return undefined
        let cancelled = false
        let pages = pagesByQuery.current.get(settled) ?? 0
        if (pages >= PAGE_LIMIT) return undefined
        setPaging(true)
        const run = async () => {
          try {
            while (!cancelled && pages < PAGE_LIMIT) {
              const current = readWindow()
              if (current === undefined || current.hasMore !== true) break
              const binding = readBinding()
              if (binding === undefined) break
              const lifecycle = binding.session.getSnapshot()
              if (lifecycle === undefined || lifecycle.openState !== 'open' || lifecycle.loadingOlder === true) break
              // The Session refuses a second concurrent page itself; a throw
              // here means this search cannot extend the window further.
              await onLoadOlder()
              if (cancelled) return
              pages += 1
              pagesByQuery.current.set(settled, pages)
            }
          } catch {
            if (!cancelled) setResults(current => ({ ...current, phase: 'ready', failedPaging: true }))
          } finally {
            if (!cancelled) setPaging(false)
          }
        }
        void run()
        return () => {
          cancelled = true
        }
      }, [settled, attempt, onLoadOlder, readBinding, readWindow])

      const items = Array.isArray(results.items) ? results.items : []
      const shown = items.length > SHOWN_LIMIT ? items.slice(0, SHOWN_LIMIT) : items
      const words = settled === '' ? [] : splitWords(settled)
      const ready = results.phase === 'ready' && results.query === settled && settled !== ''
      const activeItem = activeSeq === 0 ? undefined : items.find(entry => entry.seq === activeSeq)

      // Keep the searched words marked inside the message the reader landed on,
      // including after the transcript re-renders (streaming, paging). Collapsing
      // the panel or clearing the field removes the marks.
      const activeTurn = activeItem === undefined ? 0 : activeItem.turn
      useEffect(() => {
        if (!expanded || activeItem === undefined || activeTurn <= 0) {
          unmark()
          return
        }
        mark(activeItem, words)
      }, [expanded, activeTurn, activeSeq, settled, revision, mark, unmark])

      // The marks and the outline belong to the plugin's mount, not to the page.
      useEffect(() => () => { unmark() }, [unmark])

      /** Notes that qualify coverage; they are shown in both the list and empty states. */
      const notes = []
      if (ready && !paging && results.hasMore) notes.push(h(Note, { key: 'truncated', text: t('truncated') }))
      if (ready && results.failedPaging) notes.push(h(Note, { key: 'failed', text: t('error'), error: true }))
      if (ready && results.failedPaging) notes.push(h(Note, { key: 'failed-detail', text: t('noneOlder') }))
      if (items.length > shown.length) {
        notes.push(h(Note, { key: 'shown', text: t('shown', { shown: shown.length, total: items.length }) }))
      }
      if (paging) notes.push(h(Note, { key: 'paging', text: t('loadingHistory') }))

      let body = null
      if (ready && shown.length === 0 && !paging) {
        body = h('div', { className: 'cws-empty' }, `${t('none')} ${t('exactHint')}`)
      } else if (ready && shown.length > 0) {
        body = h('ul', {
          className: 'cws-results',
          role: 'list',
          'aria-label': t('results'),
          tabIndex: 0,
          'aria-busy': paging ? 'true' : undefined,
        }, shown.map(item => h('li', { key: `${item.seq}-${item.role}` },
          h('button', {
            type: 'button',
            className: 'cws-row',
            title: t('reveal'),
            'data-active': item.seq === activeSeq ? '' : undefined,
            onClick: () => {
              setActiveSeq(item.seq)
              void reveal(item, words)
            },
          },
          h('span', { className: 'cws-row-main' },
            h('span', { className: 'cws-row-text' }, renderMarked(item.snippet, words))),
          h('span', { className: 'cws-row-meta' },
            h('span', { className: 'cws-row-role' },
              item.role === 'assistant'
                ? t('assistant')
                : item.sourceKind !== '' && item.sourceKind !== 'user' ? t('context') : t('user')),
            h('span', null, formatTime(item.time)))))))
      } else if (ready) {
        body = h('div', { className: 'cws-empty' }, t('loadingHistory'))
      }

      // A blank Conversation has no message to find yet.
      if (session !== undefined && session !== null && session.blank === true) return null

      const magnifier = h('svg', {
        width: 15,
        height: 15,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        'aria-hidden': true,
        focusable: false,
        style: { display: 'block' },
      }, h('circle', { cx: 7, cy: 7, r: 4.25 }), h('path', { d: 'M10.2 10.2 13.4 13.4' }))

      if (!expanded) {
        return h('div', { className: 'cws-dock' },
          h('style', { dangerouslySetInnerHTML: { __html: STYLES } }),
          h('button', {
            type: 'button',
            className: 'cws-launcher',
            title: t('open'),
            'aria-label': t('open'),
            'aria-expanded': false,
            onClick: () => { setExpanded(true) },
          }, magnifier))
      }

      return h('div', { className: 'cws-dock', 'data-expanded': '' },
        h('style', { dangerouslySetInnerHTML: { __html: STYLES } }),
        h('div', { className: 'cws-bar' },
          h('span', { className: 'cws-glyph' }, magnifier),
          h('input', {
            ref: inputRef,
            className: 'cws-input',
            type: 'search',
            value: query,
            placeholder: t('placeholder'),
            'aria-label': t('inputLabel'),
            autoComplete: 'off',
            spellCheck: false,
            onChange: (event) => { setQuery(event.target.value) },
            onKeyDown: (event) => {
              if (event.key !== 'Escape') {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  setAttempt(value => value + 1)
                }
                return
              }
              // Dismissing search must never reach the host's double-Escape
              // "stop the running turn" gesture.
              event.preventDefault()
              event.stopPropagation()
              if (query !== '') clearQuery()
              else collapse()
            },
          }),
          ready ? h('span', { className: 'cws-count', role: 'status', 'aria-live': 'polite' }, t('found', { count: items.length })) : null,
          query === '' ? null : h('button', {
            type: 'button',
            className: 'cws-iconButton',
            'aria-label': t('clear'),
            title: t('clear'),
            onClick: clearQuery,
          }, h('svg', {
            width: 13,
            height: 13,
            viewBox: '0 0 14 14',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.5,
            strokeLinecap: 'round',
            'aria-hidden': true,
            focusable: false,
            style: { display: 'block' },
          }, h('path', { d: 'M3.5 3.5 10.5 10.5' }), h('path', { d: 'M10.5 3.5 3.5 10.5' }))),
          h('button', {
            type: 'button',
            className: 'cws-iconButton',
            'aria-label': t('collapse'),
            title: t('collapse'),
            'aria-expanded': true,
            onClick: collapse,
          }, h('svg', {
            width: 13,
            height: 13,
            viewBox: '0 0 14 14',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.5,
            strokeLinecap: 'round',
            'aria-hidden': true,
            focusable: false,
            style: { display: 'block' },
          }, h('path', { d: 'M2.5 5 7 9.5 11.5 5' }))),
        ),
        body,
        notes.length === 0 ? null : h('div', { className: 'cws-notes', role: 'status', 'aria-live': 'polite' }, notes))
    }

    /** Collapse whitespace and Markdown punctuation so rendered text matches the raw message. */
    function normalizeForMatch(value) {
      return value.replace(/[*_`#>~[\]()]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
    }

    /** The scroll container the Conversation renders its transcript into. */
    function conversationScroller() {
      if (typeof document === 'undefined') return null
      return document.querySelector('[data-conversation-scroll]')
    }

    /**
     * The transcript row that renders one message.
     *
     * A turn owns several rows carrying the same `data-chat-turn` — the user
     * input, each assistant step, the process group — so the turn alone does
     * not name the message. The row is chosen by its flow kind first and then by
     * the message's own opening used as a text signature, so a click lands on
     * the message it came from instead of the turn's first row.
     * @param item - the result row being revealed.
     * @returns the matching host row, or null while it is not rendered.
     */
    function findMessageRow(item) {
      if (typeof document === 'undefined' || item === null || typeof item !== 'object') return null
      const turn = item.turn
      if (typeof turn !== 'number' || turn <= 0) return null
      const scroller = conversationScroller()
      const scope = scroller === null ? document : scroller
      if (typeof scope.querySelectorAll !== 'function') return null
      const rows = Array.from(scope.querySelectorAll(`[data-chat-turn="${turn}"]:not([hidden])`))
      if (rows.length === 0) return null
      const wanted = item.role === 'assistant'
        ? ['assistant-step']
        : ['user', 'steering', 'context']
      let candidates = rows.filter(row => wanted.includes(row.getAttribute('data-chat-flow-kind') ?? ''))
      if (candidates.length === 0) candidates = rows
      if (candidates.length === 1) return candidates[0]
      const signature = typeof item.signature === 'string' ? item.signature : ''
      if (signature !== '') {
        const exact = candidates.find(row => normalizeForMatch(row.textContent ?? '').includes(signature))
        if (exact !== undefined) return exact
      }
      // Several assistant steps in one turn: the answer is the last one.
      return item.role === 'assistant' ? candidates[candidates.length - 1] : candidates[0]
    }

    /**
     * Ranges covering every wanted word inside one rendered row.
     * @param row - the host row.
     * @param words - lowercase words to find.
     * @returns the ranges, bounded by HIGHLIGHT_RANGE_LIMIT.
     */
    function collectWordRanges(row, words) {
      if (typeof document === 'undefined' || typeof NodeFilter === 'undefined') return []
      if (row === null || !Array.isArray(words) || typeof document.createTreeWalker !== 'function') return []
      const wanted = words.filter(word => typeof word === 'string' && word !== '')
      if (wanted.length === 0) return []
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const text = node.nodeValue
          if (text === null || text.trim() === '') return NodeFilter.FILTER_REJECT
          const parent = node.parentElement
          if (parent === null) return NodeFilter.FILTER_REJECT
          const tag = parent.tagName
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA') return NodeFilter.FILTER_REJECT
          return NodeFilter.FILTER_ACCEPT
        },
      })
      const ranges = []
      let node = walker.nextNode()
      while (node !== null && ranges.length < HIGHLIGHT_RANGE_LIMIT) {
        const text = node.nodeValue ?? ''
        const lowered = text.toLowerCase()
        for (const word of wanted) {
          let from = 0
          for (;;) {
            const at = lowered.indexOf(word, from)
            if (at < 0 || ranges.length >= HIGHLIGHT_RANGE_LIMIT) break
            const range = document.createRange()
            range.setStart(node, at)
            range.setEnd(node, at + word.length)
            ranges.push(range)
            from = at + word.length
          }
        }
        node = walker.nextNode()
      }
      return ranges
    }

    /**
     * Paint the ranges with the CSS Custom Highlight API, so the host's text
     * nodes are never rewritten; the stylesheet draws them bold.
     * @param ranges - the ranges to paint.
     * @returns how many ranges were painted.
     */
    function paintRanges(ranges) {
      clearPaintedRanges()
      if (!Array.isArray(ranges) || ranges.length === 0) return 0
      if (typeof CSS === 'undefined' || CSS.highlights === undefined || typeof Highlight !== 'function') return 0
      try {
        CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges))
      } catch {
        return 0
      }
      return ranges.length
    }

    /** Drop the painted ranges. */
    function clearPaintedRanges() {
      if (typeof CSS === 'undefined' || CSS.highlights === undefined) return
      CSS.highlights.delete(HIGHLIGHT_NAME)
    }

    /** The row the reader was last sent to; it keeps the active outline. */
    let activeRow = null

    /** Outline one row and release the previous one. */
    function setActiveRow(row) {
      if (activeRow === row) return
      if (activeRow !== null && activeRow.classList !== undefined) activeRow.classList.remove(ACTIVE_TARGET_CLASS)
      activeRow = row
      if (row !== null && row.classList !== undefined) row.classList.add(ACTIVE_TARGET_CLASS)
    }

    /** Center the matched word rather than the whole (possibly long) message. */
    function scrollRangeIntoView(range) {
      if (range === null || typeof range.getBoundingClientRect !== 'function') return false
      const rect = range.getBoundingClientRect()
      if (rect === null || rect.height === 0) return false
      const scroller = conversationScroller()
      if (scroller === null || typeof scroller.getBoundingClientRect !== 'function') return false
      const box = scroller.getBoundingClientRect()
      const delta = rect.top - box.top - (box.height / 2) + (rect.height / 2)
      try {
        if (typeof scroller.scrollBy === 'function') scroller.scrollBy({ top: delta, behavior: 'smooth' })
        else scroller.scrollTop += delta
      } catch {
        return false
      }
      return true
    }

    /**
     * Mark a message's words, give its row the active outline, and optionally
     * flash and scroll it. Shared by the click and by the re-mark that follows a
     * transcript re-render.
     * @param item - the result row.
     * @param words - lowercase words to mark.
     * @param flash - whether to pulse the row once.
     * @param scroll - whether to move the transcript to the words.
     * @returns whether the row was found.
     */
    function markMessage(item, words, flash, scroll) {
      const row = findMessageRow(item)
      if (row === null) return false
      setActiveRow(row)
      const ranges = collectWordRanges(row, words)
      paintRanges(ranges)
      if (flash === true && row.classList !== undefined) {
        row.classList.add(REVEAL_CLASS)
        setTimeout(() => { row.classList.remove(REVEAL_CLASS) }, REVEAL_FLASH_MS)
      }
      if (scroll === true) {
        const centered = ranges.length > 0 ? scrollRangeIntoView(ranges[0]) : false
        if (!centered && typeof row.scrollIntoView === 'function') {
          try {
            row.scrollIntoView({ block: 'center', behavior: 'smooth' })
          } catch {
            // Scrolling is the host's; a refusal leaves the reader where they were.
          }
        }
      }
      return true
    }

    /**
     * Page the message into the window and send the reader to it.
     * The Conversation exposes no navigation API, so this works on the host's
     * own turn anchor after `loadThrough()` has paged the turn in.
     * @param item - the result row.
     * @param words - lowercase words to mark.
     * @returns whether the message was found.
     */
    async function revealMessage(item, words) {
      if (typeof document === 'undefined') return false
      const tick = () => new Promise((resolve) => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { resolve() })
        else setTimeout(resolve, 16)
      })
      let row = findMessageRow(item)
      for (let attempt = 0; row === null && attempt < 45; attempt += 1) {
        await tick()
        row = findMessageRow(item)
      }
      if (row === null) return false
      return markMessage(item, words, true, true)
    }

    return {
      inject: ['slots', 'locale', 'sessions'],

      /** Register the find-in-chat control for every open Conversation. */
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { en, ru }), 'dsh-chat-word-search: dictionaries')
        const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
        const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
        const isToday = (value) => {
          const now = new Date()
          const then = new Date(value)
          return now.getFullYear() === then.getFullYear()
            && now.getMonth() === then.getMonth()
            && now.getDate() === then.getDate()
        }

        /**
         * The face for one Session, cached so the component's effects see stable
         * function identities across renders. Every read resolves the live
         * binding at call time: a Session that ends while the panel is open
         * fails soft instead of reading a stale window.
         */
        const faces = new Map()
        const faceFor = (sessionId) => {
          const cached = faces.get(sessionId)
          if (cached !== undefined) return cached
          const face = {
            translate: t,
            readBinding: () => ctx.sessions.binding(sessionId),
            readWindow: () => {
              const binding = ctx.sessions.binding(sessionId)
              return binding === undefined ? undefined : binding.eventSource.getSnapshot()
            },
            onLoadOlder: async () => {
              const binding = ctx.sessions.binding(sessionId)
              if (binding === undefined) throw new Error('session unavailable')
              await binding.session.loadOlder()
            },
            reveal: async (item, words) => {
              const binding = ctx.sessions.binding(sessionId)
              if (binding !== undefined) {
                try {
                  const lifecycle = binding.session.getSnapshot()
                  if (lifecycle !== undefined && lifecycle.openState === 'open') {
                    // The turn-jump loader: page until the message's seq is covered.
                    await binding.session.loadThrough(item.seq)
                  }
                } catch {
                  // A refused page is not fatal: the row may already be rendered.
                }
              }
              const landed = await revealMessage(item, words)
              return landed
            },
            mark: (item, words) => markMessage(item, words, false, false),
            unmark: () => {
              clearPaintedRanges()
              setActiveRow(null)
            },
            formatTime: (value) => {
              if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return ''
              try {
                return isToday(value) ? time.format(new Date(value)) : date.format(new Date(value))
              } catch {
                return ''
              }
            },
          }
          faces.set(sessionId, face)
          return face
        }

        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: ENTRY_ID,
          order: ENTRY_ORDER,
          locale: NS,
          inject: (sessionId) => faceFor(sessionId),
        }, WordSearchDock))
      },
    }
  },
})
