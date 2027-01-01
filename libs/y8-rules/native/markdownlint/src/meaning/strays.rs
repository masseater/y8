use std::collections::HashMap;

use y8_core::{Edit, Kinds, Tag};

use super::{Meaning, Part, Shape};

const CONTAINERS: Kinds = Kinds::of([
    Tag::List,
    Tag::ListItem,
    Tag::BlockQuote,
    Tag::FootnoteDefinition,
]);

#[derive(PartialEq, Eq, Hash)]
struct Said<'a> {
    place: usize,
    shape: Option<Shape>,
    text: &'a str,
    inside: Option<usize>,
}

struct Shift {
    from: usize,
    to: usize,
    original: usize,
}

fn shifts(made: &[&Edit]) -> Vec<Shift> {
    let mut removed = 0;
    let mut added = 0;
    made.iter()
        .map(|edit| {
            let from = edit.start + added - removed;
            added += edit.text.len();
            removed += edit.end - edit.start;
            Shift {
                from,
                to: from + edit.text.len(),
                original: edit.end,
            }
        })
        .collect()
}

fn original_place(shifts: &[Shift], place: usize) -> usize {
    let next = shifts.partition_point(|shift| shift.from <= place);
    shifts[..next]
        .last()
        .map_or(place, |last| last.original + place.saturating_sub(last.to))
}

fn place_after(made: &[&Edit], place: usize) -> usize {
    let next = made.partition_point(|edit| edit.start <= place);
    made[..next]
        .last()
        .map_or(place, |last| last.end.max(place))
}

fn said(meaning: &Meaning, place_of: impl Fn(usize) -> usize) -> Vec<Said<'_>> {
    let mut all = Vec::with_capacity(meaning.parts.len());
    let mut containers = Vec::new();
    let mut from = 0;
    let mut goes_on = false;
    for (part, &place) in meaning.parts.iter().zip(&meaning.places) {
        let (shape, end) = match part {
            Part::Open(shape) => (Some(*shape), from),
            Part::Name(end) | Part::Word(end) | Part::Line(end) => (None, *end),
            Part::EndWords => {
                goes_on = false;
                continue;
            }
            Part::Close(shape) => {
                if CONTAINERS.has(shape.tag) {
                    containers.pop();
                }
                continue;
            }
        };
        let place = place_of(place);
        all.push(Said {
            place,
            shape,
            text: &meaning.text[from..end],
            inside: containers.last().copied().filter(|_| !goes_on),
        });
        from = end;
        goes_on = matches!(part, Part::Word(_));
        if let Some(shape) = shape
            && CONTAINERS.has(shape.tag)
        {
            containers.push(place);
        }
    }
    all
}

pub fn strays(original: &Meaning, fixed: &Meaning, made: &[&Edit]) -> Vec<usize> {
    let shifts = shifts(made);
    let mut counts: HashMap<Said<'_>, isize> = HashMap::new();
    for one in said(original, |place| place_after(made, place)) {
        *counts.entry(one).or_default() += 1;
    }
    for one in said(fixed, |place| original_place(&shifts, place)) {
        *counts.entry(one).or_default() -= 1;
    }
    let mut places: Vec<usize> = counts
        .into_iter()
        .filter(|&(_, count)| count != 0)
        .map(|(one, _)| one.place)
        .collect();
    places.sort_unstable();
    places.dedup();
    places
}
