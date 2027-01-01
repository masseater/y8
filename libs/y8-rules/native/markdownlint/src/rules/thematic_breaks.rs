use y8_core::Tag;

use crate::facts::Facts;
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(Md035, "MD035", "Horizontal rule style");

pub const RULES: &[&dyn Rule] = &[&Md035];

impl Rule for Md035 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let mut style = options.str("style", "consistent").trim();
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
