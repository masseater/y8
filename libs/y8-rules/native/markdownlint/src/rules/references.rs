use std::cell::LazyCell;

use y8_core::Tag;

use crate::facts::{Facts, definition_label, utf16_len};
use crate::rule::{Builtin, Report, Rule, ellipsify, rule};

rule!(
    Md052,
    "MD052",
    "Reference links and images should use a label that is defined",
    {
        ignored_labels: Vec<String> = vec!["x".to_owned()],
        shortcut_syntax: bool = false,
    }
);

rule!(
    Md053,
    "MD053",
    "Link and image reference definitions should be needed",
    { ignored_definitions: Vec<String> = vec!["//".to_owned()] }
);

pub const RULES: &[Builtin] = &[Builtin::of::<Md052>(), Builtin::of::<Md053>()];

impl Rule for Md052 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        let ignored = &self.ignored_labels;
        let data = facts.references();
        let shortcuts = data.shortcuts.iter().filter(|(label, _)| {
            self.shortcut_syntax || data.undefined_footnotes.contains(label.as_str())
        });
        let mut missing: Vec<_> = data
            .references
            .iter()
            .chain(shortcuts)
            .filter(|(label, _)| !data.definitions.contains_key(*label) && !ignored.contains(label))
            .flat_map(|(label, usages)| usages.iter().map(move |usage| (usage, label)))
            .collect();
        missing.sort_by_key(|(usage, _)| (usage.start, usage.end));
        for (usage, label) in missing {
            let line = facts.source.line_of(usage.start);
            let line_end = facts.source.line_range(line).1;
            let context = &facts.source.text[usage.start..usage.end.min(line_end)];
            report
                .add(line)
                .detail(format!(
                    "Missing link or image reference definition: \"{label}\""
                ))
                .context(context)
                .range(facts.column_of(usage.start), utf16_len(context));
        }
    }
}

impl Rule for Md053 {
    fn check(&self, facts: &Facts<'_>, report: &mut Report) {
        let ignored = &self.ignored_definitions;
        let data = facts.references();
        let kept = LazyCell::new(|| {
            let mut kept = facts.no_lines();
            for definition in &facts.tree.definitions {
                let first = facts.source.line_of(definition.start);
                let last = facts.last_written(definition.start, definition.end);
                if facts.source.line_of(last) > first {
                    kept.add(first, first);
                }
            }
            for (_, node) in facts.tree.of(Tag::FootnoteDefinition) {
                let first = facts.source.line_of(node.start);
                kept.add(first, first);
            }
            kept
        });
        let mut emit = |line: usize, detail: String| {
            let text = facts.source.line(line);
            let finding = report
                .add(line)
                .detail(detail)
                .context(ellipsify(text, false, false))
                .range(1, utf16_len(text));
            let indent = text.bytes().take(3).take_while(|&byte| byte == b' ');
            let written = &text[indent.count()..];
            let rest = definition_label(written).map_or(written, |(_, rest)| rest);
            if !rest.trim().is_empty() && !kept.has(line) {
                finding.delete_line(facts.source, line);
            }
        };
        for (label, &line) in &data.definitions {
            if ignored.contains(label)
                || data.references.contains_key(label)
                || data.shortcuts.contains_key(label)
            {
                continue;
            }
            emit(
                line,
                format!("Unused link or image reference definition: \"{label}\""),
            );
        }
        for (label, line) in &data.duplicates {
            if !ignored.contains(label) {
                emit(
                    *line,
                    format!("Duplicate link or image reference definition: \"{label}\""),
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::apply_fixes::{defaults, found};

    #[test]
    fn a_second_definition_is_found_in_any_container() {
        for again in [
            "[a]: c",
            "> [a]: c",
            "- [a]: c",
            "1. [a]: c",
            "- > [a]: c",
            "> - [a]: c",
            "- - [a]: c",
        ] {
            let text = format!("[a]: b\n\n{again}\n\n[a]\n");
            let found = found(&defaults(&["MD053"]), &text);
            let lines: Vec<_> = found[0].iter().filter_map(|one| one.line).collect();
            assert_eq!(lines, [3], "{again:?}");
        }
    }
}
