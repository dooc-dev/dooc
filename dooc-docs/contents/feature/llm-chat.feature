name: LLM agent with section-scoped editing
area: Runtime
status: Shipped
priority: Normal
summary: |
  The central LLM page lists OpenAI, Anthropic, Gemini, and OpenRouter. Adding an API key saves it in the user's browser cache and enables that provider in chat. A heading or table-of-contents entry opens a movable conversation with user messages, agent replies, and read/write activity. The upper-right docking icon moves the same conversation to the right sidebar. Browser-side tools read and edit only the selected editor range, preserving Undo and the existing autosave setting; stale and read-only sources cannot be overwritten. Other attachments remain read-only. Fixed provider endpoints receive credentials directly from the browser, never through the dooc server or workspace files. Workspace changes clear conversation state, failures retain drafts and completed edits, and cancellation and request limits bound work. Unit and Node/browser-workspace regressions use controlled provider responses.
