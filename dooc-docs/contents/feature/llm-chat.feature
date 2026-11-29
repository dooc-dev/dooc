name: LLM chat with explicit document context
area: Runtime
status: Shipped
priority: Normal
summary: |
  The central LLM page lists OpenAI, Anthropic, Gemini, and OpenRouter. Adding an API key saves it in the user's browser cache and enables that provider in the far-left chat. Icon controls match the workspace UI; model selection stays in the composer. Fixed provider endpoints receive credentials directly from the browser, never through the dooc server or workspace files. Document, line, section, resource, file, and configured skill context remain explicit. Workspace changes clear conversation state, failures retain drafts, and cancellation and request limits bound work. Responses remain text and cannot execute tools or edit documents automatically. Unit and Node/browser-workspace regressions use controlled provider responses.
