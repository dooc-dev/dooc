import { t } from "./i18n.js";

export const showDialog = (
    title: string,
    content: string | HTMLElement,
    actions: { value: string; label: string; danger?: boolean; valid?: () => boolean }[],
    signal?: AbortSignal,
): Promise<string> =>
    new Promise((resolve) => {
        if (signal?.aborted) return resolve("");
        const dialog = document.createElement("dialog");
        const cancel = () => {
            dialog.close("");
            finish();
        };
        const finish = () => {
            signal?.removeEventListener("abort", cancel);
            dialog.removeEventListener("close", finish);
            dialog.remove();
            resolve(dialog.returnValue);
        };
        dialog.className = "app-dialog";
        dialog.setAttribute("aria-label", title);
        const heading = document.createElement("h2");
        heading.textContent = title;
        const body = typeof content === "string" ? document.createElement("p") : content;
        if (typeof content === "string") body.textContent = content;
        const footer = document.createElement("div");
        footer.className = "dialog-actions";
        for (const [index, action] of actions.entries()) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = action.label;
            button.autofocus = action.value === "";
            button.classList.toggle("danger", !!action.danger);
            button.classList.toggle(
                "primary",
                index === actions.length - 1 && !!action.value && !action.danger,
            );
            button.addEventListener("click", () => {
                if (action.valid && !action.valid()) return;
                dialog.close(action.value);
                finish();
            });
            footer.append(button);
        }
        dialog.append(heading, body, footer);
        dialog.addEventListener("close", finish);
        signal?.addEventListener("abort", cancel, { once: true });
        document.body.append(dialog);
        dialog.showModal();
    });

export const confirmDialog = async (
    message: string,
    action: string,
    danger = false,
    signal?: AbortSignal,
): Promise<boolean> =>
    (await showDialog(
        action,
        message,
        [
            { value: "", label: t("Cancel") },
            { value: "confirm", label: action, danger },
        ],
        signal,
    )) === "confirm";

export const showNotice = (message: string): Promise<string> =>
    showDialog(t("Notice"), message, [{ value: "", label: t("OK") }]);
