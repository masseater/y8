use tracing::info_span;

use crate::document::Document;
use crate::transfer;

#[must_use]
pub fn read(path: &str, raw: &str) -> Vec<u8> {
    let _file = info_span!("y8.file", "code.file.path" = path).entered();
    let Document { source, tree } = Document::read(raw);
    info_span!("y8.encode_tree").in_scope(|| transfer::encode(&tree, &source))
}
