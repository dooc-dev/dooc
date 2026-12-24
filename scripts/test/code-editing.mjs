import { EditorView, ViewPlugin } from "@codemirror/view";
import { gitBaseState } from "../../packages/frontend/src/edit-git-diff.ts";
import { createTextfileEditors } from "../../packages/frontend/src/edit-textfile.ts";

// Bundle with esbuild and run testCodeEditing() in a browser on a local HTTP origin.
window.testCodeEditing = async () => {
    const assert = (condition, message) => {
        if (!condition) throw new Error(message);
    };
    const wait = async (test) => {
        for (let i = 0; i < 200; i++) {
            if (test()) return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error(`Timed out: ${test.toString()}`);
    };
    const originalFetch = window.fetch;
    let content = "const value = 1;\n";
    let gitBase = content;
    let saves = 0;
    let validations = 0;
    let mounts = 0;
    let failSave = false;
    let rejectSave = false;
    window.fetch = async (_url, options) => {
        const input = JSON.parse(options.body);
        if (input.action === "validate") validations++;
        if (input.action === "save") {
            if (rejectSave) return Response.json({ error: "Invalid value" }, { status: 400 });
            if (failSave) return Response.json({ error: "Disk full" }, { status: 503 });
            assert(input.base === content, "Saving must compare against the loaded file");
            content = input.content;
            saves++;
        }
        return Response.json({ content, gitBase });
    };
    const parent = document.createElement("div");
    document.body.append(parent);
    const outer = new EditorView({ parent });
    const editors = createTextfileEditors(
        ViewPlugin.define(() => {
            mounts++;
            return {};
        }),
        () => {},
        () => {},
    );
    const file = "example.ts";
    const dispose = editors.mount(file, parent, outer);
    try {
        await wait(() => parent.querySelector(".cm-textfile-editor .cm-content"));
        const inner = EditorView.findFromDOM(
            parent.querySelector(".cm-textfile-editor .cm-content"),
        );
        assert(!parent.querySelector(".cm-textfile-validate"), "File validation has no button");
        inner.focus();
        inner.contentDOM.dispatchEvent(
            new KeyboardEvent("keydown", {
                key: "F",
                code: "KeyF",
                keyCode: 70,
                shiftKey: true,
                altKey: true,
                bubbles: true,
                cancelable: true,
            }),
        );
        await wait(() => validations === 1);
        await editors.flush();
        const line = inner.contentDOM.firstChild;
        const status = parent.querySelector(".cm-textfile-save-status");
        inner.dispatch({ changes: { from: inner.state.doc.length, insert: "// Edited\n" } });
        assert(status.hidden, "Pending edits must not show a save message");
        await editors.flush();
        assert(status.hidden, "Successful saves must not show a save message");
        assert(saves === 1 && content.endsWith("// Edited\n"), "Edits must still be saved");
        assert(editors.openFileBase(file) === content, "The open preview must survive autosave");
        assert(!Object.hasOwn(editors.previewFiles(), file), "Only unsaved text is sent to render");
        const saved = inner.state;
        await editors.reloadChanged([file]);
        await editors.reloadChanged([".git/HEAD"]);
        assert(inner.state === saved, "Unchanged reloads must preserve the editor state");
        assert(mounts === 1, "Saving must not restart syntax highlighting plugins");
        assert(inner.contentDOM.firstChild === line, "Unchanged code must keep its DOM");
        gitBase = content;
        await editors.reloadChanged([".git/HEAD"]);
        assert(inner.state.field(gitBaseState) === gitBase, "New Git bases must still update");
        content = "const external = 2;\n";
        await editors.reloadChanged([file]);
        assert(inner.state.sliceDoc() === content, "External file edits must still load");
        failSave = true;
        inner.dispatch({ changes: { from: inner.state.doc.length, insert: "// Retry\n" } });
        await editors.flush();
        assert(
            !status.hidden &&
                status.title.includes("Disk full") &&
                status.querySelector("[role=img]").ariaLabel === "Auto-save paused" &&
                !status.textContent,
            "Failed saves must show the error",
        );
        const retry = parent.querySelector(".cm-textfile-retry");
        assert(
            !retry.hidden && retry.ariaLabel === "Retry" && !retry.textContent,
            "Failed saves must offer a labeled retry icon",
        );
        failSave = false;
        retry.click();
        await editors.flush();
        assert(status.hidden && retry.hidden, "A successful retry must clear the save error");
        assert(content.endsWith("// Retry\n"), "A retry must preserve the unsaved content");
        rejectSave = true;
        inner.dispatch({ changes: { from: inner.state.doc.length, insert: "// Rejected\n" } });
        await editors.flush();
        assert(
            !status.hidden && status.title.includes("Invalid value") && retry.hidden,
            "Rejected content must show the error without offering a retry",
        );
        rejectSave = false;
        inner.dispatch({ changes: { from: inner.state.doc.length, insert: "// Accepted\n" } });
        await editors.flush();
        assert(status.hidden && content.endsWith("// Accepted\n"), "A corrected edit must save");
        return {
            assertions:
                "quiet saves, failure and retry, unchanged reload, plugin and DOM preservation, Git base, external edits",
        };
    } finally {
        dispose();
        outer.destroy();
        parent.remove();
        window.fetch = originalFetch;
    }
};
