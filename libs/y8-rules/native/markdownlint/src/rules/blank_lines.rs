use crate::facts::Facts;
use crate::rule::{Finding, Report};

fn is_apart(facts: &Facts<'_>, line: Option<usize>) -> bool {
    line.is_none_or(|line| line < facts.source.body_line || facts.is_blank_at(line))
}

pub fn insert_blank_lines(facts: &Facts<'_>, finding: &mut Finding, before: usize, count: usize) {
    let (_, end) = facts.source.line_range(before - 1);
    let marks = facts.quote_marks_above(before);
    finding
        .replace(end, end, format!("\n{marks}").repeat(count))
        .keeping_meaning();
}

pub fn blank_line_above(facts: &Facts<'_>, report: &mut Report, first: usize) {
    if !is_apart(facts, first.checked_sub(1)) {
        let finding = report.context(first, facts.masked_line(first).trim(), false, false);
        insert_blank_lines(facts, finding, first, 1);
    }
}

pub fn blank_line_below(facts: &Facts<'_>, report: &mut Report, last: usize) {
    if !is_apart(facts, Some(last + 1)) {
        let finding = report.context(last, facts.masked_line(last).trim(), false, false);
        insert_blank_lines(facts, finding, last + 1, 1);
    }
}

#[cfg(test)]
mod tests {
    use crate::apply_fixes::{defaults, fixed};

    #[test]
    fn a_blank_line_stands_in_the_quotes_of_both_lines_around_it() {
        for (name, written, expected) in [
            ("MD022", "# a\n+ > # b\n", "# a\n\n+ > # b\n"),
            ("MD022", "> # a\n> b\n", "> # a\n>\n> b\n"),
            ("MD022", "- > a\n  > # b\n", "- > a\n  >\n  > # b\n"),
            ("MD031", "a\n- > ```\n  > ```\n", "a\n\n- > ```\n  > ```\n"),
            ("MD032", "> - a\n# b\n", "> - a\n\n# b\n"),
            (
                "MD058",
                "> | a |\n> | - |\n- b\n",
                "> | a |\n> | - |\n\n- b\n",
            ),
        ] {
            assert_eq!(
                fixed(&defaults(&[name]), written).as_deref(),
                Some(expected),
                "{name} {written:?}"
            );
        }
    }
}
