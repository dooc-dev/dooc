import { type CalendarEvent, day, isoDate, readCalendar } from "./calendar/events.js";
import { viewerTheme } from "./theme.js";

const layout = `
<style>
${viewerTheme}
:host{display:block;min-width:0}
*{box-sizing:border-box}
section{container-type:inline-size;overflow:hidden;color:var(--doc-fg,CanvasText);
    --edge:var(--doc-border,color-mix(in srgb,currentColor 16%,transparent));
    --soft:var(--doc-bg-2,color-mix(in srgb,currentColor 6%,transparent));--accent:var(--doc-accent,LinkText);
    font:500 13px/1.5 var(--font-sans,system-ui,sans-serif);font-variant-numeric:tabular-nums;
    background:var(--doc-bg,Canvas);border:1px solid var(--edge);border-radius:12px;text-align:left}
nav{display:flex;gap:5px;align-items:center;padding:10px 14px;border-bottom:1px solid var(--edge)}
strong{font-size:16px;flex:auto;letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
button{background:none;color:inherit;border:0;border-radius:7px;padding:4px 8px;
    font:inherit;min-height:30px;cursor:pointer}
:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
button:hover{background:var(--soft)}
nav button[aria-label]{font-size:21px;line-height:1;width:30px}
.calendar{display:grid;grid-template-columns:minmax(250px,42%) 1fr}
.grid{padding:12px;display:grid;grid-template-columns:repeat(7,1fr);grid-template-rows:24px repeat(6,36px);gap:3px;
    text-align:center;align-self:start}
.grid span{font-size:11px;color:var(--doc-fg-2,inherit);padding:3px 0}
.grid button{position:relative;min-width:0;min-height:36px;padding:0 0 4px}
.grid button:focus-visible{outline-offset:1px}
.grid button.has{background:color-mix(in srgb,var(--accent) 10%,transparent);font-weight:650}
.grid button.has:hover{background:color-mix(in srgb,var(--accent) 18%,transparent)}
.grid .has::after{content:"";border:2px solid var(--accent);border-radius:100%;
    position:absolute;bottom:4px;left:calc(50% - 2px)}
.grid button[aria-pressed=true]{box-shadow:inset 0 0 0 2px var(--accent)}
.grid button[aria-current=date]{color:var(--accent);text-decoration:underline}
@media (forced-colors: active) {
    .grid button[aria-pressed=true]{border:2px solid Highlight}
    .grid .has::after{border-color:ButtonText}
    button:hover{text-decoration:underline}
}
.agenda{border-left:1px solid var(--edge);min-width:0;contain:size;overflow:auto;overscroll-behavior:contain}
article{display:flex;align-items:start;gap:14px;padding:12px 14px}
article+article{border-top:1px solid var(--edge)}
time{width:66px;flex:none;text-align:center;color:var(--accent);font-weight:650}
h3{font:650 14px/1.45 system-ui,sans-serif;margin:0 0 2px}
article div{min-width:0;overflow-wrap:anywhere}
small{display:block;font-size:12px;color:var(--doc-fg-2,currentColor)}
p{white-space:pre-wrap;margin:5px 0 0}
output{display:block;padding:14px;overflow-wrap:anywhere;color:var(--doc-fg-2,inherit)}
output.error{color:var(--doc-danger,inherit)}
output.limited{color:var(--doc-warn,inherit);border-top:1px solid var(--edge)}
@container(max-width:550px){
    .calendar{grid-template-columns:100%}.agenda{height:clamp(160px,24vh,212px);border-left:none;border-top:1px solid var(--edge)}
    nav{padding:9px;gap:0}strong{font-size:14px}
}
</style>
<section><output role="status" data-preview-loading="calendar"><span>Loading calendar…</span></output></section>`;

const controls = `
<nav aria-label="Calendar navigation"><strong aria-live="polite"></strong>
<button type="button">Today</button>
<button type="button" aria-label="Previous month">‹</button>
<button type="button" aria-label="Next month">›</button></nav>
<div class="calendar"><div class="grid"></div><div class="agenda" role="region" tabindex="0" aria-label="Agenda" aria-live="polite"></div></div>`;

const monthName = new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
});
const short = new Intl.DateTimeFormat("en-GB", { month: "short", day: "numeric", timeZone: "UTC" });

function label(tag: string, text: string) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
}

function card(event: CalendarEvent) {
    const article = document.createElement("article");
    const first = Date.parse(event.start);
    article.append(
        label(
            "time",
            event.start === event.end
                ? short.format(first)
                : short.formatRange(first, Date.parse(event.end)),
        ),
    );
    const details = document.createElement("div");
    details.append(label("h3", event.title), label("small", event.time));
    if (event.location) details.append(label("small", event.location));
    if (event.description) details.append(label("p", event.description));
    article.append(details);
    return article;
}

function mount(root: HTMLElement, events: CalendarEvent[], limited: boolean) {
    root.innerHTML = controls;
    const title = root.querySelector("strong");
    const grid = root.querySelector<HTMLElement>(".grid");
    const agenda = root.querySelector<HTMLElement>(".agenda");
    if (!title || !grid || !agenda) return;
    const now = new Date();
    const today = isoDate(now.getTime() - now.getTimezoneOffset() * 60_000);
    const first = new Date(events[0]?.start ?? today);
    const month = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1));
    if (limited) {
        const notice = label(
            "output",
            "Preview limited to 512 occurrences per series and 4,096 events overall.",
        );
        notice.className = "limited";
        root.append(notice);
    }

    const render = () => {
        const start = month.getTime();
        const end = Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1);
        const entries = events.filter(
            (event) => event.start < isoDate(end) && event.end >= isoDate(start),
        );
        title.textContent = monthName.format(month);
        grid.replaceChildren(
            ...["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((weekday) => label("span", weekday)),
        );
        let selected: string | undefined;
        const show = (filter?: string) => {
            const visible = filter
                ? entries.filter((event) => event.start <= filter && event.end >= filter)
                : entries;
            agenda.replaceChildren(...visible.map(card));
            if (!visible.length)
                agenda.append(
                    label("output", selected ? "No events on this day." : "No events this month."),
                );
            agenda.scrollTop = 0;
        };
        for (let time = start; time < end; time += day) {
            const date = isoDate(time);
            const count = entries.filter(
                (event) => event.start <= date && date <= event.end,
            ).length;
            const button = document.createElement("button");
            button.type = "button";
            button.setAttribute(
                "aria-label",
                `${date} · ${count}${count === 1 ? " event" : " events"}`,
            );
            button.setAttribute("aria-pressed", "false");
            button.textContent = String(new Date(time).getUTCDate());
            if (time === start)
                button.style.gridColumnStart = String(((month.getUTCDay() + 6) % 7) + 1);
            if (count) button.className = "has";
            if (date === today) button.setAttribute("aria-current", "date");
            button.onclick = () => {
                grid.querySelector("[aria-pressed=true]")?.setAttribute("aria-pressed", "false");
                selected = selected === date ? undefined : date;
                button.setAttribute("aria-pressed", String(!!selected));
                show(selected);
            };
            grid.append(button);
        }
        show();
    };
    root.querySelectorAll("nav button").forEach((button, i) => {
        button.addEventListener("click", () => {
            if (!i) month.setUTCFullYear(now.getFullYear(), now.getMonth(), 1);
            else month.setUTCMonth(month.getUTCMonth() + (i === 1 ? -1 : 1));
            render();
        });
    });
    render();
}

export default class CalendarViewer extends HTMLElement {
    declare file: File;
    async connectedCallback() {
        const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
        root.innerHTML = layout;
        const section = root.querySelector("section");
        const status = root.querySelector("output");
        if (!section || !status) return;
        if (this.file.size > 4 * 1024 * 1024) {
            status.className = "error";
            status.textContent = "This calendar exceeds the 4 MB preview limit.";
            return;
        }
        try {
            const source = await this.file.text();
            if (!status.isConnected) return;
            const { events, limited } = readCalendar(source);
            if (!events.length) status.textContent = "No scheduled events in this calendar.";
            else mount(section, events, limited);
        } catch {
            status.className = "error";
            status.textContent =
                "Unable to read this iCalendar file. Check the event dates and recurrence rules.";
            section.replaceChildren(status);
        }
    }
}
