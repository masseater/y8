use memchr::memchr;

pub fn backticks(bytes: &[u8], from: usize, length: usize) -> Option<(usize, usize)> {
    let mut at = from;
    loop {
        let start = at + memchr(b'`', bytes.get(at..)?)?;
        let run = bytes[start..].iter();
        at = start + run.take_while(|&&byte| byte == b'`').count();
        if at - start >= length {
            return Some((start, at));
        }
    }
}

pub fn code_spans(text: &str) -> impl Iterator<Item = (usize, usize)> {
    let bytes = text.as_bytes();
    let mut at = 0;
    std::iter::from_fn(move || {
        loop {
            let (start, opened) = backticks(bytes, at, 1)?;
            let length = opened - start;
            at = opened;
            if let Some((close, end)) = backticks(bytes, opened, length)
                && end - close == length
            {
                at = end;
                return Some((start, end));
            }
        }
    })
}
