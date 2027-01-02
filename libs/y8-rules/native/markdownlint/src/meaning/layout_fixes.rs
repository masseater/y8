use vpa_lintframe::languages::markdown::Document;
use vpa_lintframe::tree::{self, Change, refused};

use crate::facts::HOLDERS;
use crate::rule::Finding;

use super::{Meaning, Part, Shape};

#[derive(PartialEq, Eq, Hash)]
pub struct Said<'a> {
    shape: Option<Shape>,
    text: &'a str,
    inside: Option<usize>,
}

impl tree::Meaning for Meaning {
    type Said<'a> = Said<'a>;

    fn said(&self, place_of: impl Fn(usize) -> usize) -> Vec<(usize, Said<'_>)> {
        let mut all = Vec::with_capacity(self.parts.len());
        let mut containers = Vec::new();
        let mut from = 0;
        let mut goes_on = false;
        for (part, &place) in self.parts.iter().zip(&self.places) {
            let (shape, end) = match part {
                Part::Open(shape) => (Some(*shape), from),
                Part::Name(end) | Part::Word(end) | Part::Line(end) => (None, *end),
                Part::EndWords => {
                    goes_on = false;
                    continue;
                }
                Part::Close(shape) => {
                    if HOLDERS.has(shape.tag) {
                        containers.pop();
                    }
                    continue;
                }
            };
            let place = place_of(place);
            let said = Said {
                shape,
                text: &self.text[from..end],
                inside: containers.last().copied().filter(|_| !goes_on),
            };
            all.push((place, said));
            from = end;
            goes_on = matches!(part, Part::Word(_));
            if let Some(shape) = shape
                && HOLDERS.has(shape.tag)
            {
                containers.push(place);
            }
        }
        all
    }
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
    let changes: Vec<Change<'_>> = fixable
        .iter()
        .filter_map(|found| {
            found.fix.as_ref().map(|edit| Change {
                edit,
                keeps_meaning: found.keeps_meaning,
            })
        })
        .collect();
    let original = Meaning::of(document);
    for index in refused(&document.source.text, &changes, &original, read) {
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
    use vpa_lintframe::languages::markdown::Document;
    use vpa_lintframe::tree::Edit;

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
