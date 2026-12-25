use tracing::info_span;

use crate::comments::{Comment, comments_of, has_comments};
use crate::source::Source;
use crate::transfer;
use crate::tree::Tree;

#[derive(Debug, Clone, Copy)]
pub struct Wanted {
    pub tree: bool,
    pub comments: bool,
}

#[derive(Debug, Default)]
pub struct Reading {
    pub source: Option<Vec<u8>>,
    pub comments: Vec<Comment>,
}

#[must_use]
pub fn read(path: &str, raw: &str, wanted: Wanted) -> Reading {
    let _file = info_span!("y8.file", "code.file.path" = path).entered();
    let source = info_span!("y8.read_source").in_scope(|| Source::new(raw));
    let reads_comments = wanted.comments && has_comments(&source);
    if !wanted.tree && !reads_comments {
        return Reading::default();
    }
    let tree = info_span!("y8.parse").in_scope(|| Tree::parse(&source.text, source.body_start));
    Reading {
        source: wanted
            .tree
            .then(|| info_span!("y8.encode_tree").in_scope(|| transfer::encode(&tree, &source))),
        comments: if reads_comments {
            comments_of(&source, &tree)
        } else {
            Vec::new()
        },
    }
}
