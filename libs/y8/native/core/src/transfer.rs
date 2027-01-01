use crate::document::{Kind, LinkKind, Source, Tree};

pub const HEADER_WORDS: usize = 7;
pub const NODE_WORDS: usize = 8;
const NONE: u32 = 0;

const fn link_code(link: LinkKind) -> u32 {
    match link {
        LinkKind::Inline => 0,
        LinkKind::Reference => 1,
        LinkKind::Collapsed => 2,
        LinkKind::Shortcut => 3,
        LinkKind::Autolink => 4,
        LinkKind::Email => 5,
    }
}

#[derive(Default)]
struct Strings {
    spans: Vec<u32>,
    blob: Vec<u8>,
}

impl Strings {
    fn add(&mut self, value: &str) -> u32 {
        let index = (self.spans.len() / 2) as u32;
        self.spans.push(self.blob.len() as u32);
        self.spans.push(value.len() as u32);
        self.blob.extend_from_slice(value.as_bytes());
        index
    }
}

const fn flag(value: bool) -> u32 {
    if value { 1 } else { 0 }
}

fn fields(kind: &Kind, strings: &mut Strings) -> (u32, u32) {
    match kind {
        Kind::Heading { level, setext } => (u32::from(*level), flag(*setext)),
        Kind::CodeBlock { fenced, info } => (flag(*fenced), strings.add(info)),
        Kind::List { ordered, start } => (
            flag(*ordered),
            start.map_or(NONE, |value| {
                u32::try_from(value.saturating_add(1)).unwrap_or(u32::MAX)
            }),
        ),
        Kind::FootnoteDefinition { label } | Kind::FootnoteReference { label } => {
            (strings.add(label), 0)
        }
        Kind::Link {
            link,
            destination,
            title,
            label,
        }
        | Kind::Image {
            link,
            destination,
            title,
            label,
        } => (
            link_code(*link),
            link_strings(strings, destination, title, label),
        ),
        Kind::Math { display: set } | Kind::TaskListMarker { checked: set } => (flag(*set), 0),
        _ => (0, 0),
    }
}

fn link_strings(strings: &mut Strings, destination: &str, title: &str, label: &str) -> u32 {
    let first = strings.add(destination);
    strings.add(title);
    strings.add(label);
    first
}

const fn word(value: usize) -> u32 {
    value as u32
}

fn plus_one(value: Option<u32>) -> u32 {
    value.map_or(NONE, |id| id + 1)
}

const fn padded(length: usize) -> usize {
    length.div_ceil(4) * 4
}

#[must_use]
pub fn encode(tree: &Tree, source: &Source) -> Vec<u8> {
    let text = source.text.as_str();
    let line_starts = source.line_starts.as_slice();
    let (yaml_start, yaml_end) = source.yaml.unwrap_or((0, 0));
    let nodes = tree.nodes.as_slice();
    let mut strings = Strings::default();
    let mut records = Vec::with_capacity(nodes.len() * NODE_WORDS);
    for (id, node) in tree.iter() {
        let (first, second) = match &node.kind {
            Kind::Text | Kind::Code => (
                tree.parsed_text(id)
                    .map_or(NONE, |text| strings.add(text) + 1),
                NONE,
            ),
            kind => fields(kind, &mut strings),
        };
        records.extend_from_slice(&[
            node.kind.tag() as u32,
            word(node.start),
            word(node.end),
            plus_one(node.parent),
            plus_one((node.after > id + 1).then_some(id + 1)),
            plus_one(tree.next_sibling(id).map(|(next, _)| next)),
            first,
            second,
        ]);
    }
    let header: [u32; HEADER_WORDS] = [
        word(nodes.len()),
        word(strings.spans.len() / 2),
        word(line_starts.len()),
        word(text.len()),
        word(strings.blob.len()),
        word(yaml_start),
        word(yaml_end),
    ];
    let words = header.len() + records.len() + strings.spans.len() + line_starts.len();
    let mut out = Vec::with_capacity(words * 4 + padded(text.len()) + padded(strings.blob.len()));
    let lines = line_starts.iter().map(|&start| word(start));
    for value in header
        .into_iter()
        .chain(records)
        .chain(strings.spans)
        .chain(lines)
    {
        out.extend_from_slice(&value.to_le_bytes());
    }
    out.extend_from_slice(text.as_bytes());
    out.resize(padded(out.len()), 0);
    out.extend_from_slice(&strings.blob);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::document::Tag;

    fn words(bytes: &[u8]) -> Vec<u32> {
        bytes
            .as_chunks::<4>()
            .0
            .iter()
            .map(|chunk| u32::from_le_bytes(*chunk))
            .collect()
    }

    #[test]
    fn writes_nodes_with_links_to_parent_child_and_sibling() {
        let source = Source::new("# Title\n\nSee [docs](a.md \"T\").\n");
        let tree = Tree::parse(&source.text, source.body_start);
        let bytes = encode(&tree, &source);
        let all = words(&bytes);
        assert_eq!(all[0] as usize, tree.nodes.len());
        assert_eq!(all[2] as usize, source.line_starts.len());
        assert_eq!(all[3] as usize, source.text.len());
        let node = |id: usize| &all[HEADER_WORDS + id * NODE_WORDS..][..NODE_WORDS];
        assert_eq!(node(0)[0], Tag::Document as u32);
        assert_eq!(node(0)[3], NONE);
        assert_eq!(node(1)[0], Tag::Heading as u32);
        assert_eq!((node(1)[6], node(1)[7]), (1, 0));
        assert_eq!(node(1)[5], 4);
        assert_eq!(node(0)[4], 2);
        let link = (0..tree.nodes.len())
            .find(|&id| node(id)[0] == Tag::Link as u32)
            .expect("link");
        assert_eq!(node(link)[6], 0);
    }

    #[test]
    fn writes_the_text_of_a_node_only_where_it_differs_from_the_source() {
        let source = Source::new("a `b`\n");
        let tree = Tree::parse(&source.text, source.body_start);
        let bytes = encode(&tree, &source);
        let all = words(&bytes);
        let firsts: Vec<u32> = (0..tree.nodes.len())
            .map(|id| all[HEADER_WORDS + id * NODE_WORDS + 6])
            .collect();
        assert_eq!(firsts, [0, 0, 0, 1]);
        assert_eq!(all[1], 1);
        assert!(bytes.ends_with(b"b"));
    }

    #[test]
    fn writes_the_lines_and_the_text_after_the_nodes() {
        let source = Source::new("---\na: 1\n---\n");
        let bytes = encode(&Tree::parse(&source.text, source.body_start), &source);
        let all = words(&bytes);
        assert_eq!(&all[..HEADER_WORDS], &[1, 0, 4, 13, 0, 4, 8]);
        let lines = HEADER_WORDS + NODE_WORDS;
        assert_eq!(&all[lines..][..4], &[0, 4, 9, 13]);
        assert_eq!(&bytes[(lines + 4) * 4..][..13], b"---\na: 1\n---\n");
    }
}
