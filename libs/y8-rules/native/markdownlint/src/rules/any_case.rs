use std::collections::HashSet;

use serde::Deserialize;

#[derive(Default, Deserialize)]
#[serde(from = "Vec<String>")]
pub struct AnyCase(HashSet<String>);

impl AnyCase {
    pub fn has(&self, word: &str) -> bool {
        self.0.contains(&word.to_lowercase())
    }
}

impl From<Vec<String>> for AnyCase {
    fn from(words: Vec<String>) -> Self {
        Self(words.iter().map(|word| word.to_lowercase()).collect())
    }
}
