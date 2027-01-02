mod layout_fixes;

pub use layout_fixes::keep_the_meaning;

use vpa_lintframe::languages::markdown::{
    Document, Kind, LinkKind, Source, Tag, Tree, after_quotes,
};
use vpa_lintframe::tree::Kind as _;

const VERBATIM_TAGS: [&str; 4] = ["<pre", "<script", "<style", "<textarea"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct Shape {
    tag: Tag,
    level: u8,
    set: bool,
    link: Option<LinkKind>,
}

impl Shape {
    fn of(kind: &Kind) -> Self {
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Part {
    Open(Shape),
    Close(Shape),
    Name(usize),
    Word(usize),
    EndWords,
    Line(usize),
}

#[derive(Debug)]
struct Meaning {
    parts: Vec<Part>,
    places: Vec<usize>,
    text: String,
}

impl PartialEq for Meaning {
    fn eq(&self, other: &Self) -> bool {
        self.parts == other.parts && self.text == other.text
    }
}

impl Meaning {
    fn of(document: &Document) -> Self {
        let Document { source, tree } = document;
        let mut reader = Reader {
            source,
            tree,
            said: Self {
                parts: Vec::with_capacity(tree.nodes.len()),
                places: Vec::with_capacity(tree.nodes.len()),
                text: String::with_capacity(source.text.len()),
            },
            is_apart: false,
            steps: vec![Step::Read(0, tree.node(0).after)],
        };
        while let Some(step) = reader.steps.pop() {
            match step {
                Step::Read(id, end) => reader.read(id, end),
                Step::EndWords => reader.end_words(),
                Step::Close(shape, end) => reader.close(shape, end),
            }
        }
        reader.said
    }

    fn of_text(text: &str) -> Self {
        Self::of(&Document::parse(text))
    }
}

enum Step {
    Read(u32, u32),
    EndWords,
    Close(Shape, usize),
}

struct Reader<'a> {
    source: &'a Source,
    tree: &'a Tree,
    said: Meaning,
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
    fn add(&mut self, part: Part, place: usize) {
        self.said.parts.push(part);
        self.said.places.push(place);
    }

    fn say(&mut self, written: &str, place_of: impl Fn(usize) -> usize) {
        let mut rest = written;
        while !rest.is_empty() {
            let words = rest.trim_start();
            self.is_apart |= words.len() < rest.len();
            let end = words.find(char::is_whitespace).unwrap_or(words.len());
            if end > 0 {
                self.said.text.push_str(&words[..end]);
                let word = Part::Word(self.said.text.len());
                match self.said.parts.last_mut() {
                    Some(last @ Part::Word(_)) if !self.is_apart => *last = word,
                    _ => self.add(word, place_of(written.len() - words.len())),
                }
                self.is_apart = false;
            }
            rest = &words[end..];
        }
    }

    fn end_words(&mut self) {
        if let Some(Part::Word(_)) = self.said.parts.last() {
            let place = self.said.places[self.said.places.len() - 1];
            self.add(Part::EndWords, place);
        }
        self.is_apart = false;
    }

    fn name(&mut self, name: &str, place: usize) {
        self.said.text.push_str(name);
        self.add(Part::Name(self.said.text.len()), place);
    }

    fn open(&mut self, shape: Shape, place: usize) {
        self.end_words();
        let goes_on = shape.tag == Tag::List && self.said.parts.last() == Some(&Part::Close(shape));
        if goes_on {
            self.said.parts.pop();
            self.said.places.pop();
        } else {
            self.add(Part::Open(shape), place);
        }
    }

    fn open_named(&mut self, kind: &Kind, place: usize) {
        self.open(Shape::of(kind), place);
        match kind {
            Kind::CodeBlock { info: name, .. }
            | Kind::FootnoteDefinition { label: name }
            | Kind::FootnoteReference { label: name } => self.name(name, place),
            Kind::Link {
                destination, title, ..
            }
            | Kind::Image {
                destination, title, ..
            } => {
                self.name(destination, place);
                self.say(title, |_| place);
                self.end_words();
            }
            _ => {}
        }
    }

    fn close(&mut self, shape: Shape, place: usize) {
        self.end_words();
        self.add(Part::Close(shape), place);
    }

    fn read_children(&mut self, id: u32) {
        let end = self.tree.node(id).after;
        if id + 1 < end {
            self.steps.push(Step::Read(id + 1, end));
        }
    }

    fn read_lines(&mut self, id: u32) {
        let node = self.tree.node(id);
        let mut written = String::with_capacity(node.end - node.start);
        let mut pieces = Vec::new();
        for (child, piece) in self.tree.children(id) {
            pieces.push((written.len(), piece.start));
            let in_source = &self.source.text[piece.start..piece.end];
            written.push_str(self.tree.parsed_text(child).unwrap_or(in_source));
        }
        self.open_named(&node.kind, node.start);
        let mut from = 0;
        for line in written.trim_end().split('\n') {
            let piece = pieces.partition_point(|&(at, _)| at <= from);
            let place = pieces[..piece]
                .last()
                .map_or(node.start, |(at, start)| start + from - at);
            self.said.text.push_str(line.trim_end());
            self.add(Part::Line(self.said.text.len()), place);
            from += line.len() + 1;
        }
        self.close(Shape::of(&node.kind), node.end);
    }

    fn read(&mut self, id: u32, end: u32) {
        let node = self.tree.node(id);
        if node.after < end {
            self.steps.push(Step::Read(node.after, end));
        }
        let written = &self.source.text[node.start..node.end];
        match &node.kind {
            Kind::Text | Kind::Html => self.say(written, |at| node.start + at),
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
                self.open(shape, node.start);
                let said = self.tree.parsed_text(id).unwrap_or(written);
                self.say(said, |_| node.start);
                self.close(shape, node.end);
            }
            Kind::MathBlock => {
                let shape = Shape::of(&node.kind);
                self.open(shape, node.start);
                let mut lines = written.split('\n');
                self.say(lines.next().unwrap_or_default(), |_| node.start);
                for line in lines {
                    self.is_apart = true;
                    self.say(after_quotes(line), |_| node.start);
                }
                self.close(shape, node.end);
            }
            Kind::Strong
                if let Some((only, emphasis)) = self.tree.only_child(id)
                    && emphasis.kind == Kind::Emphasis =>
            {
                let [outer, inner] = [Shape::of(&Kind::Emphasis), Shape::of(&Kind::Strong)];
                self.open(outer, node.start);
                self.open(inner, node.start);
                self.steps.push(Step::Close(outer, node.end));
                self.steps.push(Step::Close(inner, node.end));
                self.read_children(only);
            }
            kind => {
                self.open_named(kind, node.start);
                self.steps.push(Step::Close(Shape::of(kind), node.end));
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
            ("- a\n\n\t\tcode\n", "- a\n\n        code\n"),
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
            ("# a\n", "## a\n"),
            ("# a\n", "a\n=\n"),
            ("[a](b)\n", "[a][]\n\n[a]: b\n"),
            ("[a](b)\n", "[a](c)\n"),
            ("- [ ] a\n", "- [x] a\n"),
            ("> `a\n> b`\n", "> `a > b`\n"),
            ("```a\n```\n", "```b\n```\n"),
            (">  >*\t```\n>>\t\tz\n", "> >*\t```\n>>\t\tz\n"),
        ] {
            assert_ne!(Meaning::of_text(one), Meaning::of_text(other), "{one:?}");
        }
    }
}
