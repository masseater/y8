use std::collections::HashSet;

use regex::{Regex, RegexBuilder};
use serde::Deserialize;

pub fn compiled(pattern: &str, ignores_case: bool) -> Result<Regex, String> {
    RegexBuilder::new(pattern)
        .case_insensitive(ignores_case)
        .build()
        .map_err(|error| format!("it is not a pattern of the Rust crate regex: {error}"))
}

#[derive(Default, Deserialize)]
#[serde(try_from = "String")]
pub struct Pattern(Option<Regex>);

impl Pattern {
    pub fn matches(&self, text: &str) -> bool {
        self.0.as_ref().is_some_and(|regex| regex.is_match(text))
    }
}

impl TryFrom<String> for Pattern {
    type Error = String;

    fn try_from(written: String) -> Result<Self, String> {
        if written.is_empty() {
            return Ok(Self(None));
        }
        compiled(&written, false).map(|regex| Self(Some(regex)))
    }
}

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
