use super::Facts;

pub const TAB_STOP: usize = 4;

pub fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

pub fn columns_after(columns: usize, written: &str) -> usize {
    written.chars().fold(columns, |columns, c| {
        columns
            + if c == '\t' {
                TAB_STOP - columns % TAB_STOP
            } else {
                1
            }
    })
}

impl Facts<'_> {
    pub fn column_of(&self, offset: usize) -> usize {
        self.places.place(offset..offset).column as usize
    }
}

#[cfg(test)]
mod tests {
    use vpa_lintframe::languages::markdown::Document;

    use super::Facts;

    #[test]
    fn a_column_counts_utf16_units_from_the_start_of_the_line() {
        for line in ["a", "\u{e9}", "\u{8a9e}", "\u{1f600}", "a\u{1f600}\u{8a9e}"] {
            let text = format!("{}\n\n", line.repeat(70)).repeat(3);
            let document = Document::parse(&text);
            let facts = Facts::new(&document);
            for (offset, _) in text.char_indices() {
                let start = text[..offset].rfind('\n').map_or(0, |at| at + 1);
                let before = text[start..offset].encode_utf16().count();
                assert_eq!(facts.column_of(offset), before + 1, "{offset} {line:?}");
            }
        }
    }
}
