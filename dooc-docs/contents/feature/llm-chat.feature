name: LLM chat with explicit document context
area: Runtime
status: Shipped
priority: Normal
summary: |
  The editor supports browser-direct LLM connections with explicit current-document, line, section, resource, file, and configured skill context. Connection keys stay in memory unless the user chooses tab-session persistence, are isolated to provider authentication headers, and never enter workspace files or prompts. Provider changes clear the key, workspace changes clear the conversation, and cancellation and request limits bound work. Responses remain text and do not execute tools or edit documents automatically. Unit and Node/browser-workspace regressions cover scope, credentials, failures, and cancellation with controlled provider responses.
