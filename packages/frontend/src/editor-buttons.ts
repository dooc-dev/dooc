import {
    assertEditorButton,
    EDITOR_BUTTONS,
    EDITOR_BUTTONS_READY,
    type EditorButton,
} from "./editor-buttons-element.js";

export {
    defineEditorButtons,
    defineSidebarPopover,
    type EditorButton,
} from "./editor-buttons-element.js";

/** Connect an iframe's sidebar to callbacks in the embedding application. */
export function connectEditorButtons(frame: HTMLIFrameElement, initial: readonly EditorButton[]) {
    const origin = new URL(frame.src, frame.ownerDocument.baseURI).origin;
    if (!frame.getAttribute("src")?.trim() || origin === "null")
        throw new TypeError("Set the iframe src to the editor URL before connecting");
    const host = frame.ownerDocument.defaultView ?? window;
    let port: MessagePort | undefined;
    let closed = false;
    const snapshot = (buttons: readonly EditorButton[]) =>
        buttons.map((button) => {
            assertEditorButton(button);
            const { icon, tooltip, size, choice, action, onOpen } = button;
            return {
                icon,
                tooltip,
                size,
                choice: choice && {
                    group: choice.group,
                    label: choice.label,
                    selected: choice.selected,
                    openLabel: choice.openLabel,
                },
                action,
                onOpen,
            };
        });
    let buttons = snapshot(initial);
    const publish = () => {
        if (!frame.contentWindow) return;
        port?.close();
        const { port1, port2 } = new MessageChannel();
        port = port1;
        const current = buttons;
        port1.onmessage = ({ data }) => {
            if (port !== port1) return;
            if (Number.isSafeInteger(data)) current[data]?.action();
            else if (Number.isSafeInteger(data?.open)) current[data.open]?.onOpen?.();
        };
        frame.contentWindow.postMessage(
            {
                type: EDITOR_BUTTONS,
                buttons: current.map(({ icon, tooltip, size, choice }) => ({
                    icon,
                    tooltip,
                    size,
                    choice,
                })),
            },
            origin,
            [port2],
        );
    };
    const onReady = (event: MessageEvent) => {
        if (
            event.source === frame.contentWindow &&
            event.origin === origin &&
            event.data === EDITOR_BUTTONS_READY
        )
            publish();
    };
    host.addEventListener("message", onReady);
    publish();
    return {
        setButtons(next: readonly EditorButton[]) {
            if (closed) return;
            buttons = snapshot(next);
            publish();
        },
        disconnect() {
            closed = true;
            host.removeEventListener("message", onReady);
            port?.postMessage("clear");
            port?.close();
            port = undefined;
        },
    };
}
