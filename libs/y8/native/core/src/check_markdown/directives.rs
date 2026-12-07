use std::collections::HashMap;

use crate::check_markdown::rule::Rule;

pub struct Names {
    lookup: HashMap<String, Vec<usize>>,
}

impl Names {
    #[must_use]
    pub fn new(rules: &[&dyn Rule]) -> Self {
        let mut lookup: HashMap<String, Vec<usize>> = HashMap::new();
        for (index, rule) in rules.iter().enumerate() {
            let meta = rule.meta();
            for name in meta.names.iter().chain(meta.tags) {
                lookup.entry(name.to_uppercase()).or_default().push(index);
            }
        }
        Self { lookup }
    }

    #[must_use]
    pub fn resolve(&self, name: &str) -> &[usize] {
        self.lookup
            .get(&name.to_uppercase())
            .map_or(&[], Vec::as_slice)
    }
}

pub struct Directive {
    pub action: String,
    pub parameter: String,
    pub line: usize,
    pub y8: bool,
    pub start: usize,
    pub end: usize,
}
