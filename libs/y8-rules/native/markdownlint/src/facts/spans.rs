#[derive(Default)]
pub struct Spans(Vec<(usize, usize)>);

impl Spans {
    pub fn new(mut spans: Vec<(usize, usize)>) -> Self {
        spans.sort_unstable();
        spans.dedup_by(|next, last| {
            let touches = next.0 <= last.1;
            if touches {
                last.1 = last.1.max(next.1);
            }
            touches
        });
        Self(spans)
    }

    pub fn add(&mut self, spans: impl IntoIterator<Item = (usize, usize)>) {
        let mut all = std::mem::take(&mut self.0);
        all.extend(spans);
        *self = Self::new(all);
    }

    fn first_ending_after(&self, offset: usize) -> Option<(usize, usize)> {
        let at = self.0.partition_point(|&(_, end)| end <= offset);
        self.0.get(at).copied()
    }

    pub fn end_of(&self, offset: usize) -> Option<usize> {
        self.first_ending_after(offset)
            .filter(|&(start, _)| start <= offset)
            .map(|(_, end)| end)
    }

    pub fn hold(&self, offset: usize) -> bool {
        self.end_of(offset).is_some()
    }

    pub fn overlap(&self, start: usize, end: usize) -> bool {
        self.first_ending_after(start)
            .is_some_and(|(first, _)| first < end)
    }
}
