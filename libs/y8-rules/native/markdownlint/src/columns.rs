const COUNTED_IN_A_BYTE: usize = 128;

pub fn utf16_len(text: &str) -> usize {
    let units = |byte: &u8| u8::from(byte & 0xC0 != 0x80) + u8::from(*byte >= 0xF0);
    text.as_bytes()
        .chunks(COUNTED_IN_A_BYTE)
        .map(|bytes| usize::from(bytes.iter().map(units).sum::<u8>()))
        .sum()
}

#[cfg(test)]
mod tests {
    use super::{COUNTED_IN_A_BYTE, utf16_len};

    #[test]
    fn counts_utf16_units_of_any_length() {
        for written in ["a", "\u{e9}", "\u{8a9e}", "\u{1f600}", "a\u{1f600}\u{8a9e}"] {
            for times in 0..=COUNTED_IN_A_BYTE + 2 {
                let text = written.repeat(times);
                assert_eq!(utf16_len(&text), text.encode_utf16().count(), "{text}");
            }
        }
    }
}
