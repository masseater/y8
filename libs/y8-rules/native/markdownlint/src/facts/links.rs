use memchr::memchr;

use super::Facts;
use super::code::backticks;

pub fn resource(text: &str) -> Option<(&str, bool)> {
    let inner = text.strip_suffix(')')?;
    let inner = inner.trim_start_matches([' ', '\t', '\n']);
    let (destination, rest) = if let Some(stripped) = inner.strip_prefix('<') {
        let close = stripped.find('>')?;
        (&stripped[..close], &stripped[close + 1..])
    } else {
        let mut depth = 0i32;
        let mut end = inner.len();
        let bytes = inner.as_bytes();
        let mut i = 0;
        while i < bytes.len() {
            match bytes[i] {
                b'\\' => i += 1,
                b'(' => depth += 1,
                b')' if depth > 0 => depth -= 1,
                b' ' | b'\t' | b'\n' => {
                    end = i;
                    break;
                }
                _ => {}
            }
            i += 1;
        }
        (&inner[..end], &inner[end..])
    };
    Some((destination, !rest.trim().is_empty()))
}

pub fn defined_destination(definition: &str) -> Option<&str> {
    let colon = definition.find("]:")?;
    let rest = definition[colon + 2..].trim_start();
    Some(rest.strip_prefix('<').map_or_else(
        || rest.split_whitespace().next().unwrap_or(""),
        |inner| inner.split('>').next().unwrap_or(""),
    ))
}

pub fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = memchr(b'\\', rest.as_bytes()) {
        out.push_str(&rest[..at]);
        rest = &rest[at + 1..];
        let escaped = rest.chars().next().filter(char::is_ascii_punctuation);
        out.push(escaped.unwrap_or('\\'));
        rest = &rest[escaped.map_or(0, char::len_utf8)..];
    }
    out.push_str(rest);
    out
}

impl Facts<'_> {
    pub fn label_range(&self, start: usize, end: usize) -> Option<(usize, usize)> {
        let text = &self.source.text[start..end];
        let open = text.find('[')?;
        let mut depth = 0i32;
        let mut i = open;
        let bytes = text.as_bytes();
        while i < bytes.len() {
            match bytes[i] {
                b'\\' => i += 1,
                b'[' => depth += 1,
                b']' => {
                    depth -= 1;
                    if depth == 0 {
                        return Some((start + open + 1, start + i));
                    }
                }
                b'`' => {
                    let (start, after) = backticks(bytes, i, 1)?;
                    let length = after - start;
                    i = backticks(bytes, after, length).map_or(after, |(close, _)| close + length);
                    continue;
                }
                _ => {}
            }
            i += 1;
        }
        None
    }
}
