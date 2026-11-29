# LLM chat

Open **LLM** in the workspace tools to see provider cards in the central page. Use the chat icon to open a conversation at the far right, after the editor. Navigation stays on the left; **Close** hides the chat without losing the conversation. On smaller screens the chat opens as a dismissible overlay from the right edge.

## Providers and API keys

OpenAI, Anthropic, Gemini, and OpenRouter are listed from the start. Enter an API key on a provider card to save it and make that provider available in the chat composer. The check icon means the key is saved, not that the provider has verified access. Use the trash icon to remove a key. Each provider has a default model; change the model ID in the composer when needed. There are no connection names, custom endpoint fields, or key-injection switches.

Keys and model choices are saved automatically in this browser's localStorage, shared across workspaces and tabs on the same origin, and survive reloads and browser restarts. They are not encrypted; scripts allowed on the same origin can access them. Clearing browser site data removes these settings. A storage failure is shown on the card and does not enable an unsaved key.

Credentials never enter the dooc server, workspace files, source exports, URLs, or prompts. Only pressing **Send** starts a request, directly from the browser to the selected provider's fixed API endpoint. Provider charges and browser-access restrictions apply. Conversations remain in memory only.

Existing enabled built-in connections from the old tab cache migrate once, preserving their chosen model. For duplicate providers the last saved connection is used. Disabled and custom connections are not enabled automatically. The original tab cache is retained so its data remains recoverable; new edits and removals apply to the new browser cache.

## Choose the context

Use **Current document** to attach the open editor buffer, including unsaved changes, or **Selected lines** to attach the current selection. With no selection, Selected lines uses the cursor's line. Expand a context item to inspect its text, or remove it before sending.

Hover or keyboard-focus a heading, table-of-contents entry, source fold control, document row, or resource control to reveal **Open section agent**. It opens a floating conversation for that section. A heading includes its descendants through the next heading of the same or higher level. An SVG or icon resource supplies its source text. Binary files cannot be attached as text.

Drag the conversation's title to move it, including on touch screens. With the title focused, arrow keys move it; Shift moves it further. The card stays inside the visible viewport. There is no dimmed or blurred backdrop, and the rest of the page remains usable. **Move to sidebar** in the upper-right corner moves the same conversation to the right sidebar, preserving messages and the draft. **Send** stays in the lower-right corner. **Close** or Escape hides the conversation without clearing it.

The composer also accepts references:

| Reference | Included content |
| --- | --- |
| `@L36` | Line 36 in the currently open editor |
| `@L36-L48` | Lines 36 through 48 in that editor |
| `/contents/md/guide.md` | A file relative to the active workspace |
| `/"notes/design review.md"` | A workspace file with spaces in its name |
| `$review-docs` | The configured project skill named review-docs |

Type `/` or `$` for completion candidates. Use Arrow Down to focus the list and Enter to select a candidate. Skills must be declared in `system.skills` in `dooc.yaml`; only their `SKILL.md` text is attached. Referenced supporting files must be selected separately. Missing files, unknown skills, invalid line ranges, or excessive context stop the send instead of silently changing the scope.

## Conversation behavior

Press **Send** or Ctrl+Enter (Command+Enter on macOS). Each request includes the conversation so far and the context explicitly selected for that message. **Sent context** records the exact submitted text. Your message, agent replies, and read/write activity appear in order. Replies are displayed as plain text.

For a section in an open editor, the agent can read its current source and apply requested edits through `read_section` and `write_section`. It reads before writing, and can replace only that selected range. **Current document** and **Selected lines** also select an editable scope. The scope stays selected for follow-up messages. Other attachments and references are read-only; selecting a document or resource that is not open in an editor provides read-only context. Read-only versions cannot be changed.

Edits use the editor's normal Undo history and follow its existing autosave setting. If the source changes outside the agent, is closed, or switches to another file, the agent refuses to overwrite it. Select the section again to continue with the new source. No tool accepts an arbitrary file path or writes outside the selected range.

**Cancel** stops pending requests and further edits. Completed edits remain visible and can be undone in the editor, even if a later provider request fails. Failed requests keep the draft, context, and actual conversation so you can retry or give a follow-up. **New chat** clears the conversation and its context. Switching workspaces also starts a new chat so content from one workspace does not enter another workspace's conversation. Conversations are kept in memory and are lost on a full reload.

Each request is limited to 16 newly attached context items and 256,000 characters across the serialized conversation. Responses are limited to 2 MB and requests time out after two minutes. One send makes at most six provider requests, including tool-result continuations. Select a smaller range or start a new chat when a limit is reached.

The integrations use the providers' documented APIs: [OpenRouter chat completions](https://openrouter.ai/docs/api/reference/overview), [OpenAI chat completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create), [Gemini OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai), and [Anthropic Messages](https://platform.claude.com/docs/en/api/messages).
