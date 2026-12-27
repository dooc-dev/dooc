/*!
Lucide icons, https://lucide.dev

ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import {
    Archive,
    Bell,
    Bookmark,
    BookOpen,
    Braces,
    Bug,
    Calendar,
    ChartColumn,
    CircleQuestionMark,
    Clock,
    Cloud,
    Code,
    Database,
    Download,
    EighthNotes,
    FileText,
    Flag,
    FlaskConical,
    Folder,
    GitBranch,
    Globe,
    House,
    type IconNode,
    Image,
    Info,
    Layers,
    Lightbulb,
    Link,
    List,
    ListChecks,
    Lock,
    Mail,
    Map as MapIcon,
    MessageSquare,
    Network,
    Package,
    Palette,
    Pencil,
    Plug,
    Rocket,
    Search,
    Server,
    Settings,
    ShieldCheck,
    Sparkles,
    SquareKanban,
    Star,
    Table,
    Tag,
    Terminal,
    TriangleExclamationPoint,
    Upload,
    User,
    Users,
    Video,
    Wrench,
} from "lucide";

const BLUE = "#7d8de3";
const GREEN = "#5f8e77";
const TEAL = "#408c9e";
const GRAY = "#78869a";
const PURPLE = "#a178a5";
const ORANGE = "#b27c48";

export type StandardIcon = {
    /** Lucide name, also used as the file name. */
    name: string;
    /** Extra search words. The name is always searched. */
    keywords: string;
    svg: string;
};

const icon = (name: string, color: string, keywords: string, node: IconNode): StandardIcon => {
    const body = node
        .map(([tag, attributes]) => {
            const values = Object.entries(attributes).map(
                ([key, value]) => ` ${key}="${value === "currentColor" ? color : value}"`,
            );
            return `<${tag}${values.join("")}/>`;
        })
        .join("");
    return {
        name,
        keywords,
        // The license comment stays with every copy placed in a workspace.
        svg: `<!-- @license Lucide (https://lucide.dev) - ISC -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>\n`,
    };
};

/** Page icons offered to every workspace. Fixed colors, because sidebar icons render as images. */
export const STANDARD_ICONS: readonly StandardIcon[] = [
    // Pages and writing
    icon("house", BLUE, "home overview top index", House),
    icon("file-text", BLUE, "document page", FileText),
    icon("book-open", BLUE, "guide manual readme handbook", BookOpen),
    icon("pencil", BLUE, "edit write draft", Pencil),
    icon("lightbulb", BLUE, "idea concept tip", Lightbulb),
    icon("image", BLUE, "picture photo media", Image),
    icon("video", BLUE, "movie play media", Video),
    icon("eighth-notes", BLUE, "music audio sound media", EighthNotes),
    icon("palette", BLUE, "design color theme", Palette),
    // Organization and planning
    icon("folder", GREEN, "directory collection", Folder),
    icon("archive", GREEN, "box storage old", Archive),
    icon("list", GREEN, "contents index toc", List),
    icon("list-checks", GREEN, "checklist todo task done", ListChecks),
    icon("table", GREEN, "grid spreadsheet csv data", Table),
    icon("square-kanban", GREEN, "board records columns", SquareKanban),
    icon("calendar", GREEN, "date schedule event", Calendar),
    icon("clock", GREEN, "time history", Clock),
    icon("chart-column", GREEN, "bar graph report analytics metrics", ChartColumn),
    icon("map", GREEN, "roadmap location guide", MapIcon),
    icon("flag", GREEN, "milestone goal", Flag),
    icon("tag", GREEN, "label version category", Tag),
    icon("bookmark", GREEN, "save favorite", Bookmark),
    // Development
    icon("code", GRAY, "source develop", Code),
    icon("terminal", GRAY, "cli command shell", Terminal),
    icon("braces", GRAY, "api json reference", Braces),
    icon("settings", GRAY, "config options preferences gear", Settings),
    icon("wrench", GRAY, "tools maintenance development", Wrench),
    // Systems and delivery
    icon("git-branch", TEAL, "version workflow", GitBranch),
    icon("database", TEAL, "storage sql data", Database),
    icon("server", TEAL, "infrastructure system host", Server),
    icon("cloud", TEAL, "hosting deploy", Cloud),
    icon("globe", TEAL, "web website language", Globe),
    icon("network", TEAL, "architecture structure hierarchy", Network),
    icon("package", TEAL, "module library box release", Package),
    icon("layers", TEAL, "stack", Layers),
    icon("plug", TEAL, "plugin extension integration", Plug),
    icon("download", TEAL, "install", Download),
    icon("upload", TEAL, "publish share export", Upload),
    // People and communication
    icon("user", PURPLE, "person profile account", User),
    icon("users", PURPLE, "team people group members", Users),
    icon("message-square", PURPLE, "chat discussion comment", MessageSquare),
    icon("mail", PURPLE, "email contact", Mail),
    icon("bell", PURPLE, "notification alert news", Bell),
    icon("sparkles", PURPLE, "ai agent llm", Sparkles),
    icon("link", PURPLE, "url reference", Link),
    // Status and attention
    icon("rocket", ORANGE, "start launch release quickstart", Rocket),
    icon("star", ORANGE, "favorite important", Star),
    icon("search", ORANGE, "find research", Search),
    icon("info", ORANGE, "about information", Info),
    icon("circle-question-mark", ORANGE, "help faq support", CircleQuestionMark),
    icon(
        "triangle-exclamation-point",
        ORANGE,
        "warning caution alert incident",
        TriangleExclamationPoint,
    ),
    icon("bug", ORANGE, "issue defect debug", Bug),
    icon("flask-conical", ORANGE, "test experiment lab", FlaskConical),
    icon("shield-check", ORANGE, "security policy quality", ShieldCheck),
    icon("lock", ORANGE, "private security secret", Lock),
];
