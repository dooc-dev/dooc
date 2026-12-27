// A standalone module for JSON notes and inline JSON code blocks.
export default class SummaryViewer extends HTMLElement {
    static async matches(file) {
        try {
            return typeof JSON.parse(await file.text())?.title === "string";
        } catch {
            return false;
        }
    }

    async connectedCallback() {
        const source = await this.file.text();
        if (!this.isConnected) return;
        try {
            const note = JSON.parse(source);
            const heading = document.createElement("strong");
            heading.textContent = note?.title ?? this.file.name;
            const details = document.createElement("small");
            const location = [note.date, note.venue?.room].filter(Boolean);
            if (location.length) details.textContent = ` · ${location.join(" · ")}`;
            const body = document.createElement("p");
            body.textContent = note?.summary ?? "";
            this.replaceChildren(heading, details, body);
            if (!Array.isArray(note.sessions)) return;
            const list = document.createElement("ul");
            for (const session of note.sessions) {
                if (!session?.topic) continue;
                const item = document.createElement("li");
                item.textContent = [session.start, session.topic, session.host]
                    .filter(Boolean)
                    .join(" · ");
                list.append(item);
            }
            this.append(list);
        } catch {
            this.textContent = source;
        }
    }
}
