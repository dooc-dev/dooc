import { hasMarkup } from "./markdown-html.js";

// Some GFM literals are introduced by a later host transform without
// source spans. Check each token once, even in a long chain of URLs.
function ambiguousLiteral(text: string) {
    if (!/www\.|https?:\/\/|@/i.test(text)) return false;
    if (text.includes("\\[")) return true;
    if (text.includes("\\@")) return true;
    if (/www\.(?![\p{L}\p{N}])/iu.test(text)) return true;
    const incomplete = /https?:\/\/(?![\p{L}\p{N}])/iu;
    if (incomplete.test(text) && incomplete.test(text.replace(/\x60https?:\/\/\x60/gi, "")))
        return true;
    if (/(?<!https?:)\/\/www\./i.test(text)) return true;
    // An unfinished or unresolved label can acquire a link in a later
    // transform. Ignore brackets in unrelated lines and link destinations.
    for (const [label] of text.matchAll(/\[[^[\]\r\n]*(?:\](?![([])|$)/gm)) {
        if (/https?:\/\/|@\./i.test(label)) return true;
        if (!label.endsWith("]") && /www\.|@/i.test(label)) return true;
    }
    if (/(?:[^\s/([*_]|(?:^|[^/])\/)www\./i.test(text)) return true;
    if (text.includes("\\") || text.includes("@")) {
        for (const [word] of text.matchAll(/[^\s<>]+/g)) {
            const at = word.lastIndexOf("@");
            if (at >= 0 && (/www\./i.test(word) || /mailto:/i.test(word.slice(0, at)))) return true;
            if (word.includes("\\") && /www\.|https?:\/\//i.test(word)) return true;
        }
    }
    return false;
}

// An unclosed fence followed by a new list can unbalance markdown-rs
// events. Accept indented fences that close before any dedent.
function ambiguousFence(text: string) {
    if (!/^\uFEFF?[\t >+*.\d)-]+(?:~~~|\x60{3})/m.test(text) && !text.includes("[^")) return false;
    let indent = "";
    let closing = "";
    for (const line of text.split(/\r\n?|\n/)) {
        if (closing) {
            if (!line.startsWith(indent) && /[^ \t]/.test(line)) return true;
            if (line.startsWith(closing) && !/[^ \t]/.test(line.slice(closing.length)))
                closing = "";
            continue;
        }
        const match =
            /^\uFEFF?([\t >+*.\d)-]*(?:\[\^[^\r\n]*?\]:[\t >+*.\d)-]*)?)(~{3,}|\x60{3,})/.exec(
                line,
            );
        if (!match?.[1]) continue;
        indent = match[1];
        if (/[^ \t]/.test(indent)) return true;
        closing = indent + match[2];
    }
    return !!closing;
}

function ambiguousContainer(text: string) {
    if (
        /^\uFEFF?---[ \t]*(?:[\r\n]|$)/.test(text) &&
        !/[\r\n]---[ \t]*(?:[\r\n]|$)/.test(text) &&
        /^[ \t]*(?:>|[-+*]|\d{1,9}[.)])(?:[ \t]|$)/m.test(text)
    )
        return true;
    if (/~~~|\x60{3}/.test(text) && ambiguousFence(text)) return true;
    // The tokenizer needs the original container events at a Setext
    // underline or when a quoted blank line separates list markers.
    if (/^[\t >]+(?:-+|=+)[\t ]*(?:\r\n?|\n)[\t ]*\S/m.test(text)) return true;
    if (/[\r\n](?:-+|=+)[\t ]*(?:\r\n?|\n)[\t ]*-{3,}[\t ]*$/m.test(text)) return true;
    if (!text.includes(">")) return false;
    return (
        /^[\t >+*.\d)-]+(?:\r\n?|\n)[\t ]*>[\t >]*$/m.test(text) ||
        /^[\t ]*>[\t >]*(?:\r\n?|\n)[\t ]*>[\t >]*(?:[-+*]|\d{1,9}[.)])/m.test(text)
    );
}

// A row without a leading pipe can start with inline formatting. In that
// position markdown-rs ends the table early and creates a paragraph.
function ambiguousTable(text: string) {
    if (!text.includes("|") || !/^[\t >]*[\x60*_~]/m.test(text)) return false;
    let inTable = false;
    for (const line of text.split(/\r\n?|\n/)) {
        if (/^[\t >]*$/.test(line)) inTable = false;
        else if (inTable && /^[\t >]*[\x60*_~]/.test(line)) return true;
        else if (line.includes("|") && line.includes("-") && /^[\t >:|-]+$/.test(line))
            inTable = true;
    }
    return false;
}

const adjacentSymbol = /[\u{10000}-\u{10ffff}][~*_]|[~*_][\u{10000}-\u{10ffff}]/u;

// An isolated, balanced span has unambiguous outer boundaries. A symbol
// inside a word can change delimiter flanking in the UTF-16 tokenizer.
function ambiguousDelimiter(text: string) {
    if (!adjacentSymbol.test(text)) return false;
    const plain = text.replace(
        /(^|[\s[(])(\*{1,2}|_{1,2}|~{1,2})([^*_~\\\x60<>[\]\r\n]+)\2(?=$|[\s\])])/gu,
        (match, prefix: string, _marker, content: string) =>
            content.trim() === content ? `${prefix} ` : match,
    );
    return adjacentSymbol.test(plain);
}

// The two tokenizers disagree on these constructs.
// Decide before dispatch so all consumers of a source see the same tree.
export function rustMarkdownSupported(text: string): boolean {
    // UTF-8 uses at most three bytes per UTF-16 unit. Only measure pages
    // that could reach the parser's one-MiB source limit.
    const maxBytes = 1 << 20;
    if (
        text.length > maxBytes ||
        (text.length * 3 > maxBytes && new TextEncoder().encode(text).length > maxBytes)
    )
        return false;
    if (/[\uD800-\uDFFF]/u.test(text)) return false;
    if (hasMarkup(text)) return false;
    if (ambiguousDelimiter(text) || ambiguousContainer(text) || ambiguousTable(text)) return false;
    if (text.includes("[")) {
        if (/\[[ xX\t]\][ \t]*[\r\n]/.test(text)) return false;
        if (/\[[^[\]\r\n]*[\r\n]/.test(text) && (text.includes("][") || text.includes("]:")))
            return false;
        if (/!\[[^[\]\r\n]*!\[/.test(text)) return false;
        // A newer Unicode table can fold a label the host still considers unassigned.
        if (text.includes("]:") && /\[[^[\]\r\n]*[\\&\p{Cn}]/u.test(text)) return false;
    }
    if (ambiguousLiteral(text)) return false;
    if (text.includes("<")) {
        if (/^[\t >]*(?:[-+*]|\d{1,9}[.)])[\t ]+</m.test(text)) return false;
        // Literal addresses cannot span a line break. An escaped table pipe
        // on a separate line is unrelated to the address.
        if (text.includes("\\") && text.includes("@")) {
            for (const line of text.split(/\r\n?|\n/))
                if (line.includes("<") && line.includes("\\") && line.includes("@")) return false;
        }
    }
    if (
        text.includes("\t") &&
        (/^[\t >]*(?:>|[-+*]|\d{1,9}[.)])[ \t]*\t/m.test(text) ||
            (text.includes("\t\t") && /^[\t >]*(?:>|[-+*]|\d{1,9}[.)])[\t ]/m.test(text)))
    )
        return false;
    if (text.includes("     ") && /^[ >]*(?:[-+*]|\d{1,9}[.)]) {5}/m.test(text)) return false;
    return true;
}
