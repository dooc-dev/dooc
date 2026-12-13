# Local integrations

`mise run editor` and `mise run reader` load the demo plugins. Their fictional services run locally and do not contact a real ticket, Git, or chat service. Changes to their mock data last until the server restarts.

## Ticket fields

![TaskApp ticket](https://sample.dooc.invalid/tickets/DOC-42)

Enable **Edit**, then double-click the title, priority, assignee, date, estimate, labels, or description. Try the multi-select and add a comment.

## Pull-request review

![GitApp pull request](https://sample.dooc.invalid/pulls/17)

Expand the diff, change the review status, and add a comment. Try collapsing and resizing the card.

## Conversation

![ChatApp conversation](https://sample.dooc.invalid/messages/release-notes#message)

Reply, react, edit your message, and open the attachment. Open this page in another tab to observe refreshed cards.

## Sign-in and plugin management

![Sign-in demo](https://auth.sample.dooc.invalid/tickets/DOC-42)

Open **Plugins**, choose **Sign in** for **Sample plugin (sign-in demo)**, and select Alice or Bob on the local consent page. Sign out to see the disconnected state. The generated workspace keeps demo credentials in its ignored `.dooc/user/` directory.

Reader-provided plugins are listed separately from installed ZIP packages. To try ZIP installation, build the existing sample package with `pnpm run build:sample-extension`, then use **Add plugins** in a separate disposable workspace. See [Plugins](contents/md/plugins.md) for packaging and trust boundaries.

## MCP and export

`mise run editor` and `mise run reader` each start an independent playground. The editor defaults to port 2000 and the reader to port 2001. Pass `--port 4900` to change the application's port. The editor includes in-tab WebMCP. Open **MCP connection** beside **Page layout** in the left sidebar to change modes.

For native HTTP MCP, run `mise run tmp` from the repository root. It starts both applications on a shared, disposable copy of the handbook. Use the MCP URL printed beside **Editor** for editing tools or the one beside **Reader** for read-only tools. See [Development](contents/md/development.md#set-up-and-run) for port options.

After starting `mise run editor`, use its generated workspace to archive the source or build a reader.

```sh
mise run dooc reader embed --format zip build/dev/editor/dooc.yaml build/playground-source
mise run dooc reader embed build/dev/editor/dooc.yaml build/playground-reader
```

The source export keeps the local files, themes, translations, font, grammar and editor-tool configuration. External plugin URLs stay references unless an explicitly configured build plugin supplies snapshots. [Publishing](contents/md/publishing.md) covers HTML snapshots, source ZIPs and live workspaces.
