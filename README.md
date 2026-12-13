# dsh-chat-word-search

Find-in-chat for DeepSeek Harness: type words and see every message of the open chat that contains
them — then jump to one.

A DeepSeek Harness plugin bundle (browser half).

## Install

The package is a DSH bundle with a browser half, installed as a local directory — it is not
published to npm.

1. Clone this repository somewhere stable.
2. Install it into a profile: in the GUI open **Plugins → Add plugin** and pick this folder (the one
   with `package.json`), or from a shell add it as a linked bundle:
   `dsh plugin --profile <name> add link:<absolute path to this folder>`.
3. Reload the GUI page (`Ctrl+Shift+R`). If the button does not appear, restart the app so the new
   client module generation is loaded.
4. Open any chat and click the magnifier above the composer.

Turning the bundle off in **Plugins** removes the button; nothing is stored or indexed either way.

## What it adds

A **magnifier button** in the input dock of every open Conversation, directly above the composer,
right-aligned. Clicking it expands a **Search in this chat** field with the matching messages under
it; the chevron collapses it back. The field appears already focused, and a blank chat shows no
button until its first message.

Each result row shows the matched message's excerpt with the searched words marked, who said it
(**You**, **Context** for injected user-role context, **Assistant**), and when — the clock time for
today, the date for older messages. Results are newest first, and the counter in the field reports how
many messages matched.

**Picking a result scrolls the chat to that message**, centres the matched word, flashes the row, and
**marks the searched words in bold inside the message**, so a match is not just a quotation but the
place in the conversation where it was said. The marked message keeps an outline while it stays the
active result; the marks and the outline disappear when the panel collapses or the field is cleared.

## How it works

1. Open a chat, click the magnifier, type. Matching starts after a 160 ms pause.
2. Every word you type must appear in the same message, in any order and at any distance; a message
   that contains only some of the words is not a match. Case is ignored.
3. The search runs over the chat's own event window, so it also asks that chat's history loader for
   older messages and the count covers the whole conversation, not just the visible part.
   `Loading earlier messages…` shows while that happens. Very long chats stop after eight history
   pages; the note under the results then says the search covered only the loaded part, so a "no
   results" answer is never silently a half-searched one.
4. While a query is active, a new answer or a newly loaded page is picked up automatically.
5. Picking a result pages the message's turn into the window through the Session's
   `loadThrough(seq)` jump loader, picks that message's own row inside the turn, centres the matched
   word, flashes the row, and marks the words in bold.
6. `Enter` repeats the search, `Escape` clears the field and then collapses the panel (and does not
   reach the host's stop-the-turn gesture), the chevron collapses, × clears and returns focus.

Nothing is indexed or stored: the panel reads the Session's event window in the browser — paging older
history through the chat's own loader — and disappears when collapsed.

## How the jump works, and why it can break

The Conversation view owns the transcript and exposes no navigation API, so the jump is the one place
this plugin touches host DOM. It works in two steps:

1. **Find the message's row, not its turn.** A turn renders several rows carrying the same
   `data-chat-turn` — the user input, every assistant step, the process group — so the turn alone is
   not the message. The plugin narrows the turn's rows by `data-chat-flow-kind` (`assistant-step` for
   an answer, `user` / `steering` / `context` for input) and then by the message's own opening used as
   a text signature, which separates several assistant steps in one turn. With one candidate left it
   scrolls `[data-conversation-scroll]` to the first matched word so the word, not just the message, is
   centred.
2. **Mark the words without rewriting the host's markup.** The words are painted with the browser's
   CSS Custom Highlight API (`CSS.highlights` + `::highlight(cws-find-match)`): React stays the only
   owner of that text and the plugin never inserts elements into it. That API allows only a few
   properties, so "bold" is drawn as `font-weight: 700` where the engine honours it plus a
   `-webkit-text-stroke` of the text colour, which thickens the glyphs; an underline and the row
   outline carry the emphasis if a property is ignored.

If a future Harness release renames those attributes, the search keeps working and the jump falls back
to doing nothing rather than throwing.

## Limitations

- **Literal word matching.** Case is ignored, but forms are not: `error` does not match `errors`, and
  there is no stemming or fuzzy matching. Symbols are literal too.
- **User and assistant messages only.** Tool output, reasoning, and system prompt sections are not
  searched — they are not messages of the chat.
- **At most 200 rows are drawn** for one query in a very long chat; the note says how many messages
  matched in total.
- **Row matching is text-based inside the turn.** The flow kind narrows the candidates and the
  message's opening picks one; a message whose text the host renders very differently from its log
  form (for example one that starts with a code fence) falls back to the last assistant step of the
  turn.
- **Word marks need the CSS Custom Highlight API.** Without it the jump still scrolls and flashes, but
  the matched words are not marked; where the API exists but ignores a property, the text stroke and
  underline still make the word stand out.
- **Partial coverage on very long chats.** The eight-page bound exists so one search cannot page a
  whole 100 000-event log.

## License

MIT — see [LICENSE](LICENSE).
