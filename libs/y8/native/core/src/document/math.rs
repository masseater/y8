use std::borrow::Cow;
use std::collections::BTreeSet;
use std::ops::Range;

use super::kind::Kind;
use super::source::after_quotes;

const DISPLAY: &str = "$$";
const BLOCK_OPENING: &[u8] = b"<?";
const BLOCK_CLOSING: &[u8] = b"?>";
const LINK_MARKS: [&str; 2] = ["://", "www."];

#[derive(Debug, PartialEq, Eq)]
pub struct Part {
    pub kind: Kind,
    pub range: Range<usize>,
    pub parsed: Option<String>,
}

impl Part {
    fn within(&self, range: Range<usize>) -> Self {
        Self {
            kind: self.kind.clone(),
            range: range.clone(),
            parsed: self.parsed.clone().filter(|_| range == self.range),
        }
    }
}

const fn is_space(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\n' | b'\r' | 0x0b | 0x0c)
}

fn opens(text: &str, start: usize, length: usize) -> bool {
    let bytes = text.as_bytes();
    let after_a_break = start == 0 || is_space(bytes[start - 1]) || bytes[start - 1] == b'(';
    let next = bytes.get(start + length);
    length <= DISPLAY.len() && after_a_break && next.is_some_and(|&next| !is_space(next))
}

fn end_of_math(text: &str, start: usize, length: usize) -> Option<usize> {
    let from = start + length;
    let close = from + text[from..].find('$')?;
    let end = close + length;
    let before = text[..close].chars().next_back();
    let after = text.get(end..)?.chars().next();
    let in_a_word = after.is_some_and(|next| next.is_ascii_alphanumeric() || next == '_');
    let between_two_alike = length == 1 && before == after && before != Some('\n');
    let closes = text[close..].starts_with(&DISPLAY[..length]) && !in_a_word && !between_two_alike;
    let is_linked = LINK_MARKS
        .iter()
        .any(|mark| text[start..end].contains(mark));
    (closes && !is_linked).then_some(end)
}

pub fn is_between_dollars(paragraph: &str) -> bool {
    let text = paragraph.trim_end();
    text.starts_with(DISPLAY) && text.ends_with(DISPLAY)
}

pub fn in_text(text: &str) -> Vec<Range<usize>> {
    let mut found = Vec::new();
    let mut at = 0;
    while let Some(start) = text[at..].find('$').map(|distance| at + distance) {
        let length = text[start..]
            .bytes()
            .take_while(|&byte| byte == b'$')
            .count();
        let end = opens(text, start, length)
            .then(|| end_of_math(text, start, length))
            .flatten();
        found.extend(end.map(|end| start..end));
        at = end.unwrap_or(start + length);
    }
    found
}

pub fn in_a_whole_paragraph(text: &str) -> Vec<Range<usize>> {
    if !text.starts_with(DISPLAY) || !text.ends_with(DISPLAY) {
        return Vec::new();
    }
    let marks: Vec<usize> = text.match_indices(DISPLAY).map(|(at, _)| at).collect();
    let (pairs, _) = marks.as_chunks::<2>();
    pairs
        .iter()
        .filter(|[open, close]| close - open > DISPLAY.len())
        .map(|[open, close]| *open..close + DISPLAY.len())
        .collect()
}

fn said_by(body: &str, leaves: &[Part]) -> (String, Vec<(usize, usize)>) {
    let mut said = String::new();
    let mut places = Vec::with_capacity(leaves.len());
    for leaf in leaves {
        places.push((said.len(), leaf.range.start));
        match leaf.kind {
            Kind::Text => said.push_str(&body[leaf.range.clone()]),
            Kind::SoftBreak | Kind::HardBreak => said.push('\n'),
            _ => {}
        }
    }
    (said, places)
}

pub fn split(body: &str, leaves: Vec<Part>, find: fn(&str) -> Vec<Range<usize>>) -> Vec<Part> {
    let (said, places) = said_by(body, &leaves);
    let written_at = |at: usize| {
        let place = places.partition_point(|&(start, _)| start <= at) - 1;
        places[place].1 + at - places[place].0
    };
    let math: Vec<Part> = find(&said)
        .into_iter()
        .map(|span| Part {
            kind: Kind::Math {
                display: said[span.clone()].starts_with(DISPLAY),
            },
            range: written_at(span.start)..written_at(span.end - 1) + 1,
            parsed: said[span.clone()]
                .contains('\n')
                .then(|| said[span].to_owned()),
        })
        .collect();
    if math.is_empty() {
        return leaves;
    }
    let mut parts = Vec::with_capacity(leaves.len() + math.len());
    for leaf in leaves {
        let mut from = leaf.range.start;
        let first = math.partition_point(|part| part.range.end <= from);
        for part in &math[first..] {
            if part.range.start >= leaf.range.end {
                break;
            }
            if from < part.range.start {
                parts.push(leaf.within(from..part.range.start));
            }
            from = part.range.end;
        }
        if from < leaf.range.end {
            parts.push(leaf.within(from..leaf.range.end));
        }
    }
    parts.extend(math);
    parts.sort_by_key(|part| part.range.start);
    parts
}

fn after_a_marker(text: &str) -> Option<&str> {
    let unnumbered = text.trim_start_matches(|c: char| c.is_ascii_digit());
    let rest = if unnumbered.len() < text.len() {
        unnumbered.strip_prefix(['.', ')'])
    } else {
        text.strip_prefix(['-', '+', '*'])
    };
    rest.filter(|rest| rest.starts_with([' ', '\t']))
}

fn after_containers(line: &str) -> &str {
    let mut text = after_quotes(line);
    while let Some(rest) = after_a_marker(text) {
        text = after_quotes(rest);
    }
    text
}

struct Closers {
    in_the_paragraph: Vec<Option<usize>>,
    alone: Vec<Option<usize>>,
}

impl Closers {
    fn of(lines: &[(usize, &str)]) -> Self {
        let mut in_the_paragraph = vec![None; lines.len() + 1];
        let mut alone = vec![None; lines.len() + 1];
        let mut ends_a_paragraph = true;
        for (index, (_, line)) in lines.iter().enumerate().rev() {
            let text = after_quotes(line);
            let closes = text.ends_with(DISPLAY);
            let is_alone = closes && text.bytes().all(|byte| byte == b'$');
            alone[index] = is_alone.then_some(index).or(alone[index + 1]);
            if !text.is_empty() {
                in_the_paragraph[index] = (closes && (is_alone || ends_a_paragraph))
                    .then_some(index)
                    .or(in_the_paragraph[index + 1]);
            }
            ends_a_paragraph = text.is_empty();
        }
        Self {
            in_the_paragraph,
            alone,
        }
    }

    fn after(&self, index: usize, opens_alone: bool) -> Option<usize> {
        let alone = self.alone[index + 1].filter(|_| opens_alone);
        self.in_the_paragraph[index + 1].or(alone)
    }
}

enum Opening {
    Fence(char, usize),
    Math { start: usize, is_alone: bool },
    Nothing,
}

fn opening((line_start, line): (usize, &str)) -> Opening {
    let text = after_containers(line);
    let mark = text.chars().next().unwrap_or(' ');
    let rest = text.trim_start_matches(mark);
    let length = text.len() - rest.len();
    match mark {
        '`' | '~' if length >= 3 && !(mark == '`' && rest.contains(mark)) => {
            Opening::Fence(mark, length)
        }
        '$' if length >= DISPLAY.len() && !rest.contains(mark) => Opening::Math {
            start: line_start + line.len() - text.len(),
            is_alone: rest.is_empty(),
        },
        _ => Opening::Nothing,
    }
}

fn after_a_fence(lines: &[(usize, &str)], opened_at: usize, mark: char, length: usize) -> usize {
    let closes = |line: &str| {
        let text = after_quotes(line);
        text.chars().count() >= length && text.chars().all(|c| c == mark)
    };
    lines[opened_at + 1..]
        .iter()
        .position(|(_, line)| closes(line))
        .map_or(lines.len(), |distance| opened_at + distance + 2)
}

fn blocks(body: &str, refused: &BTreeSet<usize>) -> Vec<Range<usize>> {
    let mut lines = Vec::new();
    let mut line_start = 0;
    for line in body.split_inclusive('\n') {
        lines.push((line_start, line.trim_end()));
        line_start += line.len();
    }
    let closers = Closers::of(&lines);
    let mut found = Vec::new();
    let mut at = 0;
    while at < lines.len() {
        at = match opening(lines[at]) {
            Opening::Fence(mark, length) => after_a_fence(&lines, at, mark, length),
            Opening::Math { start, is_alone } if !refused.contains(&start) => {
                let closer = closers.after(at, is_alone);
                found.extend(closer.map(|closer| start..lines[closer].0 + lines[closer].1.len()));
                closer.unwrap_or(at) + 1
            }
            _ => at + 1,
        };
    }
    found
}

pub fn hide_blocks<'body>(
    body: &'body str,
    refused: &BTreeSet<usize>,
) -> (Cow<'body, str>, Vec<Range<usize>>) {
    let blocks = if body.contains(DISPLAY) {
        blocks(body, refused)
    } else {
        Vec::new()
    };
    if blocks.is_empty() {
        return (Cow::Borrowed(body), blocks);
    }
    let mut masked = body.as_bytes().to_vec();
    for block in &blocks {
        let hidden = &mut masked[block.clone()];
        for byte in hidden.iter_mut().filter(|byte| **byte == b'?') {
            *byte = b'x';
        }
        hidden[..BLOCK_OPENING.len()].copy_from_slice(BLOCK_OPENING);
        let closing = hidden.len() - BLOCK_CLOSING.len();
        hidden[closing..].copy_from_slice(BLOCK_CLOSING);
    }
    let masked = String::from_utf8(masked).map_or(Cow::Borrowed(body), Cow::Owned);
    (masked, blocks)
}

#[cfg(test)]
mod tests {
    use crate::document::{Kind, Tree};

    fn plain(math: &str) -> String {
        math.replace("&amp;", "&")
            .replace("<!-- c -->", "")
            .chars()
            .filter(|c| !c.is_ascii_whitespace() && !"\\_*~>".contains(*c))
            .collect()
    }

    #[test]
    fn reads_dollar_signs_as_github_does() {
        let answers = include_str!("../../tests/fixtures/github-dollar-signs.json");
        let answers: Vec<(String, Vec<String>, usize)> =
            serde_json::from_str(answers).expect("answers");
        let wrong: Vec<String> = answers
            .iter()
            .filter_map(|(source, math, links)| {
                let text = format!("{source}\n\n[zz]: u\n");
                let tree = Tree::parse(&text, 0);
                let mut found_math = Vec::new();
                let mut found_links = 0;
                for (_, node) in tree.iter() {
                    match &node.kind {
                        Kind::Math { .. } | Kind::MathBlock => {
                            found_math.push(plain(&text[node.start..node.end]));
                        }
                        Kind::Link { destination, .. }
                            if matches!(destination.as_str(), "u" | "gone.md") =>
                        {
                            found_links += 1;
                        }
                        _ => {}
                    }
                }
                let shown: Vec<String> = math.iter().map(|math| plain(math)).collect();
                (found_math != shown || found_links != *links).then(|| {
                    format!("{source:?}: {found_math:?} {found_links}, not {shown:?} {links}")
                })
            })
            .collect();
        assert!(
            wrong.is_empty(),
            "{} of {}\n{}",
            wrong.len(),
            answers.len(),
            wrong.join("\n")
        );
    }
}
