use vpa_lintframe::languages::markdown::Node;

pub struct CodeSpan {
    pub written: (usize, usize),
    pub content: (usize, usize),
}

impl CodeSpan {
    pub fn read(text: &str, node: &Node) -> Self {
        let whole = &text[node.start..node.end];
        let ticks = whole.len() - whole.trim_start_matches('`').len();
        let (start, end) = (node.start + ticks, node.end - ticks);
        let inside = &text[start..end];
        let is_space = |c: char| matches!(c, ' ' | '\n');
        let is_padded = inside.starts_with(is_space)
            && inside.ends_with(is_space)
            && !inside.chars().all(is_space);
        let padding = usize::from(is_padded);
        Self {
            written: (start, end),
            content: (start + padding, end - padding),
        }
    }

    pub fn is_padded(&self) -> bool {
        self.written != self.content
    }
}
