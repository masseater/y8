use vpa_lintframe::languages::markdown::Tag;

use crate::facts::Facts;
use crate::rule::{Builtin, Report, Rule, rule};

rule!(Md035, "MD035", "Horizontal rule style", {
    style: String = "consistent".to_owned(),
});

pub const RULES: &[Builtin] = &[Builtin::of::<Md035>()];

impl Rule for Md035 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        let mut style = self.style.trim();
        for (_, node) in facts.tree.of(Tag::ThematicBreak) {
            let line = facts.source.line_of(node.start);
            let text = facts.source.text[node.start..facts.source.line_range(line).1].trim_end();
            if style == "consistent" {
                style = text;
            }
            report.expected(line, style, text);
        }
    }
}
