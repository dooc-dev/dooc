Authors choose their editors and file formats. dooc follows the file references in `dooc.yaml` and the pages it lists. The same orchestrator runs locally, in a browser, or on hosted and self-hosted servers. People, AI assistants and other systems can read or edit the files with their own tools.

![Use your own editor and any file format. dooc.yaml references the files. Run dooc in a browser or on a server, including your own. People, AI and systems can read and write the same files.](dooc-docs/contents/svg/concept.drawio.svg)

## Write in the form the work needs

Consider a team explaining a design decision. The engineer draws the system in a diagram, records measurements in a CSV, and writes the reasoning in Markdown. Each source can stay in its own format and be maintained with the tool its author uses for that work.

## Connect the sources

The shared rule is to refer to a source wherever the document needs it. A page can show the diagram beside the decision and use the same CSV that another page presents as a table. When the measurements change, the author updates the CSV once. Both pages use the updated values the next time they are rendered. [File embeds](dooc-docs/contents/md/embeds.md)

![A document workspace at a glance](dooc-docs/contents/html/overview.html)

## Read from the question at hand

Someone new to the project can follow the explanation in the order the author set in `dooc.yaml`. A reviewer can open the measurements directly. An AI assistant can follow the page's reference to the same CSV that an analysis tool reads. [Document tree](dooc-docs/contents/md/manifest.md#document-tree)
