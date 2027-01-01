use y8_core::{Document, Edit};

use super::Meaning;
use super::strays::strays;
use crate::rule::Finding;

const MOST_GROUPS: usize = 8;

struct Checked<'a, R> {
    text: &'a str,
    edits: &'a [&'a Edit],
    meaning: Meaning,
    read: R,
    kept: Vec<usize>,
}

impl<R: Fn(&str) -> Meaning> Checked<'_, R> {
    fn with_kept(&self, given: &[usize]) -> Vec<usize> {
        let mut together = [&self.kept, given].concat();
        together.sort_unstable();
        together
    }

    fn fixed(&self, made: &[usize]) -> Meaning {
        let mut fixed = String::with_capacity(self.text.len());
        let mut at = 0;
        for edit in made.iter().map(|&index| self.edits[index]) {
            fixed.push_str(&self.text[at..edit.start]);
            fixed.push_str(&edit.text);
            at = edit.end;
        }
        fixed.push_str(&self.text[at..]);
        (self.read)(&fixed)
    }

    fn nearest(&self, given: &[usize], place: usize) -> usize {
        let next = given.partition_point(|&index| self.edits[index].start <= place);
        let before = next.checked_sub(1).map(|at| given[at]);
        let after = given.get(next).copied();
        match (before, after) {
            (Some(before), Some(after)) => {
                let behind = place.saturating_sub(self.edits[before].end);
                if behind <= self.edits[after].start - place {
                    before
                } else {
                    after
                }
            }
            (before, after) => before.or(after).expect("an edit is given"),
        }
    }

    fn bisect(&mut self, given: &[usize]) -> Vec<usize> {
        if given.len() < 2 {
            return given.to_vec();
        }
        let mut refused = Vec::new();
        for half in given.chunks(given.len().div_ceil(2)) {
            let together = self.with_kept(half);
            if self.fixed(&together) == self.meaning {
                self.kept = together;
            } else {
                refused.extend(self.bisect(half));
            }
        }
        refused
    }

    fn sift(&mut self, given: &[usize]) -> Vec<usize> {
        let mut trying = given.to_vec();
        let mut refused = Vec::new();
        let mut most = usize::MAX;
        while !trying.is_empty() {
            let together = self.with_kept(&trying);
            let fixed = self.fixed(&together);
            if fixed == self.meaning {
                self.kept = together;
                break;
            }
            let made: Vec<&Edit> = together.iter().map(|&index| self.edits[index]).collect();
            let places = strays(&self.meaning, &fixed, &made);
            if places.is_empty() || places.len() > most / 2 {
                refused.extend(self.bisect(&trying));
                break;
            }
            most = places.len();
            let mut blamed: Vec<usize> = places
                .iter()
                .map(|&place| self.nearest(&trying, place))
                .collect();
            blamed.sort_unstable();
            blamed.dedup();
            trying.retain(|index| blamed.binary_search(index).is_err());
            refused.extend(blamed);
        }
        refused.sort_unstable();
        refused
    }

    fn check(&mut self, given: &[usize]) -> Vec<usize> {
        let held = self.sift(given);
        if given.len() == 1 {
            return held;
        }
        let mut refused = Vec::new();
        for first in 0..MOST_GROUPS.min(held.len()) {
            let apart: Vec<usize> = held
                .iter()
                .copied()
                .skip(first)
                .step_by(MOST_GROUPS)
                .collect();
            let blamed = self.sift(&apart);
            refused.extend(if blamed.len() <= MOST_GROUPS {
                self.bisect(&blamed)
            } else {
                blamed
            });
        }
        refused.sort_unstable();
        refused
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

fn keep_what_reads_the_same<'f>(
    document: &Document,
    findings: impl Iterator<Item = &'f mut Finding>,
    read: impl Fn(&str) -> Meaning,
) {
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
        read,
        kept: Vec::new(),
    };
    let mut dropped = Vec::new();
    let mut waiting: Vec<usize> = (0..edits.len()).collect();
    while !waiting.is_empty() {
        let made = made_together(&edits, &waiting);
        checked.kept.clear();
        let layout: Vec<usize> = made
            .iter()
            .copied()
            .filter(|&at| fixable[at].keeps_meaning)
            .collect();
        let refused = checked.check(&layout);
        let done = if refused.is_empty() { &made } else { &refused };
        waiting.retain(|at| done.binary_search(at).is_err());
        dropped.extend(refused);
    }
    for index in dropped {
        fixable[index].fix = None;
    }
}

pub fn keep_the_meaning<'f>(document: &Document, findings: impl Iterator<Item = &'f mut Finding>) {
    keep_what_reads_the_same(document, findings, Meaning::of_text);
}

#[cfg(test)]
mod tests {
    use std::cell::Cell;

    use super::{Meaning, keep_the_meaning, keep_what_reads_the_same};
    use y8_core::{Document, Edit};

    use crate::apply_fixes::{defaults, fixed};
    use crate::rule::Finding;

    fn layout_fix(start: usize, end: usize, text: &str) -> Finding {
        Finding {
            fix: Some(Edit {
                start,
                end,
                text: text.to_owned(),
            }),
            keeps_meaning: true,
            ..Finding::default()
        }
    }

    fn kept(text: &str, edits: &[(usize, usize, &str)]) -> Vec<bool> {
        let document = Document::parse(text);
        let mut findings: Vec<Finding> = edits
            .iter()
            .map(|&(start, end, text)| layout_fix(start, end, text))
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
    fn many_refused_edits_are_found_in_few_readings() {
        const MANY: usize = 1000;
        for (head, piece, removed, tail) in [
            ("<pre>\n", "a\n\n\n", 2..3, "</pre>\n"),
            ("", "*   a\n\n    * b\n\nc\n\n", 7..9, ""),
            ("*   a\n", "    * b\n", 0..2, ""),
            ("", "a  \nb\n\n", 1..3, ""),
        ] {
            let text = format!("{head}{}{tail}", piece.repeat(MANY));
            let mut findings: Vec<Finding> = (0..MANY)
                .map(|nth| head.len() + nth * piece.len())
                .map(|at| layout_fix(at + removed.start, at + removed.end, ""))
                .collect();
            let readings = Cell::new(0);
            keep_what_reads_the_same(&Document::parse(&text), findings.iter_mut(), |fixed| {
                readings.set(readings.get() + 1);
                Meaning::of_text(fixed)
            });
            assert!(
                findings.iter().all(|found| found.fix.is_none()),
                "{piece:?}"
            );
            assert!(readings.get() <= 20, "{piece:?}: {}", readings.get());
        }
    }

    #[test]
    fn a_refused_edit_takes_no_other_edit_with_it() {
        assert_eq!(
            kept(" - \n  <pre>\n", &[(0, 1, ""), (2, 3, "")]),
            [false, true]
        );
        assert_eq!(
            kept("-  -  - # a\n", &[(1, 3, " "), (4, 6, " ")]),
            [true, true]
        );
    }

    #[test]
    fn an_edit_blamed_for_one_far_away_is_kept() {
        let quoted = format!("{}>     ```\n>     #\n", ">     >\n".repeat(6));
        assert_eq!(
            fixed(&defaults(&["MD027"]), &format!(">a\n{quoted}>  c\n")),
            Some(format!(">a\n{quoted}> c\n"))
        );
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
            ("MD027", ">  >*\t```\n>>\t\tz\n>>\t```\n"),
            ("MD010", "a\\\t\nb\n"),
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
