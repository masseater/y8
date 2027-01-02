use vpa_lintframe::languages::markdown::Tag;

use super::Facts;

#[derive(Clone, Copy)]
pub struct TextRun {
    pub id: u32,
    pub parent: u32,
    pub start: usize,
    pub end: usize,
}

fn read_text_runs(facts: &Facts<'_>) -> Vec<TextRun> {
    let mut runs: Vec<TextRun> = Vec::new();
    for (id, node) in facts.tree.of(Tag::Text) {
        let Some(parent) = node.parent else {
            continue;
        };
        match runs.last_mut() {
            Some(last)
                if last.parent == parent
                    && matches!(facts.source.text.get(last.end..node.start), Some("" | "\\")) =>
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

impl Facts<'_> {
    pub fn text_runs(&self) -> &[TextRun] {
        self.text_runs.get_or_init(|| read_text_runs(self))
    }
}
