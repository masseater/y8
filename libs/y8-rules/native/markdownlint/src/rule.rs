use std::fmt::Display;

use serde_json::Value;
use y8_core::{Edit, Source};

use crate::facts::Facts;

pub struct RuleMeta {
    pub id: &'static str,
    pub description: &'static str,
}

pub trait Rule: Send + Sync {
    fn meta(&self) -> &'static RuleMeta;
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report);
}

macro_rules! rule {
    ($ty:ident, $id:literal, $description:literal) => {
        pub struct $ty;
        impl $ty {
            const META: $crate::rule::RuleMeta = $crate::rule::RuleMeta {
                id: $id,
                description: $description,
            };
        }
    };
}
pub(crate) use rule;

pub struct Options<'call>(pub &'call Value);

impl Options<'_> {
    pub fn get(&self, key: &str) -> Option<&Value> {
        self.0.get(key).filter(|value| !value.is_null())
    }

    pub fn text(&self, key: &str) -> Option<&str> {
        self.get(key).and_then(Value::as_str)
    }

    pub fn str<'b>(&'b self, key: &str, default: &'b str) -> &'b str {
        self.text(key).unwrap_or(default)
    }

    pub fn uint(&self, key: &str, default: u64) -> u64 {
        self.get(key)
            .and_then(|value| {
                value
                    .as_u64()
                    .or_else(|| value.as_f64().map(|number| number as u64))
            })
            .unwrap_or(default)
    }

    pub fn bool(&self, key: &str, default: bool) -> bool {
        self.get(key).and_then(Value::as_bool).unwrap_or(default)
    }

    pub fn strings(&self, key: &str) -> Option<Vec<String>> {
        self.get(key).and_then(Value::as_array).map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_str().map(str::to_owned))
                .collect()
        })
    }
}

#[derive(Debug, Clone, Default)]
pub struct Finding {
    pub line: usize,
    pub detail: Option<String>,
    pub context: Option<String>,
    pub range: Option<(usize, usize)>,
    pub fix: Option<Edit>,
    pub keeps_meaning: bool,
}

#[derive(Default)]
pub struct Report {
    pub findings: Vec<Finding>,
}

impl Report {
    pub fn add(&mut self, line: usize) -> &mut Finding {
        self.findings.push(Finding {
            line,
            ..Finding::default()
        });
        self.findings.last_mut().expect("just pushed")
    }

    pub fn expected<T: Display + PartialEq + ?Sized>(
        &mut self,
        line: usize,
        expected: &T,
        actual: &T,
    ) -> Option<&mut Finding> {
        (expected != actual).then(|| {
            let finding = self.add(line);
            finding.detail = Some(format!("Expected: {expected}; Actual: {actual}"));
            finding
        })
    }

    pub fn context(&mut self, line: usize, context: &str, start: bool, end: bool) -> &mut Finding {
        let finding = self.add(line);
        finding.context = Some(ellipsify(context, start, end));
        finding
    }
}

impl Finding {
    pub fn detail(&mut self, detail: impl Into<String>) -> &mut Self {
        self.detail = Some(detail.into());
        self
    }

    pub fn context(&mut self, context: impl Into<String>) -> &mut Self {
        self.context = Some(context.into());
        self
    }

    pub const fn range(&mut self, column: usize, length: usize) -> &mut Self {
        self.range = Some((column, length));
        self
    }

    pub fn replace(&mut self, start: usize, end: usize, text: impl Into<String>) -> &mut Self {
        self.fix = Some(Edit {
            start,
            end,
            text: text.into(),
        });
        self
    }

    pub const fn keeping_meaning(&mut self) -> &mut Self {
        self.keeps_meaning = true;
        self
    }

    pub fn delete_line(&mut self, source: &Source, line: usize) -> &mut Self {
        let (start, end) = source.line_range(line);
        if start > 0 {
            self.replace(start - 1, end, "")
        } else {
            self.replace(start, source.text.len().min(end + 1), "")
        }
    }
}

const ELLIPSIS_LIMIT: usize = 30;

pub fn ellipsify(text: &str, start: bool, end: bool) -> String {
    let head = |count: usize| {
        text.char_indices()
            .nth(count)
            .map_or(text, |(at, _)| &text[..at])
    };
    let tail = |count: usize| {
        text.char_indices()
            .nth_back(count - 1)
            .map_or(text, |(at, _)| &text[at..])
    };
    if text.len() <= ELLIPSIS_LIMIT || head(ELLIPSIS_LIMIT).len() == text.len() {
        text.to_owned()
    } else if start && end {
        format!(
            "{}...{}",
            head(ELLIPSIS_LIMIT / 2),
            tail(ELLIPSIS_LIMIT / 2)
        )
    } else if end {
        format!("...{}", tail(ELLIPSIS_LIMIT))
    } else {
        format!("{}...", head(ELLIPSIS_LIMIT))
    }
}
