use y8_core::Tag;

use super::Facts;

#[derive(Clone, Copy)]
pub struct TextRun {
    pub id: u32,
    pub parent: u32,
    pub start: usize,
    pub end: usize,
}

impl Facts<'_> {
    pub fn text_runs(&self) -> Vec<TextRun> {
        let mut runs: Vec<TextRun> = Vec::new();
        for (id, node) in self.tree.of(Tag::Text) {
            let Some(parent) = node.parent else {
                continue;
            };
            match runs.last_mut() {
                Some(last)
                    if last.parent == parent
                        && matches!(
                            self.source.text.get(last.end..node.start),
                            Some("" | "\\")
                        ) =>
                {
                    last.end = node.end;
                }
                _ => runs.push(TextRun {
                    id,
                    parent,
                    start: node.start,
                    end: node.end,
                }),
            }
        }
        runs
    }
}
