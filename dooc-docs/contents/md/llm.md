# LLM chat

LLM features start off. Open **View settings** in the editor header and select **LLM features** to enable them. Turning the setting off hides the chat and section buttons, closes the chat and stops any reply in progress. If a preview pane is showing the providers page, it returns to the document. Turn the setting back on and choose **Open chat** to resume your conversation. The browser remembers your setting and saved providers across reloads.

Choose **Open chat** in the editor header to start a conversation. On a narrow screen using **Separate pages**, switch to **Edit** and find **Open chat** in **View settings**. The chat opens beside the editor. Drag the top-right corner of the message input upward to enlarge it. With keyboard focus on the handle, use Up or Down to adjust its height. Use the key icon beside the model to manage providers. **Close** hides the chat and keeps the conversation. On smaller screens the chat opens as a dismissible overlay from the right edge.

## Providers and API keys

OpenAI, Anthropic, Gemini, and OpenRouter are listed from the start. Enter an API key on a provider card to save it and make that provider available in the chat composer. The check icon means the key is saved, not that the provider has verified access. Use the trash icon to remove a key. Choose a model from the searchable pulldown in the composer, even before adding a key. A crossed-key icon on the right marks a provider without a saved key. The model and key share one control: click the model to open the list, or the key to open provider settings as an overlay. Each list row also has a key action at its right; Ctrl+Enter opens settings for the highlighted model. Closing settings preserves the draft and conversation. There are no connection names, custom endpoint fields, or key-injection switches.

Keys and model choices are saved automatically in this browser's localStorage, shared across workspaces and tabs on the same origin, and survive reloads and browser restarts. They are not encrypted; scripts allowed on the same origin can access them. Clearing browser site data removes these settings. A storage failure is shown on the card and does not enable an unsaved key.

Credentials never enter the dooc server, workspace files, source exports, URLs, or prompts. Only pressing **Send** starts generation, directly from the browser to the selected provider's fixed API endpoint. Provider charges and browser-access restrictions apply. Conversations remain in memory only.

Opening chat loads the [OpenRouter public model catalog](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties) directly from the browser without credentials or conversation data. Its text models with tool support appear under OpenRouter. OpenAI, Anthropic, and Gemini have bundled native model choices because their account model lists require authentication. Local choices and saved model IDs remain available if the public catalog cannot be reached. A listed model still requires the selected provider's key and account access to generate.

New OpenAI and Gemini connections use `chat-latest` and `gemini-flash-latest`. An explicitly selected model stays selected.

Existing enabled built-in connections from the old tab cache migrate once, preserving their chosen model. For duplicate providers the last saved connection is used. Disabled and custom connections are not enabled automatically. The original tab cache is retained so its data remains recoverable; new edits and removals apply to the new browser cache.

## Choose the context

Use `/file` and `$skill` in the message to include files and project skills. Use `@L` references for lines from the open editor, including unsaved changes. Expand a context item to inspect its text; remove its reference from the message to exclude it.

In the right source sidebar, hover a top-level Markdown H1 or H2 with content, or tab to its **Open section agent** button. The conversation includes that heading, its text and its subsections up to the next heading of the same or higher level. The button also works when the heading is folded. Use **Open chat** in the sidebar header for the current document. An SVG or icon resource supplies its source text. Binary files cannot be attached as text.

The conversation's top bar shows its file path and line range. Drag this bar to move it, including on touch screens. With the bar focused, arrow keys move it; Shift moves it further. The card stays inside the visible viewport. There is no dimmed or blurred backdrop, and the rest of the page remains usable. **Move to sidebar** in the upper-right corner moves the same conversation to the right sidebar, preserving messages and the draft. **Send** stays in the lower-right corner. **Close** or Escape hides the conversation without clearing it.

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

For a section in an open editor, the agent can read its current source and apply requested edits through `read_section` and `write_section`. It reads before writing, and can replace only that selected range. The scope stays selected for follow-up messages. File, skill, and line references supply read-only context. Read-only versions cannot be changed.

Edits use the editor's normal Undo history and follow its existing autosave setting. If the source changes outside the agent, is closed, or switches to another file, the agent refuses to overwrite it. Select the section again to continue with the new source. No tool accepts an arbitrary file path or writes outside the selected range.

**Cancel** stops pending requests and further edits. Completed edits remain visible and can be undone in the editor, even if a later provider request fails. Failed requests keep the draft, context, and actual conversation so you can retry or give a follow-up. **New chat** clears the conversation and its context. Switching workspaces also starts a new chat so content from one workspace does not enter another workspace's conversation. Conversations are kept in memory and are lost on a full reload.

Each request is limited to 16 newly attached context items and 256,000 characters across the serialized conversation. Responses are limited to 2 MB and requests time out after two minutes. One send makes at most six provider requests, including tool-result continuations. Select a smaller range or start a new chat when a limit is reached.

The integrations use the providers' documented APIs: [OpenRouter chat completions](https://openrouter.ai/docs/api/reference/overview), [OpenAI chat completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create), [Gemini OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai), and [Anthropic Messages](https://platform.claude.com/docs/en/api/messages).
