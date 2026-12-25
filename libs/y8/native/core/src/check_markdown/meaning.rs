use crate::source::Source;
use crate::tree::{Kind, Node, Tree};

const VERBATIM_TAGS: [&str; 4] = ["<pre", "<script", "<style", "<textarea"];

#[derive(Debug, PartialEq, Eq)]
enum Part {
    Open(Kind),
    Close(Kind),
    Words(String),
    Lines(Vec<String>),
}

#[derive(Debug, PartialEq, Eq)]
pub struct Meaning(Vec<Part>);

impl Meaning {
    pub fn of(source: &Source, tree: &Tree) -> Self {
        let mut reader = Reader {
            source,
            tree,
            parts: Vec::new(),
            words: String::new(),
            steps: vec![Step::Read(0)],
        };
        while let Some(step) = reader.steps.pop() {
            match step {
                Step::Read(id) => reader.read(id),
                Step::EndWords => reader.end_words(),
                Step::Close(kind) => reader.close(kind),
            }
        }
        Self(reader.parts)
    }

    pub fn of_text(text: &str) -> Self {
        let source = Source::new(text);
        let tree = Tree::parse(&source.text, source.body_start);
        Self::of(&source, &tree)
    }
}

enum Step {
    Read(u32),
    EndWords,
    Close(Kind),
}

struct Reader<'a> {
    source: &'a Source,
    tree: &'a Tree,
    parts: Vec<Part>,
    words: String,
    steps: Vec<Step>,
}

fn joined(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn without_spelling(kind: &Kind) -> Kind {
    match kind {
        Kind::List { ordered, .. } => Kind::List {
            ordered: *ordered,
            start: None,
        },
        Kind::Link {
            link,
            destination,
            title,
            ..
        } => Kind::Link {
            link: *link,
            destination: destination.clone(),
            title: joined(title),
            label: String::new(),
        },
        Kind::Image {
            link,
            destination,
            title,
            ..
        } => Kind::Image {
            link: *link,
            destination: destination.clone(),
            title: joined(title),
            label: String::new(),
        },
        other => other.clone(),
    }
}

impl Reader<'_> {
    fn end_words(&mut self) {
        let words = joined(&self.words);
        self.words.clear();
        if !words.is_empty() {
            self.parts.push(Part::Words(words));
        }
    }

    fn open(&mut self, kind: Kind) {
        self.end_words();
        let goes_on = matches!(kind, Kind::List { .. })
            && matches!(self.parts.last(), Some(Part::Close(last)) if *last == kind);
        if goes_on {
            self.parts.pop();
        } else {
            self.parts.push(Part::Open(kind));
        }
    }

    fn close(&mut self, kind: Kind) {
        self.end_words();
        self.parts.push(Part::Close(kind));
    }

    fn read_children(&mut self, node: &Node) {
        let children = node.children.iter().rev();
        self.steps.extend(children.map(|&child| Step::Read(child)));
    }

    fn read_lines(&mut self, node: &Node) {
        let written: String = node
            .children
            .iter()
            .map(|&child| self.tree.node(child))
            .map(|part| &self.source.text[part.start..part.end])
            .collect();
        let lines = written.trim_end().split('\n').map(str::trim_end);
        self.open(node.kind.clone());
        self.parts
            .push(Part::Lines(lines.map(str::to_owned).collect()));
        self.close(node.kind.clone());
    }

    fn is_verbatim(&self, node: &Node) -> bool {
        let written = self.source.text[node.start..node.end].trim_start();
        VERBATIM_TAGS.iter().any(|tag| {
            written
                .get(..tag.len())
                .is_some_and(|start| start.eq_ignore_ascii_case(tag))
        })
    }

    fn read(&mut self, id: u32) {
        let node = self.tree.node(id);
        let written = &self.source.text[node.start..node.end];
        match &node.kind {
            Kind::Text | Kind::Html => self.words.push_str(written),
            Kind::SoftBreak => self.words.push(' '),
            Kind::Paragraph => {
                self.end_words();
                self.steps.push(Step::EndWords);
                self.read_children(node);
            }
            Kind::CodeBlock { .. } => self.read_lines(node),
            Kind::HtmlBlock if self.is_verbatim(node) => self.read_lines(node),
            Kind::Code | Kind::Math { .. } | Kind::InlineHtml => {
                self.open(node.kind.clone());
                let said = self.tree.said_over_lines.get(&id).map(String::as_str);
                self.words
                    .push_str(said.unwrap_or_else(|| written.trim_matches('`')));
                self.close(node.kind.clone());
            }
            Kind::MathBlock => {
                self.open(node.kind.clone());
                let mut lines = written.split('\n');
                self.words.push_str(lines.next().unwrap_or_default());
                for line in lines {
                    self.words.push(' ');
                    self.words
                        .push_str(line.trim_start_matches([' ', '\t', '>']));
                }
                self.close(node.kind.clone());
            }
            Kind::Strong
                if let [only] = node.children[..]
                    && self.tree.node(only).kind == Kind::Emphasis =>
            {
                self.open(Kind::Emphasis);
                self.open(Kind::Strong);
                self.steps.push(Step::Close(Kind::Emphasis));
                self.steps.push(Step::Close(Kind::Strong));
                self.read_children(self.tree.node(only));
            }
            kind => {
                let kind = without_spelling(kind);
                self.open(kind.clone());
                self.steps.push(Step::Close(kind));
                self.read_children(node);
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
