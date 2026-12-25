use tracing::info_span;

use crate::source::Source;
use crate::transfer;
use crate::tree::Tree;

#[must_use]
pub fn read(path: &str, raw: &str) -> Vec<u8> {
    let _file = info_span!("y8.file", "code.file.path" = path).entered();
    let source = info_span!("y8.read_source").in_scope(|| Source::new(raw));
    let tree = info_span!("y8.parse").in_scope(|| Tree::parse(&source.text, source.body_start));
    info_span!("y8.encode_tree").in_scope(|| transfer::encode(&tree, &source))
}
