use y8_core::{Document, Edit};

use super::Meaning;
use crate::rule::Finding;

struct Checked<'a> {
    text: &'a str,
    edits: &'a [&'a Edit],
    meaning: Meaning,
    kept: Vec<usize>,
    dropped: Vec<usize>,
}

impl Checked<'_> {
    fn fixed_text(&self, made: &[usize]) -> String {
        let mut fixed = String::with_capacity(self.text.len());
        let mut at = 0;
        for edit in made.iter().map(|&index| self.edits[index]) {
            fixed.push_str(&self.text[at..edit.start]);
            fixed.push_str(&edit.text);
            at = edit.end;
        }
        fixed.push_str(&self.text[at..]);
        fixed
    }

    fn check(&mut self, given: &[usize]) {
        let mut together = [&self.kept, given].concat();
        together.sort_unstable();
        if Meaning::of_text(&self.fixed_text(&together)) == self.meaning {
            self.kept = together;
        } else if let [one] = given {
            self.dropped.push(*one);
        } else {
            let (first, second) = given.split_at(given.len() / 2);
            self.check(first);
            self.check(second);
        }
    }
}

fn made_together(edits: &[&Edit], waiting: &[usize]) -> Vec<usize> {
    let mut last = None;
    let mut made = Vec::new();
    for &index in waiting {
        if last.is_none_or(|last| edits[index].start > last) {
            last = Some(edits[index].end);
            made.push(index);
        }
    }
    made
}

pub fn keep_the_meaning<'f>(document: &Document, findings: impl Iterator<Item = &'f mut Finding>) {
    let mut fixable: Vec<&mut Finding> = findings.filter(|found| found.fix.is_some()).collect();
    if !fixable.iter().any(|found| found.keeps_meaning) {
        return;
    }
    fixable.sort_by_key(|found| found.fix.as_ref().map(|edit| (edit.start, edit.end)));
    let edits: Vec<&Edit> = fixable
        .iter()
        .filter_map(|found| found.fix.as_ref())
        .collect();
    let mut checked = Checked {
        text: &document.source.text,
        edits: &edits,
        meaning: Meaning::of(document),
        kept: Vec::new(),
        dropped: Vec::new(),
    };
    let mut waiting: Vec<usize> = (0..edits.len()).collect();
    while !waiting.is_empty() {
        let made = made_together(&edits, &waiting);
        let dropped = checked.dropped.len();
        checked.kept.clear();
        let layout: Vec<usize> = made
            .iter()
            .copied()
            .filter(|&at| fixable[at].keeps_meaning)
            .collect();
        if !layout.is_empty() {
            checked.check(&layout);
        }
        let done = match &checked.dropped[dropped..] {
            [] => &made,
            refused => refused,
        };
        waiting.retain(|at| done.binary_search(at).is_err());
    }
    for index in checked.dropped {
        fixable[index].fix = None;
    }
}

#[cfg(test)]
mod tests {
    use super::keep_the_meaning;
    use y8_core::{Document, Edit};

    use crate::apply_fixes::{defaults, fixed};
    use crate::rule::Finding;

    fn kept(text: &str, edits: &[(usize, usize, &str)]) -> Vec<bool> {
        let document = Document::parse(text);
        let mut findings: Vec<Finding> = edits
            .iter()
            .map(|&(start, end, text)| Finding {
                fix: Some(Edit {
                    start,
                    end,
                    text: text.to_owned(),
                }),
                keeps_meaning: true,
                ..Finding::default()
            })
            .collect();
        keep_the_meaning(&document, findings.iter_mut());
        findings.iter().map(|found| found.fix.is_some()).collect()
    }

    #[test]
    fn drops_only_the_edits_that_change_the_meaning() {
        assert_eq!(
            kept(
                "a  \nb  \n\n\nc  \nd \n",
                &[
                    (1, 3, ""),
                    (5, 7, ""),
                    (8, 9, ""),
                    (11, 13, ""),
                    (15, 16, "")
                ]
            ),
            [false, true, true, false, true]
        );
    }

    #[test]
    fn edits_that_are_made_together_keep_the_meaning_together() {
        let together = [(6, 8, ""), (14, 16, "")];
        assert_eq!(kept("- a\n    - b\n    - c\n", &together), [true; 2]);
        assert_eq!(kept("- a\n    - b\n    - c\n", &together[..1]), [false]);
        assert_eq!(kept("- a\n    - b\n    - c\n", &together[1..]), [true]);
    }

    #[test]
    fn an_edit_that_changes_the_meaning_is_dropped_also_where_another_is_kept() {
        assert_eq!(kept("a\n\n\nb\n", &[(1, 4, ""), (2, 3, "")]), [false, true]);
    }

    #[test]
    fn an_edit_that_waits_for_another_is_kept_with_it() {
        assert_eq!(
            kept("a \n\n\nb\n", &[(1, 2, ""), (1, 5, "\n\n")]),
            [true; 2]
        );
        assert_eq!(
            kept("a  \nb\n", &[(1, 3, ""), (2, 3, ""), (3, 4, "\n\n")]),
            [false; 3]
        );
    }

    #[test]
    fn a_fix_that_would_change_the_document_is_not_given() {
        for (name, written) in [
            ("MD007", "*   a\n\n    * b\n"),
            ("MD012", "<pre>\na\n\n\nb\n</pre>\n"),
            ("MD022", "-\n  # a\n"),
            ("MD029", "   10. a\n"),
            ("MD030", "+  >~~~\n   >\ta\n"),
            ("MD007", " +    \ta\n"),
            ("MD007", " +\n     \ta\n"),
            ("MD030", "1.  a\n\n     ```sh\n    \tb\n     ```\n"),
            ("MD030", "1)  1. a\n    #\n   b\n"),
            ("MD049", "*a*_b_\n"),
            ("MD027", ">>a```\n>     >#```\n"),
            ("MD027", ">>$a\n>     >b$\n"),
            ("MD027", ">>a <b\n>     >c>\n"),
        ] {
            assert_eq!(
                fixed(&defaults(&[name]), written).as_deref(),
                Some(written),
                "{name}"
            );
        }
    }

    #[test]
    fn the_fixes_of_two_rules_keep_the_document_together() {
        for (names, written, expected) in [
            (
                ["MD007", "MD030"],
                " -  a\n  ```\n  b\n  ```\n",
                "-  a\n  ```\n  b\n  ```\n",
            ),
            (
                ["MD005", "MD030"],
                "1.  a\n 2.  b\n   ```\n   c\n   ```\n",
                "1. a\n2.  b\n   ```\n   c\n   ```\n",
            ),
        ] {
            assert_eq!(
                fixed(&defaults(&names), written).as_deref(),
                Some(expected),
                "{names:?} {written:?}"
            );
        }
    }
}
