use napi_derive::napi;
use tracing::info_span;

use y8_core::{Edit, Written};

#[napi(object)]
pub struct Fix {
    pub start: u32,
    pub end: u32,
    pub text: String,
}

#[napi(object)]
pub struct WrittenFixes {
    pub written: String,
    pub fixes: Vec<Fix>,
}

const MARK: char = '\u{feff}';

fn units_before(written: &str, offset: usize) -> u32 {
    let before = &written[..written.floor_char_boundary(offset)];
    let read = before.strip_prefix(MARK).unwrap_or(before);
    read.encode_utf16().count() as u32
}

#[napi]
#[must_use]
pub fn place_fixes(WrittenFixes { written, fixes }: WrittenFixes) -> Vec<Fix> {
    let _span = info_span!("y8.place_fixes", "y8.fixes" = fixes.len()).entered();
    let places = Written::new(&written);
    fixes
        .into_iter()
        .map(|Fix { start, end, text }| {
            let edit = places.edit(&Edit {
                start: start as usize,
                end: end as usize,
                text,
            });
            Fix {
                start: units_before(&written, edit.start),
                end: units_before(&written, edit.end),
                text: edit.text,
            }
        })
        .collect()
}
