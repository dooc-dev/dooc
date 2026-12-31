import {
    type WorkspaceConnection,
    workspaceConnection,
    workspaceConnections,
} from "../../workspace/src/connection.js";
import {
    type DesktopConnection,
    type RelayCredentials,
    validateRelayUrl,
} from "../../workspace/src/mcp-relay.js";
import { pairRelay, relayCommandText, startRelay } from "../../workspace/src/mcp-relay-client.js";
import { primaryAction } from "./form-controls.js";
import { attachWebMcp, detachWebMcp } from "./web-mcp.js";

type Mode = "on" | "off" | "relay";
type Pairing = {
    credentials: RelayCredentials;
    status: string;
    connector?: ReturnType<typeof startRelay>;
};
const pairings = new Map<string, Pairing>();
let desktopUrl: string | undefined;

const pickerStyle = `
#mcp-picker { box-sizing: border-box; max-width: calc(100vw - 16px); overflow-y: auto; }
#mcp-picker [hidden] { display: none !important; }
#mcp-picker form { display: grid; gap: 10px; padding: 8px; border-top: 1px solid var(--c-line); margin-top: 4px; font-size: 12px; }
#mcp-picker [data-relay] { display: grid; gap: 10px; min-width: 0; }
#mcp-picker textarea { font: 12px/1.5 var(--doc-mono, monospace); min-height: 96px; resize: vertical; }
#mcp-picker p { color: var(--c-fg-muted); line-height: 1.4; margin: 0; overflow-wrap: anywhere; }
#mcp-picker [data-relay][hidden] ~ [data-actions] { display: none; }
#mcp-picker [data-actions] { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
#mcp-picker [data-actions] button { width: auto; padding: 6px 12px; border: 1px solid var(--c-line); border-radius: 5px; }
${primaryAction("#mcp-picker [data-actions] button[type=submit]")}
#mcp-picker button:disabled { cursor: default; opacity: .5; }
`;

const modes = [
    ["on", "On", '<path d="M10 2v7M6 4.5a7 7 0 1 0 8 0"/>'],
    ["off", "Off", '<circle cx="10" cy="10" r="7"/><path d="m5 5 10 10"/>'],
    [
        "relay",
        "Relay",
        '<circle cx="5" cy="10" r="2"/><circle cx="15" cy="5" r="2"/><circle cx="15" cy="15" r="2"/><path d="m7 9 6-3M7 11l6 3"/>',
    ],
] as const;

export const attachMcp = (
    url: string | undefined,
    readOnly: boolean,
    desktop?: DesktopConnection,
): void => {
    const preference = JSON.stringify(["dooc.mcp.mode", globalThis.__doocClientBase, readOnly]);
    let mode: Mode = "on";
    let endpoint = url;
    let pending = desktop;
    let updatePicker = () => {};
    let webMcp = false;
    try {
        const saved = JSON.parse(localStorage.getItem(preference) ?? "{}");
        if (saved.endpoint) endpoint = validateRelayUrl(saved.endpoint);
        if (saved.mode === "relay" || saved.mode === "off") mode = saved.mode;
    } catch {
        // Browser storage can be unavailable.
    }
    if (desktop) desktopUrl = desktop.url;
    if (desktopUrl) {
        endpoint = desktopUrl;
        mode = "relay";
    }
    const key = (id: string) => JSON.stringify(["dooc.mcp", endpoint, id, readOnly]);
    const available = () =>
        workspaceConnections().filter(
            (connection) =>
                (connection.serverWebMcp ||
                    (connection.webMcpLifetime && !connection.webMcpLifetime.aborted)) &&
                !connection.revision &&
                (readOnly || !connection.readOnly),
        );
    const start = (connection: WorkspaceConnection, pairing: Pairing) => {
        if (pairing.connector || !endpoint || mode !== "relay") return;
        pairing.connector = startRelay({
            url: endpoint,
            credentials: pairing.credentials,
            execute: (name, args, deadline) =>
                connection.client.request("mcp", { name, args, deadline }),
            status: (message) => {
                pairing.status = message;
                updatePicker();
            },
        });
    };
    const stop = (pairing: Pairing) => {
        void pairing.connector?.stop();
        pairing.connector = undefined;
    };
    const stopAll = () => {
        for (const pairing of pairings.values()) stop(pairing);
    };
    const restore = () => {
        if (mode !== "relay" || !endpoint || pending) return;
        for (const connection of available()) {
            let pairing = pairings.get(key(connection.id));
            // A server can reuse its URL and workspace id for a different project.
            if (!pairing && connection.webMcpLifetime) {
                try {
                    const value = localStorage.getItem(key(connection.id));
                    if (!value) continue;
                    const credentials = JSON.parse(value) as RelayCredentials;
                    if (
                        typeof credentials.browser !== "string" ||
                        typeof credentials.mcp !== "string"
                    )
                        continue;
                    pairing = { credentials, status: "Connecting…" };
                    pairings.set(key(connection.id), pairing);
                } catch {
                    continue;
                }
            }
            if (pairing) start(connection, pairing);
        }
    };
    const trigger = document.querySelector<HTMLButtonElement>("#open-mcp");
    const applyMode = (next: Mode, save = true) => {
        mode = next;
        if (trigger) trigger.dataset.mode = mode;
        if (mode !== "relay") stopAll();
        if (mode === "on") webMcp = attachWebMcp(readOnly);
        else detachWebMcp();
        if (save) {
            try {
                localStorage.setItem(
                    preference,
                    JSON.stringify({
                        mode: desktopUrl && mode === "relay" ? "on" : mode,
                        endpoint: desktopUrl ? undefined : endpoint,
                    }),
                );
            } catch {
                // The choice still applies to this tab.
            }
        }
        restore();
        updatePicker();
    };
    const mountPicker = () => {
        const picker = document.createElement("div");
        picker.id = "mcp-picker";
        picker.className = "theme-picker";
        picker.popover = "auto";
        picker.innerHTML = `<style>${pickerStyle}</style>
            <div role="menu" aria-label="MCP connection">
                ${modes.map(([value, label, icon]) => `<button type="button" role="menuitemradio" aria-label="${label}" data-value="${value}" tabindex="-1"><svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">${icon}</svg>${label}</button>`).join("")}
            </div>
            <form>
                <div data-relay hidden>
                    <label class="titled-field"><span class="field-title">Relay URL</span><input type="url" name="endpoint" required autocomplete="off" spellcheck="false" placeholder="https://relay.example.com"></label>
                    <label class="titled-field"><span class="field-title">Workspace</span><select name="workspace"></select></label>
                </div>
                <p role="status" aria-live="polite"></p>
                <label class="titled-field" data-command hidden><span class="field-title">Run once in your terminal</span><textarea readonly aria-label="Claude MCP registration command" spellcheck="false"></textarea></label>
                <p data-command hidden>This command grants access to the selected workspace. Keep it private.</p>
                <div data-actions>
                    <button type="button" name="copy" hidden>Copy command</button>
                    <button type="button" name="disconnect" hidden>Disconnect</button>
                    <button type="submit" name="connect" hidden>Connect relay</button>
                </div>
            </form>`;
        const form = picker.querySelector("form") as HTMLFormElement;
        const select = form.elements.namedItem("workspace") as HTMLSelectElement;
        const address = form.elements.namedItem("endpoint") as HTMLInputElement;
        const options = [...picker.querySelectorAll<HTMLButtonElement>("[data-value]")];
        const fields = form.querySelector<HTMLElement>("[data-relay]") as HTMLElement;
        const button = (name: string) => form.elements.namedItem(name) as HTMLButtonElement;
        const status = picker.querySelector("[role=status]") as HTMLElement;
        const command = picker.querySelector("textarea") as HTMLTextAreaElement;
        let connecting = false;
        let attempt = 0;
        let open = false;
        const position = () => {
            const anchor = trigger ?? document.getElementById("continuous-reading");
            const rect = anchor?.getBoundingClientRect();
            const below = rect ? innerHeight - rect.bottom : innerHeight;
            const above = rect && rect.top > below;
            const width = mode === "relay" ? 328 : 204;
            picker.style.width = `${width}px`;
            picker.style.left = `${Math.max(8, Math.min(rect?.left ?? 8, innerWidth - width - 8))}px`;
            picker.style.top = above ? "auto" : `${(rect?.bottom ?? 2) + 6}px`;
            picker.style.bottom = above ? `${innerHeight - rect.top + 6}px` : "auto";
            picker.style.maxHeight = `${Math.max(60, (above ? rect.top : below) - 14)}px`;
        };
        updatePicker = () => {
            if (!open) return;
            const relay = mode === "relay";
            const pairing = relay ? pairings.get(key(select.value)) : undefined;
            for (const option of options) {
                const checked = option.dataset.value === mode;
                option.setAttribute("aria-checked", String(checked));
                option.tabIndex = checked ? 0 : -1;
            }
            fields.hidden = !relay;
            address.disabled = !relay || connecting;
            address.readOnly = !!desktopUrl || !!pairing;
            select.disabled = connecting;
            status.textContent =
                mode === "off"
                    ? "MCP is off in this tab."
                    : mode === "on"
                      ? webMcp
                          ? "WebMCP extensions can use the active workspace directly."
                          : "WebMCP is unavailable in this browser."
                      : !select.value
                        ? "Open a workspace to connect a relay."
                        : pending
                          ? `Desktop requests ${pending.readOnly || readOnly ? "read-only" : "read and write"} access to the workspace you select. Connect only if you requested this link in your Desktop assistant.`
                          : (pairing?.status ??
                            (readOnly
                                ? "Read-only access. Not connected."
                                : "Read and write access. Not connected."));
            command.value =
                pairing?.credentials.mcp && endpoint
                    ? relayCommandText(endpoint, pairing.credentials.mcp)
                    : "";
            for (const element of picker.querySelectorAll<HTMLElement>("[data-command]"))
                element.hidden = !command.value;
            button("connect").hidden = !relay || (!!pairing && !pending);
            button("connect").textContent = pending ? "Connect Desktop" : "Connect relay";
            button("connect").disabled =
                connecting || !select.value || !address.value || (!!desktopUrl && !pending);
            button("disconnect").hidden = !pairing;
            button("copy").hidden = !command.value;
        };
        const close = () => {
            picker.hidePopover();
            trigger?.focus({ preventScroll: true });
        };
        for (const option of options)
            option.onclick = () => {
                attempt++;
                connecting = false;
                applyMode(option.dataset.value as Mode);
                if (mode !== "relay") return close();
                position();
                if (!address.readOnly) address.focus();
            };
        picker.addEventListener("keydown", (event) => {
            if (event.target instanceof HTMLOptionElement) return;
            if (event.key === "Escape") {
                event.preventDefault();
                close();
                return;
            }
            const index = options.indexOf(document.activeElement as HTMLButtonElement);
            if (index < 0) return;
            const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            options[(index + step + options.length) % options.length]?.focus();
        });
        select.onchange = updatePicker;
        address.oninput = updatePicker;
        button("copy").onclick = () => {
            void navigator.clipboard.writeText(command.value).then(
                () => {
                    status.textContent = "Command copied";
                },
                () => {
                    command.focus();
                    command.select();
                    status.textContent = "Select and copy the command";
                },
            );
        };
        form.onsubmit = async (event) => {
            event.preventDefault();
            const connection = available().find((item) => item.id === select.value);
            if (mode !== "relay" || !connection || connecting || (desktopUrl && !pending)) return;
            const grant = pending;
            const request = ++attempt;
            try {
                const target = grant?.url ?? validateRelayUrl(address.value.trim());
                connecting = true;
                updatePicker();
                status.textContent = "Connecting…";
                const credentials = grant
                    ? { browser: grant.browser, mcp: "" }
                    : await pairRelay(target, readOnly);
                if (!open || request !== attempt) return;
                if (workspaceConnection(connection.id) !== connection)
                    throw new Error("The selected workspace closed.");
                if (endpoint !== target || grant) stopAll();
                endpoint = address.value = target;
                if (grant) {
                    pairings.clear();
                    pending = undefined;
                    globalThis.__doocDesktopConnection = undefined;
                }
                if (credentials.mcp && connection.webMcpLifetime) {
                    try {
                        localStorage.setItem(key(connection.id), JSON.stringify(credentials));
                    } catch {
                        // Pairing can stay in memory until the tab closes.
                    }
                }
                pairings.set(key(connection.id), { credentials, status: "Connecting…" });
                connecting = false;
                applyMode("relay");
            } catch (error) {
                if (!open || request !== attempt) return;
                connecting = false;
                updatePicker();
                status.textContent = error instanceof Error ? error.message : String(error);
            }
        };
        button("disconnect").onclick = () => {
            const id = key(select.value);
            const pairing = pairings.get(id);
            pairings.delete(id);
            if (pairing) stop(pairing);
            updatePicker();
            try {
                localStorage.removeItem(id);
            } catch {
                status.textContent = "Disconnected. Could not remove saved credentials.";
            }
        };
        picker.addEventListener("beforetoggle", (event) => {
            open = (event as ToggleEvent).newState === "open";
            trigger?.setAttribute("aria-expanded", String(open));
            if (!open) {
                attempt++;
                connecting = false;
                command.value = "";
                window.removeEventListener("resize", position);
                return;
            }
            picker.dataset.theme = document.documentElement.dataset.theme ?? "auto";
            select.replaceChildren();
            for (const connection of available())
                select.add(new Option(connection.label, connection.id));
            const active = workspaceConnection();
            if (active && [...select.options].some((option) => option.value === active.id))
                select.value = active.id;
            address.value = endpoint ?? "";
            updatePicker();
            position();
            window.addEventListener("resize", position);
        });
        picker.addEventListener("toggle", () => {
            if (open) picker.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
        });
        document.body.append(picker);
        if (trigger) {
            trigger.disabled = false;
            trigger.addEventListener("keydown", (event) => {
                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                event.preventDefault();
                picker.showPopover();
            });
        }
        if (pending && available().length) picker.showPopover();
    };
    document.addEventListener("dooc:workspace-connected", restore);
    document.addEventListener("dooc:workspace-closed", (event) => {
        const pairing = pairings.get(key((event as CustomEvent<string>).detail));
        if (pairing) stop(pairing);
    });
    window.addEventListener("pagehide", stopAll);
    window.addEventListener("pageshow", restore);
    applyMode(mode, false);
    if ((!readOnly && trigger) || pending) mountPicker();
};
