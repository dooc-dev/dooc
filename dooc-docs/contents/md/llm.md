# LLM chat

Open **LLM** in the workspace tools to see provider cards in the central page. Use the chat icon to open a conversation at the far left. The chat temporarily replaces navigation; **Close** restores it without losing the conversation. On smaller screens the chat opens as a dismissible overlay.

## Providers and API keys

OpenAI, Anthropic, Gemini, and OpenRouter are listed from the start. Enter an API key on a provider card to save it and make that provider available in the chat composer. The check icon means the key is saved, not that the provider has verified access. Use the trash icon to remove a key. Each provider has a default model; change the model ID in the composer when needed. There are no connection names, custom endpoint fields, or key-injection switches.

Keys and model choices are saved automatically in this browser's localStorage, shared across workspaces and tabs on the same origin, and survive reloads and browser restarts. They are not encrypted; scripts allowed on the same origin can access them. Clearing browser site data removes these settings. A storage failure is shown on the card and does not enable an unsaved key.

Credentials never enter the dooc server, workspace files, source exports, URLs, or prompts. Only pressing **Send** starts a request, directly from the browser to the selected provider's fixed API endpoint. Provider charges and browser-access restrictions apply. Conversations remain in memory only.

Existing enabled built-in connections from the old tab cache migrate once, preserving their chosen model. For duplicate providers the last saved connection is used. Disabled and custom connections are not enabled automatically. The original tab cache is retained so its data remains recoverable; new edits and removals apply to the new browser cache.

## Choose the context

Use **Current document** to attach the open editor buffer, including unsaved changes, or **Selected lines** to attach the current selection. With no selection, Selected lines uses the cursor's line. Expand a context item to inspect its text, or remove it before sending.

Hover or keyboard-focus a heading, source fold control, document row, or resource control to reveal **Ask LLM**. Its small prompt card lets you send a message about that section or add the selected content to the chat. A heading includes its descendants through the next heading of the same or higher level. An SVG or icon resource supplies its source text. Binary files cannot be attached as text.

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

Press **Send** or Ctrl+Enter (Command+Enter on macOS). Each request includes the conversation so far and the context explicitly selected for that message. **Sent context** records the exact submitted text. Replies are displayed as text; they do not execute tools or modify documents automatically.

**Cancel** stops waiting for the response. It cannot undo work already accepted by the provider. Failed requests keep the draft and attachments so you can correct the connection and retry. **New chat** clears the conversation and its context. Switching workspaces also starts a new chat so content from one workspace does not enter another workspace's conversation. Conversations are kept in memory and are lost on a full reload.

Each request is limited to 16 newly attached context items and 256,000 characters across the conversation. Responses are limited to 2 MB and requests time out after two minutes. Select a smaller range or start a new chat when a limit is reached.

The integrations use the providers' documented APIs: [OpenRouter chat completions](https://openrouter.ai/docs/api/reference/overview), [OpenAI chat completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create), [Gemini OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai), and [Anthropic Messages](https://platform.claude.com/docs/en/api/messages).
