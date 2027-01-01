mod layout_fixes;

pub use layout_fixes::keep_the_meaning;

use y8_core::{Document, Kind, LinkKind, Source, Tag, Tree, after_quotes};

const VERBATIM_TAGS: [&str; 4] = ["<pre", "<script", "<style", "<textarea"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Shape {
    tag: Tag,
    level: u8,
    set: bool,
    link: Option<LinkKind>,
}

impl Shape {
    const fn of(kind: &Kind) -> Self {
        let (level, set, link) = match kind {
            Kind::Heading { level, setext } => (*level, *setext, None),
            Kind::CodeBlock { fenced: set, .. }
            | Kind::List { ordered: set, .. }
            | Kind::Math { display: set }
            | Kind::TaskListMarker { checked: set } => (0, *set, None),
            Kind::Link { link, .. } | Kind::Image { link, .. } => (0, false, Some(*link)),
            _ => (0, false, None),
        };
        Self {
            tag: kind.tag(),
            level,
            set,
            link,
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Part {
    Open(Shape),
    Close(Shape),
    Name(usize),
    Words(usize),
    Line(usize),
}

#[derive(Debug, PartialEq, Eq)]
struct Meaning {
    parts: Vec<Part>,
    text: String,
}

impl Meaning {
    fn of(document: &Document) -> Self {
        let Document { source, tree } = document;
        let mut reader = Reader {
            source,
            tree,
            parts: Vec::with_capacity(tree.nodes.len()),
            text: String::with_capacity(source.text.len()),
            words_start: 0,
            is_apart: false,
            steps: vec![Step::Read(0, tree.node(0).after)],
        };
        while let Some(step) = reader.steps.pop() {
            match step {
                Step::Read(id, end) => reader.read(id, end),
                Step::EndWords => reader.end_words(),
                Step::Close(shape) => reader.close(shape),
            }
        }
        Self {
            parts: reader.parts,
            text: reader.text,
        }
    }

    fn of_text(text: &str) -> Self {
        Self::of(&Document::parse(text))
    }
}

enum Step {
    Read(u32, u32),
    EndWords,
    Close(Shape),
}

struct Reader<'a> {
    source: &'a Source,
    tree: &'a Tree,
    parts: Vec<Part>,
    text: String,
    words_start: usize,
    is_apart: bool,
    steps: Vec<Step>,
}

fn is_verbatim(written: &str) -> bool {
    let written = written.trim_start();
    VERBATIM_TAGS.iter().any(|tag| {
        written
            .get(..tag.len())
            .is_some_and(|start| start.eq_ignore_ascii_case(tag))
    })
}

impl Reader<'_> {
    fn say(&mut self, written: &str) {
        let mut rest = written;
        while !rest.is_empty() {
            let words = rest.trim_start();
            self.is_apart |= words.len() < rest.len();
            let end = words.find(char::is_whitespace).unwrap_or(words.len());
            if end > 0 {
                if self.is_apart && self.text.len() > self.words_start {
                    self.text.push(' ');
                }
                self.is_apart = false;
                self.text.push_str(&words[..end]);
            }
            rest = &words[end..];
        }
    }

    fn end(&mut self, part: fn(usize) -> Part) {
        self.words_start = self.text.len();
        self.is_apart = false;
        self.parts.push(part(self.words_start));
    }

    fn end_words(&mut self) {
        if self.text.len() > self.words_start {
            self.end(Part::Words);
        }
        self.is_apart = false;
    }

    fn name(&mut self, name: &str) {
        self.text.push_str(name);
        self.end(Part::Name);
    }

    fn open(&mut self, shape: Shape) {
        self.end_words();
        let goes_on = shape.tag == Tag::List && self.parts.last() == Some(&Part::Close(shape));
        if goes_on {
            self.parts.pop();
        } else {
            self.parts.push(Part::Open(shape));
        }
    }

    fn open_named(&mut self, kind: &Kind) {
        self.open(Shape::of(kind));
        match kind {
            Kind::CodeBlock { info: name, .. }
            | Kind::FootnoteDefinition { label: name }
            | Kind::FootnoteReference { label: name } => self.name(name),
            Kind::Link {
                destination, title, ..
            }
            | Kind::Image {
                destination, title, ..
            } => {
                self.name(destination);
                self.say(title);
                self.end(Part::Name);
            }
            _ => {}
        }
    }

    fn close(&mut self, shape: Shape) {
        self.end_words();
        self.parts.push(Part::Close(shape));
    }

    fn read_children(&mut self, id: u32) {
        let end = self.tree.node(id).after;
        if id + 1 < end {
            self.steps.push(Step::Read(id + 1, end));
        }
    }

    fn read_lines(&mut self, id: u32) {
        let node = self.tree.node(id);
        let written: String = self
            .tree
            .children(id)
            .map(|(_, part)| &self.source.text[part.start..part.end])
            .collect();
        self.open_named(&node.kind);
        for line in written.trim_end().split('\n') {
            self.text.push_str(line.trim_end());
            self.end(Part::Line);
        }
        self.close(Shape::of(&node.kind));
    }

    fn read(&mut self, id: u32, end: u32) {
        let node = self.tree.node(id);
        if node.after < end {
            self.steps.push(Step::Read(node.after, end));
        }
        let written = &self.source.text[node.start..node.end];
        match &node.kind {
            Kind::Text | Kind::Html => self.say(written),
            Kind::SoftBreak => self.is_apart = true,
            Kind::Paragraph => {
                self.end_words();
                self.steps.push(Step::EndWords);
                self.read_children(id);
            }
            Kind::CodeBlock { .. } => self.read_lines(id),
            Kind::HtmlBlock if is_verbatim(written) => self.read_lines(id),
            Kind::Code | Kind::Math { .. } | Kind::InlineHtml => {
                let shape = Shape::of(&node.kind);
                self.open(shape);
                self.say(self.tree.parsed_text(id).unwrap_or(written));
                self.close(shape);
            }
            Kind::MathBlock => {
                let shape = Shape::of(&node.kind);
                self.open(shape);
                let mut lines = written.split('\n');
                self.say(lines.next().unwrap_or_default());
                for line in lines {
                    self.is_apart = true;
                    self.say(after_quotes(line));
                }
                self.close(shape);
            }
            Kind::Strong
                if let Some((only, emphasis)) = self.tree.only_child(id)
                    && emphasis.kind == Kind::Emphasis =>
            {
                let [outer, inner] = [Shape::of(&Kind::Emphasis), Shape::of(&Kind::Strong)];
                self.open(outer);
                self.open(inner);
                self.steps.push(Step::Close(outer));
                self.steps.push(Step::Close(inner));
                self.read_children(only);
            }
            kind => {
                self.open_named(kind);
                self.steps.push(Step::Close(Shape::of(kind)));
                self.read_children(id);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Meaning;

    #[test]
    fn a_document_says_the_same_in_another_layout() {
        for (one, other) in [
            ("- a\n- b\n", "* a\n\n*   b\n"),
            ("- a\n* b\n", "- a\n- b\n"),
            ("1. a\n", "7. a\n"),
            ("a\nb\n", "a \n  b\n"),
            ("- a\n\n      code\n", "-  a\n\n       code\n"),
            ("- a\n\n\t  code\n", "- a\n\n      code\n"),
            ("```\na \n\n```\n", "~~~\na\n~~~\n"),
            ("> a\n", ">  a\n"),
            ("<p>\n  a\n</p>\n", "<p>\na\n</p>\n"),
            ("[a\nb](c \"d\n  e\")\n", "[a  b](c \"d\ne\")\n"),
            ("`` a ``\n", "`a`\n"),
            ("> `a\n> b`\n", "> `a\n>   b`\n"),
            ("**_a_**\n", "***a***\n"),
            ("```\na  \nb \n```\n", "```\na\nb\n```\n"),
        ] {
            assert_eq!(Meaning::of_text(one), Meaning::of_text(other), "{one:?}");
        }
    }

    #[test]
    fn a_document_nested_deeper_than_the_call_stack_is_read() {
        let quotes = ">".repeat(50_000);
        assert_eq!(
            Meaning::of_text(&format!("{quotes}a\n")),
            Meaning::of_text(&format!("{quotes}  a\n"))
        );
    }

    #[test]
    fn a_document_says_something_else() {
        for (one, other) in [
            ("- a\n  - b\n", "- a\n- b\n"),
            ("a\nb\n", "a\n\nb\n"),
            ("a  \nb\n", "a\nb\n"),
            ("- a\n", "1. a\n"),
            ("- a\n\n      code\n", "- a\n\n       code\n"),
            ("- a\n\n  b\n", "- a\n\nb\n"),
            ("- a\n\n  > b\n", "- a\n\n> b\n"),
            ("<pre>\na\n\nb\n</pre>\n", "<pre>\na\nb\n</pre>\n"),
            ("*a*_b_\n", "*a**b*\n"),
            ("**_a_ b**\n", "_**a** b_\n"),
            ("```\na\n b\n```\n", "```\na\nb\n```\n"),
            ("# a\n", "#a\n"),
            ("[a](b)\n", "[a](c)\n"),
            ("- [ ] a\n", "- [x] a\n"),
            ("> `a\n> b`\n", "> `a > b`\n"),
            ("```a\n```\n", "```b\n```\n"),
        ] {
            assert_ne!(Meaning::of_text(one), Meaning::of_text(other), "{one:?}");
        }
    }
}
