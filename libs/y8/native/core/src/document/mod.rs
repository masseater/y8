mod kind;
mod math;
mod source;
mod tree;

pub use kind::{Kind, Kinds, LinkKind, Tag};
pub use source::{Source, after_quotes};
pub use tree::{Definition, Node, Tree, UndefinedReference};

use tracing::info_span;

pub struct Document {
    pub source: Source,
    pub tree: Tree,
}

impl Document {
    #[must_use]
    pub fn read(raw: &str) -> Self {
        let source = info_span!("y8.read_source").in_scope(|| Source::new(raw));
        info_span!("y8.parse").in_scope(|| Self::of(source))
    }

    #[must_use]
    pub fn parse(raw: &str) -> Self {
        Self::of(Source::new(raw))
    }

    #[must_use]
    pub fn fragment(text: String) -> Self {
        Self::of(Source::fragment(text))
    }

    fn of(source: Source) -> Self {
        let tree = Tree::parse(&source.text, source.body_start);
        Self { source, tree }
    }
}

#[cfg(test)]
mod tests {
    use super::Document;

    #[test]
    fn a_fragment_has_no_front_matter() {
        let written = "---\na: 1\n---\n";
        assert_eq!(Document::parse(written).source.body_start, written.len());
        let fragment = Document::fragment(written.to_owned());
        assert_eq!(fragment.source.body_start, 0);
        assert!(fragment.tree.nodes.len() > 1);
    }
}
