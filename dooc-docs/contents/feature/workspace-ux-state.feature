name: Navigation and workspace state consistency
area: Runtime
status: Shipped
priority: High
summary: |
  Navigation and history retain the latest request across pane changes, slow reads and external updates. Cancellation reaches the workspace transport, the workspace server can read files while waiting for remote Git operations, and navigation avoids body compilation. Files, Git, search, themes and focus preserve their workspace context. Sidebar, drag-and-drop, expanded figure and menu regressions cover the 2026-11-24 UX follow-up.
  Startup shows the themed frame, then navigation metadata and selected-page content. Navigation labels combine measured wait estimates with available response-byte progress. Collapsed sidebars retain page creation and version controls, and nested collection menus remain within the viewport.
  Document and root disclosure controls cycle through closed, immediate children, and all descendants where applicable. Navigation reconciliation retains the root's collapsed state. Loading progress preserves its velocity across byte updates and completion, ignores lagging updates, and measures the selected text once per load. The compact version control retains its value and accessible details while hiding its separate label and status.
