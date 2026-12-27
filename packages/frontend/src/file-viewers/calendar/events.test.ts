import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { readCalendar } from "./events.js";

it("respects timezone labels, all-day boundaries, exception dates and rescheduled events", () => {
    const { events, limited } = readCalendar(
        readFileSync("dooc-docs/contents/catalog/calendar/launch.ics", "utf8"),
    );
    expect(limited).toBe(false);
    expect(events.map((event) => event.start)).toEqual([
        "2027-03-02",
        "2027-03-09",
        "2027-03-13",
        "2027-03-13",
        "2027-03-24",
        "2027-03-30",
        "2027-04-06",
    ]);
    expect(events[0]?.time).toContain("Asia/Tokyo");
    expect(events[2]).toMatchObject({
        time: "All day",
        end: "2027-03-14",
        description: "Free entry.\nLast tour at 16:30.",
    });
    expect(events[3]?.time).toContain("UTC");
    expect(events[4]?.title).toBe("Debrief");
});

it("limits unbounded series and excludes cancellations", () => {
    const result = readCalendar(
        [
            "BEGIN:VCALENDAR",
            "BEGIN:VEVENT",
            "UID:id",
            "DTSTART:20270304T010000Z",
            "RRULE:FREQ=DAILY",
            "END:VEVENT",
            "BEGIN:VEVENT",
            "UID:skip",
            "STATUS:CANCELLED",
            "DTSTART:20270303T010000Z",
            "END:VEVENT",
            "END:VCALENDAR",
        ].join("\r\n"),
    );
    expect(result.limited).toBe(true);
    expect(result.events).toHaveLength(512);
    expect(result.events[0]?.start).toBe("2027-03-04");
});

it("distinguishes empty calendars from invalid input", () => {
    expect(readCalendar("BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR").events).toEqual([]);
    expect(() => readCalendar("not a calendar")).toThrow();
});
