use std::fmt::Display;

use serde::de::DeserializeOwned;
use serde_json::Value;
use vpa_lintframe::Options;
use vpa_lintframe::languages::markdown::Source;
use vpa_lintframe::tree::Edit;

use crate::facts::Facts;

pub trait Rule: Send + Sync {
    fn check(&self, facts: &Facts<'_>, report: &mut Report);
}

pub trait Described: Rule + DeserializeOwned + 'static {
    const ID: &'static str;
    const DESCRIPTION: &'static str;
}

pub struct Builtin {
    pub id: &'static str,
    pub description: &'static str,
    pub options: Options,
    pub read: fn(&Value) -> Result<Box<dyn Rule>, String>,
}

impl Builtin {
    pub const fn of<R: Described>() -> Self {
        Self {
            id: R::ID,
            description: R::DESCRIPTION,
            options: Options::of::<R>(),
            read: read::<R>,
        }
    }
}

fn read<R: Described>(options: &Value) -> Result<Box<dyn Rule>, String> {
    R::deserialize(options)
        .map(|rule| -> Box<dyn Rule> { Box::new(rule) })
        .map_err(|error| format!("{} does not take these options: {error}", R::ID))
}

macro_rules! rule {
    ($rule:ident, $id:literal, $description:literal $(,)?) => {
        #[derive(serde::Deserialize)]
        #[serde(from = "vpa_lintframe::NoOptions")]
        pub struct $rule;

        impl From<vpa_lintframe::NoOptions> for $rule {
            fn from(_: vpa_lintframe::NoOptions) -> Self {
                Self
            }
        }

        rule!(@described $rule, $id, $description);
    };
    (
        $rule:ident, $id:literal, $description:literal,
        { $($option:ident: $kind:ty = $default:expr),+ $(,)? } $(,)?
    ) => {
        #[derive(serde::Deserialize)]
        #[serde(deny_unknown_fields, default)]
        pub struct $rule {
            $($option: $kind,)+
        }

        impl Default for $rule {
            fn default() -> Self {
                Self { $($option: $default,)+ }
            }
        }

        rule!(@described $rule, $id, $description);
    };
    (@described $rule:ident, $id:literal, $description:literal) => {
        impl $crate::rule::Described for $rule {
            const ID: &'static str = $id;
            const DESCRIPTION: &'static str = $description;
        }
    };
}
pub(crate) use rule;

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

    pub fn context(&mut self, line: usize, text: &str) -> &mut Finding {
        self.context_keeping(line, text, Kept::Head)
    }

    pub fn context_keeping(&mut self, line: usize, text: &str, kept: Kept) -> &mut Finding {
        self.add(line).context(shortened(text, kept))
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

#[derive(Clone, Copy)]
pub enum Kept {
    Head,
    Tail,
    Both,
}

const ELLIPSIS_LIMIT: usize = 30;

fn shortened(text: &str, kept: Kept) -> String {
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
        return text.to_owned();
    }
    match kept {
        Kept::Head => format!("{}...", head(ELLIPSIS_LIMIT)),
        Kept::Tail => format!("...{}", tail(ELLIPSIS_LIMIT)),
        Kept::Both => format!(
            "{}...{}",
            head(ELLIPSIS_LIMIT / 2),
            tail(ELLIPSIS_LIMIT / 2)
        ),
    }
}
