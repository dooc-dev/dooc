// Run testNavCreate() in a browser on an edit page with at least one document.
window.testNavCreate = async () => {
    const assert = (condition, message) => {
        if (!condition) throw new Error(message);
    };
    const wait = async (test) => {
        for (let i = 0; i < 100; i++) {
            if (test()) return;
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error(`Timed out: ${test.toString()}`);
    };
    const rootTrigger = document.querySelector(".nav-create");
    const childTrigger = document.querySelector(".nav-row > .new");
    const template = document.querySelector("[data-page-subformats]");
    const originalFormats = template.innerHTML;
    const libraries = document.querySelector("[data-page-libraries]");
    const originalLibraries = libraries.innerHTML;
    const connections = window.__doocConnections;
    const transport = connections?.items.get(connections.active) ?? window;
    const originalFetch = transport.fetch;
    const originalRefresh = window.__docsRefreshNav;
    const originalNavigate = window.__docsNavigate;
    const requests = [];
    let navigation;
    let fail = true;
    window.__docsRefreshNav = async () => {};
    window.__docsNavigate = async (path) => {
        navigation = path;
    };
    transport.fetch = async (url, options) => {
        if (new URL(url, location.href).pathname !== "/api/create")
            return originalFetch.call(transport, url, options);
        requests.push(JSON.parse(options.body));
        return fail
            ? Response.json({ error: "Try again" }, { status: 409 })
            : Response.json({ path: "/added-page" });
    };
    const menu = document.querySelector("#nav-page-menu");
    const key = (value) =>
        document.activeElement.dispatchEvent(
            new KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true }),
        );
    try {
        template.content.textContent = JSON.stringify([{ ext: "issue" }, { ext: "release" }]);
        libraries.content.textContent = JSON.stringify(["urls"]);
        rootTrigger.click();
        assert(
            menu.matches(":popover-open") && !document.querySelector(".nav-new"),
            "The button opens a type menu before creating a form",
        );
        const triggerRect = rootTrigger.getBoundingClientRect();
        const menuRect = menu.getBoundingClientRect();
        assert(
            menuRect.top <= triggerRect.top && menuRect.bottom >= triggerRect.bottom,
            "The add menu covers the original plus button position",
        );
        assert(
            [...menu.querySelectorAll(":scope > button")].every((button) =>
                button.firstElementChild?.matches("svg"),
            ),
            "All page types begin with their icon in matching menu rows",
        );
        key("End");
        assert(document.activeElement.dataset.pageType === "format", "End focuses Format");
        key("Home");
        assert(document.activeElement.dataset.pageType === "markdown", "Home focuses Markdown");
        key("ArrowUp");
        assert(
            document.activeElement.dataset.pageType === "format",
            "Menu keyboard navigation wraps",
        );
        key("Escape");
        assert(
            !menu.matches(":popover-open") && document.activeElement === rootTrigger,
            "Escape closes the menu and restores focus",
        );

        childTrigger.click();
        const markdown = menu.querySelector('[data-page-type="markdown"]');
        markdown.focus();
        key("ArrowRight");
        const markdownMenu = menu.querySelector("#nav-subformat-menu");
        assert(
            markdownMenu.matches(":popover-open") && document.activeElement.dataset.page === "New",
            "Markdown opens its submenu with New focused",
        );
        assert(
            [...markdownMenu.querySelectorAll("button")]
                .map((button) => button.dataset.page)
                .join(",") === "New,Import",
            "New and Import are grouped under Markdown",
        );
        key("ArrowLeft");
        assert(
            !markdownMenu.matches(":popover-open") && document.activeElement === markdown,
            "Leaving the submenu restores focus to Markdown",
        );
        markdown.click();
        markdownMenu.querySelector('[data-page="New"]').click();
        let form = document.querySelector(".nav-new");
        assert(
            !form.querySelector("select") && document.activeElement === form.elements.title,
            "Markdown New focuses the page title",
        );
        form.elements.title.value = "Draft page";
        form.elements.title.dispatchEvent(new Event("input"));
        assert(form.elements.name.value === "Draft page.md", "Markdown still suggests a filename");
        form.requestSubmit();
        assert(
            form.querySelector(".nav-new-go").disabled,
            "Repeated submissions are blocked while saving",
        );
        await wait(() => form.querySelector(".err").textContent === "Try again");
        assert(
            form.elements.title.value === "Draft page" &&
                !form.querySelector(".nav-new-go").disabled,
            "Failure retains the draft and allows retry",
        );
        assert(
            requests[0].parent === childTrigger.dataset.parent && !requests[0].subformat,
            "Markdown keeps its selected parent",
        );
        fail = false;
        form.requestSubmit();
        await wait(() => !form.isConnected);
        assert(!navigation, "Markdown keeps the existing post-create navigation behavior");

        rootTrigger.click();
        const dropdown = menu.querySelector('[data-page-type="subformat"]');
        const formatsMenu = menu.querySelector("#nav-subformat-menu");
        assert(
            dropdown.hasAttribute("popovertarget"),
            "Subformat starts as a dropdown in the add menu",
        );
        dropdown.click();
        assert(
            !document.querySelector(".nav-new") &&
                formatsMenu.querySelectorAll("button").length === 2,
            "Subformat opens existing choices directly without a form, title or description",
        );
        const sideRect = formatsMenu.getBoundingClientRect();
        assert(
            Math.abs(sideRect.left - menu.getBoundingClientRect().right - 4) < 1 &&
                Math.abs(sideRect.top - dropdown.getBoundingClientRect().top) < 1,
            "Subformat choices open to the right, aligned with their menu row",
        );
        key("End");
        assert(
            document.activeElement.dataset.page === "release",
            "Dropdown keyboard navigation stays within existing formats",
        );
        key("Escape");
        assert(
            menu.matches(":popover-open") &&
                !formatsMenu.matches(":popover-open") &&
                document.activeElement === dropdown,
            "Escape from the dropdown returns to the type menu",
        );
        fail = true;
        const originalLeft = menu.style.left;
        menu.style.left = `${innerWidth - menu.offsetWidth - 8}px`;
        dropdown.click();
        assert(
            Math.abs(
                formatsMenu.getBoundingClientRect().right - menu.getBoundingClientRect().left + 4,
            ) < 1,
            "Choices open to the left when the add menu reaches the right edge",
        );
        menu.style.left = originalLeft;
        formatsMenu.querySelector('[data-page="release"]').click();
        assert(
            dropdown.disabled && menu.getAttribute("aria-busy") === "true",
            "Choosing a format blocks duplicate requests while adding",
        );
        await wait(() => menu.querySelector(".err").textContent === "Try again");
        assert(
            !dropdown.disabled && menu.matches(":popover-open"),
            "Failed additions keep the dropdown available for retry",
        );
        fail = false;
        dropdown.click();
        formatsMenu.querySelector('[data-page="release"]').click();
        await wait(() => navigation);
        const added = requests.at(-1);
        assert(
            added.subformat === "release" &&
                added.title === "release" &&
                !("name" in added) &&
                added.parent === rootTrigger.dataset.parent,
            "A single dropdown choice adds a child of the document root using the format name without a Markdown file",
        );
        assert(
            navigation === "/added-page" && !menu.matches(":popover-open"),
            "The added page opens and the menu closes",
        );
        navigation = undefined;
        childTrigger.click();
        dropdown.click();
        formatsMenu.querySelector('[data-page="issue"]').click();
        await wait(() => navigation);
        assert(
            requests.at(-1).parent === childTrigger.dataset.parent,
            "Subformat additions preserve the selected parent",
        );

        template.content.textContent = "[]";
        rootTrigger.click();
        dropdown.click();
        assert(
            !dropdown.disabled &&
                formatsMenu.matches(":popover-open") &&
                formatsMenu.querySelector(".language-empty").textContent,
            "An empty registry opens the dropdown with an explanation",
        );
        key("Escape");
        key("ArrowDown");
        assert(
            document.activeElement.dataset.pageType === "library",
            "Keyboard navigation continues to Library after dismissing the empty menu",
        );
        navigation = undefined;
        document.activeElement.click();
        assert(
            Math.abs(
                formatsMenu.getBoundingClientRect().left - menu.getBoundingClientRect().right - 4,
            ) < 1,
            "Library choices use the same position to the right",
        );
        const library = formatsMenu.querySelector("button[data-page]");
        const libraryName = library.dataset.page;
        library.click();
        await wait(() => navigation);
        const libraryRequest = requests.at(-1);
        assert(
            libraryRequest.library === libraryName &&
                libraryRequest.title === libraryName &&
                !("subformat" in libraryRequest) &&
                libraryRequest.parent === rootTrigger.dataset.parent,
            "Library choices create a root library page with the selected name",
        );
        rootTrigger.click();
        assert(
            document.activeElement.dataset.pageType === "markdown",
            "Reopening the menu focuses Markdown",
        );
        document.activeElement.click();
        markdownMenu.querySelector('[data-page="New"]').click();
        form = document.querySelector(".nav-new");
        form.querySelector(".nav-new-cancel").click();
        assert(
            !form.isConnected && document.activeElement === rootTrigger,
            "Cancel restores focus to the originating button",
        );
        return "Passed: type menu, keyboard, child/root placement, direct dropdown, errors, retry, submit payloads, navigation and unavailable state";
    } finally {
        if (menu.matches(":popover-open")) menu.hidePopover();
        document.querySelector(".nav-new-item")?.remove();
        template.innerHTML = originalFormats;
        libraries.innerHTML = originalLibraries;
        transport.fetch = originalFetch;
        window.__docsRefreshNav = originalRefresh;
        window.__docsNavigate = originalNavigate;
    }
};
