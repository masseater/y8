pub fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let ends_value = |c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '>');
    tag.char_indices()
        .filter(|(_, c)| c.is_whitespace())
        .find_map(|(at, space)| {
            let (written, rest) = tag[at + space.len_utf8()..].split_at_checked(name.len())?;
            if !written.eq_ignore_ascii_case(name) {
                return None;
            }
            let value = rest.trim_start().strip_prefix('=')?.trim_start();
            let value = value.strip_prefix(['"', '\'']).unwrap_or(value);
            value.split(ends_value).next()
        })
}
