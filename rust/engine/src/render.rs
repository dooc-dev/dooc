//! Escape and serialize static document content in one pass. Link resolution
//! is contextual and stays in the host. No document string acts as a marker.
use crate::{
    Result,
    inline::{self, Segment},
};
use serde::{Deserialize, Serialize};
use std::fmt::Write;

#[derive(Deserialize)]
#[serde(untagged)]
pub(crate) enum Item {
    Text(String),
    Blocks {
        blocks: Vec<Block>,
    },
    Nested {
        text: String,
        children: Vec<Item>,
        #[serde(default)]
        ordered: bool,
    },
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub(crate) enum Block {
    H {
        level: u8,
        slug: String,
        text: String,
    },
    P {
        text: String,
    },
    Quote {
        blocks: Vec<Block>,
    },
    List {
        items: Vec<Item>,
        #[serde(default)]
        ordered: bool,
    },
    Table {
        headers: Vec<String>,
        rows: Vec<Vec<String>>,
        caption: Option<String>,
        #[serde(default)]
        collapsible: bool,
    },
    Callout {
        title: Option<String>,
        alt: Option<String>,
        body: Vec<Block>,
    },
}

#[derive(Serialize)]
#[serde(untagged)]
pub(crate) enum Piece {
    Html(String),
    Link(Segment),
    Section { section: String },
}

#[derive(Default)]
struct Renderer {
    html: String,
    pieces: Vec<Piece>,
}

impl Renderer {
    fn flush(&mut self) {
        if !self.html.is_empty() {
            self.pieces
                .push(Piece::Html(std::mem::take(&mut self.html)));
        }
    }

    fn escape(&mut self, text: &str) {
        for c in text.chars() {
            match c {
                '&' => self.html.push_str("&amp;"),
                '<' => self.html.push_str("&lt;"),
                '>' => self.html.push_str("&gt;"),
                '"' => self.html.push_str("&quot;"),
                _ => self.html.push(c),
            }
        }
    }

    fn inline(&mut self, text: String) -> Result<()> {
        self.segments(inline::parse(text)?);
        Ok(())
    }

    fn segments(&mut self, segments: Vec<Segment>) {
        for s in segments {
            match s.kind {
                "link" => {
                    self.flush();
                    self.pieces.push(Piece::Link(s));
                }
                "strong" | "emphasis" => {
                    let tag = if s.kind == "strong" { "strong" } else { "em" };
                    write!(self.html, "<{tag}>").unwrap();
                    self.segments(s.children.unwrap_or_default());
                    write!(self.html, "</{tag}>").unwrap();
                }
                "code" => {
                    self.html.push_str("<code>");
                    self.escape(&s.text);
                    self.html.push_str("</code>");
                }
                _ => self.escape(&s.text),
            }
        }
    }

    fn list(&mut self, items: Vec<Item>, ordered: bool) -> Result<()> {
        let tag = if ordered { "ol" } else { "ul" };
        write!(self.html, "<{tag}>").unwrap();
        for item in items {
            self.html.push_str("<li>");
            match item {
                Item::Text(text) => self.inline(text)?,
                Item::Blocks { blocks } => self.blocks(blocks)?,
                Item::Nested {
                    text,
                    children,
                    ordered,
                } => {
                    self.inline(text)?;
                    if !children.is_empty() {
                        self.list(children, ordered)?;
                    }
                }
            }
            self.html.push_str("</li>");
        }
        write!(self.html, "</{tag}>").unwrap();
        Ok(())
    }

    fn blocks(&mut self, blocks: Vec<Block>) -> Result<()> {
        for (i, block) in blocks.into_iter().enumerate() {
            if i != 0 {
                self.html.push('\n');
            }
            self.block(block)?;
        }
        Ok(())
    }

    fn block(&mut self, block: Block) -> Result<()> {
        match block {
            Block::P { text } => {
                self.html.push_str("<p>");
                self.inline(text)?;
                self.html.push_str("</p>");
            }
            Block::H { level, slug, text } => {
                if !(1..=6).contains(&level) {
                    return Err("invalid");
                }
                write!(self.html, "<h{level} id=\"").unwrap();
                self.escape(&slug);
                self.html.push_str("\">");
                self.inline(text)?;
                self.flush();
                self.pieces.push(Piece::Section { section: slug });
                write!(self.html, "</h{level}>").unwrap();
            }
            Block::Quote { blocks } => {
                self.html.push_str("<blockquote>");
                self.blocks(blocks)?;
                self.html.push_str("</blockquote>");
            }
            Block::List { items, ordered } => self.list(items, ordered)?,
            Block::Table {
                headers,
                rows,
                caption,
                collapsible,
            } => {
                if collapsible {
                    self.html.push_str("<details><summary>");
                    self.escape(caption.as_deref().unwrap_or("table"));
                    self.html.push_str("</summary>");
                }
                self.html.push_str("<table><thead><tr>");
                for cell in headers {
                    self.html.push_str("<th>");
                    self.inline(cell)?;
                    self.html.push_str("</th>");
                }
                self.html.push_str("</tr></thead><tbody>");
                for row in rows {
                    self.html.push_str("<tr>");
                    for cell in row {
                        self.html.push_str("<td>");
                        self.inline(cell)?;
                        self.html.push_str("</td>");
                    }
                    self.html.push_str("</tr>");
                }
                self.html.push_str("</tbody></table>");
                if collapsible {
                    self.html.push_str("</details>");
                } else if let Some(label) = caption.filter(|s| !s.is_empty()) {
                    self.html.push_str("<div class=\"cap\">");
                    self.escape(&label);
                    self.html.push_str("</div>");
                }
            }
            Block::Callout { title, alt, body } => {
                self.html.push_str("<aside class=\"callout\"");
                if let Some(label) = alt.filter(|s| !s.is_empty()) {
                    self.html.push_str(" aria-label=\"");
                    self.escape(&label);
                    self.html.push('"');
                }
                self.html.push('>');
                if let Some(label) = title.filter(|s| !s.is_empty()) {
                    self.html.push_str("<div class=\"callout-title\">");
                    self.escape(&label);
                    self.html.push_str("</div>");
                }
                self.html.push_str("<div class=\"callout-body\">");
                for child in body {
                    self.block(child)?;
                }
                self.html.push_str("</div></aside>");
            }
        }
        Ok(())
    }
}

pub(crate) fn render(blocks: Vec<Block>) -> Result<Vec<Vec<Piece>>> {
    let mut bytes = crate::MAX_OUTPUT;
    blocks
        .into_iter()
        .map(|block| {
            let mut out = Renderer::default();
            out.block(block)?;
            out.flush();
            for piece in &out.pieces {
                if let Piece::Html(html) = piece {
                    bytes = bytes.checked_sub(html.len()).ok_or("limit")?;
                }
            }
            Ok(out.pieces)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_structural_and_text_is_escaped() {
        let blocks = vec![Block::H {
            level: 3,
            slug: "\"<&>".into(),
            text: "**日本語** [go](javascript:foo)".into(),
        }];
        let html = serde_json::to_value(render(blocks).unwrap()).unwrap();
        assert_eq!(
            html[0][0],
            "<h3 id=\"&quot;&lt;&amp;&gt;\"><strong>日本語</strong> "
        );
        assert_eq!(html[0][1]["url"], "javascript:foo");
        assert_eq!(html[0][2]["section"], "\"<&>");
        assert_eq!(html[0][3], "</h3>");
    }
}
