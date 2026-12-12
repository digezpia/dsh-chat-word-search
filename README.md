# dsh-chat-word-search

Find-in-chat for DeepSeek Harness: type words and see every message of the open chat that contains
them.

A DeepSeek Harness plugin bundle (browser half) named `@local/chat-word-search`.

## Install

The package is a DSH bundle with a browser half, installed as a local directory — it is not
published to npm.

1. Clone this repository somewhere stable.
2. Install it into a profile: in the GUI open **Plugins → Add plugin** and pick this folder (the one
   with `package.json`), or from a shell add it as a linked bundle:
   `dsh plugin --profile <name> add link:<absolute path to this folder>`.
3. Reload the GUI page (`Ctrl+Shift+R`). If the field does not appear, restart the app so the new
   client module generation is loaded.
4. Open any chat and type into **Search in this chat**.

Turning the bundle off in **Plugins** removes the field; nothing is stored or indexed either way.

## What it adds

A **Search in this chat** field in the input dock of every open Conversation, directly above the
composer — beside the host's own Todo panel and Goal bar. Typing words lists every user and assistant
message of *that* chat that contains all of them.

Each row shows the matched message's excerpt with the searched words marked, who said it
(**You**, **Context** for injected user-role context, **Assistant**), and when — the clock time for
today, the date for older messages. Results are newest first, and the counter in the field reports how
many messages matched.

## How it works

1. Open a chat and type in **Search in this chat**. Matching starts after a 160 ms pause.
2. Every word you type must appear in the same message, in any order and at any distance; a message
   that contains only some of the words is not a match. Case is ignored.
3. The search runs over the chat's own event window, so it also asks that chat's history loader for
   older messages and the count covers the whole conversation, not just the visible part.
   `Loading earlier messages…` shows while that happens. Very long chats stop after eight history
   pages; the note under the results then says the search covered only the loaded part, so a "no
   results" answer is never silently a half-searched one.
4. While a query is active, a new answer or a newly loaded page is picked up automatically.
5. `Enter` repeats the search, `Escape` clears the field (and does not reach the host's
   stop-the-turn gesture), × clears and returns focus to the field.

Nothing is indexed or stored: the bar reads the Session's event window in the browser — paging older
history through the chat's own loader — and disappears when the field is cleared.

## Limitations

- **No jump to a message.** A result cannot scroll the transcript to its message: the Conversation
  view owns that position. Results are for reading in place; the chat stays open behind the bar.
- **Literal word matching.** Case is ignored, but forms are not: `error` does not match `errors`, and
  there is no stemming or fuzzy matching. Symbols are literal too.
- **User and assistant messages only.** Tool output, reasoning, and system prompt sections are not
  searched — they are not messages of the chat.
- **At most 200 rows are drawn** for one query in a very long chat; the note says how many messages
  matched in total.
- **Blank chats show no bar** until their first message exists.
- **Partial coverage on very long chats.** The eight-page bound exists so one search cannot page a
  whole 100 000-event log.
