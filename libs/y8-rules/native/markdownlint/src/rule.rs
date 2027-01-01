use std::cell::OnceCell;
use std::fmt::Display;

use serde_json::Value;
use y8_core::{Edit, Source, Tree};

use crate::columns::utf16_len;
use crate::comments::without_comment_text;
use crate::lines::LineSet;
use crate::parsed::{CodeBlock, Heading, HtmlTag, InlineSpans, List, ReferenceData, Table};

pub struct RuleMeta {
    pub id: &'static str,
    pub description: &'static str,
}

pub trait Rule: Send + Sync {
    fn meta(&self) -> &'static RuleMeta;
    fn check(&self, ctx: &Context<'_>, report: &mut Report);
}

#[derive(Default)]
pub struct Cache<'a> {
    sanitized: OnceCell<Option<String>>,
    pub headings: OnceCell<Vec<Heading>>,
    pub code_blocks: OnceCell<Vec<CodeBlock<'a>>>,
    pub html_tags: OnceCell<Vec<HtmlTag<'a>>>,
    pub spans: OnceCell<InlineSpans>,
    pub references: OnceCell<ReferenceData>,
    pub tables: OnceCell<Vec<Table>>,
    pub lists: OnceCell<Vec<List>>,
    pub code_lines: OnceCell<LineSet>,
    pub ignored_lines: OnceCell<LineSet>,
    pub definition_lines: OnceCell<LineSet>,
    pub quotes: OnceCell<[Vec<usize>; 2]>,
    pub title: OnceCell<bool>,
}

pub struct Context<'a> {
    pub source: &'a Source,
    pub tree: &'a Tree,
    pub options: &'a Value,
    pub cache: &'a Cache<'a>,
}

impl Context<'_> {
    #[must_use]
    pub fn option(&self, key: &str) -> Option<&Value> {
        self.options.get(key).filter(|v| !v.is_null())
    }

    #[must_use]
    pub fn str_option<'b>(&'b self, key: &str, default: &'b str) -> &'b str {
        self.option(key).and_then(Value::as_str).unwrap_or(default)
    }

    #[must_use]
    pub fn uint_option(&self, key: &str, default: u64) -> u64 {
        self.option(key)
            .and_then(|v| v.as_u64().or_else(|| v.as_f64().map(|f| f as u64)))
            .unwrap_or(default)
    }

    #[must_use]
    pub fn bool_option(&self, key: &str, default: bool) -> bool {
        self.option(key).and_then(Value::as_bool).unwrap_or(default)
    }

    #[must_use]
    pub fn strings_option(&self, key: &str) -> Option<Vec<String>> {
        self.option(key).and_then(Value::as_array).map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_str().map(str::to_owned))
                .collect()
        })
    }

    #[must_use]
    pub fn masked_line(&self, index: usize) -> &str {
        let (start, end) = self.source.line_range(index);
        &self.sanitized()[start..end]
    }

    #[must_use]
    pub fn sanitized(&self) -> &str {
        self.cache
            .sanitized
            .get_or_init(|| without_comment_text(self.source))
            .as_deref()
            .unwrap_or(&self.source.text)
    }

    #[must_use]
    pub fn column_of(&self, offset: usize) -> usize {
        let line = self.source.line_of(offset);
        utf16_len(&self.source.text[self.source.line_starts[line]..offset]) + 1
    }

    #[must_use]
    pub fn last_written(&self, start: usize, end: usize) -> usize {
        start
            + self.source.text[start..end]
                .trim_end()
                .len()
                .saturating_sub(1)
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

#[must_use]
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
