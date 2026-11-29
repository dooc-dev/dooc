# LLM chat

Open **LLM** in the lower-left workspace tools card. The chat appears to the right of the source editor. On smaller screens it opens as a side panel that you can close without losing the conversation.

## Connections and API keys

Expand **Connections and API keys**, choose a provider, and enter a connection name, model ID, and API key. OpenRouter, OpenAI, Anthropic, and Gemini have fixed endpoints. Choose **OpenAI-compatible** for another service or a local model server, and enter its full chat completions endpoint. Custom endpoints must use HTTPS; HTTP is accepted for localhost, 127.0.0.1, and ::1. They must permit browser requests.

Save multiple connections and choose one above the conversation. **Inject API key** controls whether that connection's key is included in its authentication header. Built-in providers require key injection; a custom endpoint can run without authentication. Changing the provider or custom endpoint clears the key field so you must explicitly supply the new destination's key.

Keys stay in memory by default. **Remember connections in this tab** stores the connections, including their keys, in this tab's browser session storage so they survive reloads. This is not encrypted credential storage; scripts allowed on the same origin can access it. Clear the checkbox to remove that saved state, or use **Forget connection** to remove a connection. Keys are never added to document files, source exports, or prompts. Requests go directly from your browser to the selected provider when you press **Send**. Provider charges and browser-access restrictions apply.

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
