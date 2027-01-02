use vpa_lintframe::languages::markdown::Kind;

use super::any_case::AnyCase;
use super::attribute::attribute;
use crate::facts::{Facts, utf16_len};
use crate::rule::{Builtin, Report, Rule, rule};

rule!(Md033, "MD033", "Inline HTML", {
    allowed_elements: AnyCase = AnyCase::default(),
    table_allowed_elements: Option<AnyCase> = None,
});

rule!(
    Md045,
    "MD045",
    "Images should have alternate text (alt text)"
);

pub const RULES: &[Builtin] = &[Builtin::of::<Md033>(), Builtin::of::<Md045>()];

fn first_line_len(text: &str) -> usize {
    utf16_len(text.split(['\n', '\r']).next().unwrap_or(""))
}

impl Rule for Md033 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        let allowed = &self.allowed_elements;
        let in_tables = self.table_allowed_elements.as_ref().unwrap_or(allowed);
        for tag in facts.html_tags().iter().filter(|t| !t.close) {
            let allowed = if tag.in_table { in_tables } else { allowed };
            if !allowed.has(tag.name) {
                let line = facts.source.line_of(tag.start);
                report
                    .add(line)
                    .detail(format!("Element: {}", tag.name))
                    .range(facts.column_of(tag.start), first_line_len(tag.text));
            }
        }
    }
}

impl Rule for Md045 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        for link in facts.links() {
            let node = link.node;
            if matches!(node.kind, Kind::Image { .. }) && link.label.0 == link.label.1 {
                let first = facts.source.line_of(node.start);
                let last = facts.source.line_of(node.end - 1);
                let finding = report.add(first);
                if first == last {
                    finding.range(
                        facts.column_of(node.start),
                        utf16_len(&facts.source.text[node.start..node.end]),
                    );
                }
            }
        }
        for tag in facts.html_tags() {
            if !tag.close
                && tag.name.eq_ignore_ascii_case("img")
                && attribute(tag.text, "alt").is_none()
                && attribute(tag.text, "aria-hidden")
                    .is_none_or(|hidden| !hidden.eq_ignore_ascii_case("true"))
            {
                report
                    .add(facts.source.line_of(tag.start))
                    .range(facts.column_of(tag.start), first_line_len(tag.text));
            }
        }
    }
}
