use y8_core::Tag;

use crate::facts::{Facts, attribute, utf16_len};
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(Md033, "MD033", "Inline HTML");

rule!(
    Md045,
    "MD045",
    "Images should have alternate text (alt text)"
);

pub const RULES: &[&dyn Rule] = &[&Md033, &Md045];

fn first_line_len(text: &str) -> usize {
    utf16_len(text.split(['\n', '\r']).next().unwrap_or(""))
}

impl Rule for Md033 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let lower = |key: &str| -> Option<Vec<String>> {
            options
                .get(key)
                .and_then(serde_json::Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .map(|v| v.as_str().map_or_else(|| v.to_string(), str::to_lowercase))
                        .collect()
                })
        };
        let allowed = lower("allowed_elements").unwrap_or_default();
        let table_allowed = lower("table_allowed_elements").unwrap_or_else(|| allowed.clone());
        for tag in facts.html_tags().iter().filter(|t| !t.close) {
            let name = tag.name.to_lowercase();
            if (tag.in_table || !allowed.contains(&name))
                && (!tag.in_table || !table_allowed.contains(&name))
            {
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
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for (_, node) in facts.tree.of(Tag::Image) {
            let Some((start, end)) = facts.label_range(node.start, node.end) else {
                continue;
            };
            if start == end {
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
