/**
 * Browser half of chat word search: a find-in-chat bar in the Conversation's
 * input dock, directly above the composer.
 *
 * The bar belongs to one Session: it reads that Session's event window
 * (`sessions.binding(sessionId).eventSource`), pages older history through the
 * Session's own `loadOlder()` verb so "all messages" means all of them, and
 * lists every user or assistant message that contains the typed words. It
 * keeps no index, copies no log, and imports no Harness Client package; every
 * colour comes from the host theme tokens, with a fallback where a token is
 * absent from an older theme.
 *
 * The Conversation owns the transcript, so a row cannot scroll the reader to
 * its message: results are a reading surface, not a jump target.
 */
window.__ModuleLoader__.load({
  id: '@local/chat-word-search',

  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    /** Dictionary namespace for the bar's copy. */
    const NS = 'chatWordSearch'
    /** Typing pause before a scan, and before older history is requested. */
    const SEARCH_DEBOUNCE_MS = 160
    /** Older-history pages one query may load (~50–500 events each) before coverage is reported as partial. */
    const PAGE_LIMIT = 8
    /** Rows rendered at once; the window can hold thousands of events. */
    const SHOWN_LIMIT = 200
    /** Excerpt bound in characters, wide enough for the word to keep its sentence. */
    const SNIPPET_CHARS = 220
    /** Dock entry id, and its position after Todo (0) and Goal (10) and before the queue strip (20). */
    const ENTRY_ID = 'chat-word-search'
    const ENTRY_ORDER = 15

    const en = {
      placeholder: 'Search in this chat',
      inputLabel: 'Search messages in this chat',
      clear: 'Clear search',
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
      placeholder: 'Поиск в этом чате',
      inputLabel: 'Поиск по сообщениям этого чата',
      clear: 'Очистить поиск',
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
    // renders: the bar sits between the host's Todo card and the composer card.
    const STYLES = `
.cws-dock {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: calc(100% - 4 * var(--dsh-composer-dock-inset, 0px));
  max-width: var(--dsh-composer-card-max-width, 100%);
  min-width: 0;
  margin: 0 auto;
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
.cws-clear {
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
.cws-clear:hover {
  background: var(--dsw-alias-bg-layer-2, #f2f3f5);
  color: var(--dsw-alias-label-primary, #0f1115);
}
.cws-clear:focus-visible {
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
  padding: 6px 8px;
  border-radius: var(--dsw-radius-sm, 8px);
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
     * @param entries - contiguous event-window entries.
     * @returns the messages in conversation order with their session seq and time.
     */
    function collectMessages(entries) {
      const messages = []
      for (const entry of entries) {
        if (entry === null || typeof entry !== 'object' || entry.type !== 'event') continue
        const event = entry.event
        if (event === null || typeof event !== 'object') continue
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
        messages.push({
          seq: typeof event.seq === 'number' ? event.seq : 0,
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
     * The find-in-chat bar: one field over this Session's messages and the list
     * of every message containing the typed words.
     * @param props - session-bound reads plus localized copy.
     * @returns the dock entry.
     */
    function WordSearchDock(props) {
      const { translate: t, readWindow, readBinding, formatTime, onLoadOlder } = props
      const session = props.session
      const [query, setQuery] = useState('')
      const [settled, setSettled] = useState('')
      const [attempt, setAttempt] = useState(0)
      const [revision, setRevision] = useState(0)
      const [paging, setPaging] = useState(false)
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

      const clearQuery = useCallback(() => {
        setQuery('')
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
            role: message.role,
            sourceKind: message.sourceKind,
            time: message.time,
            snippet: snippetOf(message.text, words),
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

      // Rows for the settled words and the current window. The field's value is
      // immediate; scanning waits for the typing pause so a keystroke does not
      // walk the whole window and re-render every row.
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
        }, shown.map(item => h('li', {
          key: `${item.seq}-${item.role}`,
          className: 'cws-row',
        },
        h('span', { className: 'cws-row-main' },
          h('span', { className: 'cws-row-text' }, renderMarked(item.snippet, words))),
        h('span', { className: 'cws-row-meta' },
          h('span', { className: 'cws-row-role' },
            item.role === 'assistant'
              ? t('assistant')
              : item.sourceKind !== '' && item.sourceKind !== 'user' ? t('context') : t('user')),
          h('span', null, formatTime(item.time))))))
      } else if (ready) {
        body = h('div', { className: 'cws-empty' }, t('loadingHistory'))
      }

      // A blank Conversation has no message to find yet: the bar appears with
      // the first message so the new-session home stays uncluttered.
      if (session !== undefined && session !== null && session.blank === true) return null

      return h('div', { className: 'cws-dock' },
        h('style', { dangerouslySetInnerHTML: { __html: STYLES } }),
        h('div', { className: 'cws-bar' },
          h('span', { className: 'cws-glyph' },
            h('svg', {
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
            }, h('circle', { cx: 7, cy: 7, r: 4.25 }), h('path', { d: 'M10.2 10.2 13.4 13.4' }))),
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
              else event.currentTarget.blur()
            },
          }),
          ready ? h('span', { className: 'cws-count', role: 'status', 'aria-live': 'polite' }, t('found', { count: items.length })) : null,
          query === '' ? null : h('button', {
            type: 'button',
            className: 'cws-clear',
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
          }, h('path', { d: 'M3.5 3.5 10.5 10.5' }), h('path', { d: 'M10.5 3.5 3.5 10.5' })))),
        body,
        notes.length === 0 ? null : h('div', { className: 'cws-notes', role: 'status', 'aria-live': 'polite' }, notes))
    }

    return {
      inject: ['slots', 'locale', 'sessions'],

      /** Register the find-in-chat bar for every open Conversation. */
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { en, ru }), 'chat-word-search: dictionaries')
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
         * binding at call time: a Session that ends while the bar is mounted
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
