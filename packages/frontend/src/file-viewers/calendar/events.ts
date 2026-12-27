import ICAL from "ical.js";

export interface CalendarEvent {
    start: string;
    end: string;
    time: string;
    title: string;
    location: string;
    description: string;
}

export const isoDate = (timestamp: number) => new Date(timestamp).toISOString().slice(0, 10);
export const day = 86_400_000;
const date = (value: ICAL.Time) => value.toString().slice(0, 10);
const clock = (value: ICAL.Time) => value.toString().slice(11, 16);
const cancelled = (component: ICAL.Component) =>
    component.getFirstPropertyValue("status") === "CANCELLED";

// Keep dates in the author's calendar. Converting a floating or all-day event to
// the browser's timezone can silently move it across a day or month boundary.
function occurrence(event: ICAL.Event, start: ICAL.Time, end: ICAL.Time): CalendarEvent {
    const first = date(start);
    let last = date(end);
    const zone =
        event.component.getFirstProperty("dtstart")?.getParameter("tzid") ||
        (start.zone === ICAL.Timezone.utcTimezone ? "UTC" : "");
    let time = "All day";
    if (!start.isDate) {
        time = clock(start);
        if (end.toString() !== start.toString())
            time += ` – ${first !== last ? `${last} ` : ""}${clock(end)}`;
        if (zone) time += ` · ${zone}`;
    }
    if (last > first && (start.isDate || (clock(end) === "00:00" && !end.second)))
        last = isoDate(Date.parse(last) - day);
    return {
        start: first,
        end: last,
        time,
        title: event.summary || "Untitled event",
        location: event.location || "",
        description: event.description || "",
    };
}

export function readCalendar(source: string) {
    const calendar = new ICAL.Component(ICAL.parse(source.replace(/^\uFEFF/, "")));
    if (calendar.name !== "vcalendar") throw new Error("Expected an iCalendar file.");
    const events: CalendarEvent[] = [];
    const exceptions = new Map<string, ICAL.Event[]>();
    const components = calendar.getAllSubcomponents("vevent");
    let limited = false;
    for (const component of components) {
        if (!component.hasProperty("recurrence-id")) continue;
        const override = new ICAL.Event(component, { exceptions: [] });
        const list = exceptions.get(override.uid) ?? [];
        list.push(override);
        exceptions.set(override.uid, list);
    }
    for (const component of components) {
        if (component.hasProperty("recurrence-id") || cancelled(component)) continue;
        if (events.length >= 4096) {
            limited = true;
            break;
        }
        const uid = String(component.getFirstPropertyValue("uid"));
        const event = new ICAL.Event(component, { exceptions: exceptions.get(uid) ?? [] });
        if (!event.startDate) throw new Error("Missing start date.");
        if (!event.isRecurring()) {
            events.push(occurrence(event, event.startDate, event.endDate));
            continue;
        }
        const iterator = event.iterator();
        // Recurrences may have no end. Bound both an individual series and the full agenda.
        for (let count = 0; ; count++) {
            const next = iterator.next();
            if (!next) break;
            if (count >= 512 || events.length >= 4096) {
                limited = true;
                break;
            }
            const details = event.getOccurrenceDetails(next);
            if (!cancelled(details.item.component))
                events.push(occurrence(details.item, details.startDate, details.endDate));
        }
    }
    events.sort(
        (a, b) =>
            a.start.localeCompare(b.start) ||
            Number(b.time === "All day") - Number(a.time === "All day") ||
            a.time.localeCompare(b.time),
    );
    return { events, limited };
}
