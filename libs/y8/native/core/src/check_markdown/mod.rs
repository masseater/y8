mod config;
mod directives;
pub mod parsed;
mod ranges;
mod rule;

pub use config::Severity;
pub use rule::{Context, Edit, Finding, Report, Rule, RuleMeta, ellipsify};

use std::collections::HashSet;

use rayon::prelude::*;
use serde::Serialize;
use serde_json::{Map, Value};
use tracing::info_span;

use crate::source::Source;
use crate::transfer;
use crate::tree::Tree;
use config::Names;
use rule::Cache;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub line: usize,
    pub rule_names: Vec<&'static str>,
    pub description: &'static str,
    pub detail: Option<String>,
    pub context: Option<String>,
    pub range: Option<(usize, usize)>,
    pub severity: Severity,
    #[serde(skip)]
    pub fix: Option<Edit>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileResult {
    pub path: String,
    pub diagnostics: Vec<Diagnostic>,
    #[serde(skip)]
    pub transfer: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Transfer {
    Nothing,
    Text,
    TextAndTree,
}

pub struct Linter {
    rules: Vec<&'static dyn Rule>,
    names: Names,
    config: Map<String, Value>,
    inline: bool,
    report_unused: bool,
}

pub struct Input {
    pub path: String,
    pub text: String,
}

pub struct External {
    pub rule: String,
    pub line: usize,
    pub column: Option<usize>,
}

pub struct Finished {
    pub suppressed: Vec<bool>,
    pub unused: Vec<Diagnostic>,
}

struct Checked {
    diagnostics: Vec<(usize, Diagnostic)>,
}

impl Linter {
    #[must_use]
    pub fn new(rules: Vec<&'static dyn Rule>, config: Map<String, Value>, inline: bool) -> Self {
        let names = Names::new(&rules);
        Self {
            rules,
            names,
            config,
            inline,
            report_unused: false,
        }
    }

    #[must_use]
    pub const fn reporting_unused_directives(mut self, report: bool) -> Self {
        self.report_unused = report;
        self
    }

    fn check(&self, source: &Source, tree: &Tree) -> Checked {
        let plan = config::plan(
            source,
            &self.names,
            self.rules.len(),
            &self.config,
            self.inline,
        );
        let cache = Cache::default();
        let mut diagnostics = Vec::new();
        for (index, rule) in self.rules.iter().enumerate() {
            if !plan.used(index) {
                continue;
            }
            let meta = rule.meta();
            let setting = &plan.settings[index];
            let mut report = Report::default();
            let _rule = info_span!("y8.rule", "y8.rule.id" = meta.id()).entered();
            let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                rule.check(
                    &Context {
                        source,
                        tree,
                        options: &setting.options,
                        cache: &cache,
                    },
                    &mut report,
                );
            }));
            if outcome.is_err() {
                report.findings.clear();
                report
                    .add(source.body_line)
                    .detail("This rule threw an exception");
            }
            for finding in report.findings {
                if !plan.enabled(index, finding.line) {
                    continue;
                }
                diagnostics.push((
                    index,
                    Diagnostic {
                        line: finding.line + 1,
                        rule_names: meta.names.to_vec(),
                        description: meta.description,
                        detail: finding.detail,
                        context: finding.context.filter(|c| !c.is_empty()),
                        range: finding.range,
                        severity: setting.severity,
                        fix: finding.fix,
                    },
                ));
            }
        }
        diagnostics.sort_by_key(|(_, d)| d.line);
        Checked { diagnostics }
    }

    #[must_use]
    pub fn finish(&self, raw: &str, findings: &[External]) -> Finished {
        let source = Source::new(raw);
        let ranges = config::ranges_of(&source, self.inline);
        let mut used: HashSet<(usize, usize)> = HashSet::new();
        let suppressed = findings
            .iter()
            .map(|finding| {
                let Some(line) = finding
                    .line
                    .checked_sub(1)
                    .filter(|&l| l < source.line_count())
                else {
                    return false;
                };
                let offset = ranges::offset_of(&source, line, finding.column);
                let covering = ranges.covering_named(&finding.rule, offset);
                used.extend(covering.iter().copied());
                !covering.is_empty()
            })
            .collect();
        let unused = if self.report_unused {
            unused_directives(&ranges, &used)
        } else {
            Vec::new()
        };
        Finished { suppressed, unused }
    }

    #[must_use]
    pub fn lint(&self, path: &str, raw: &str, transfer: Transfer) -> FileResult {
        let _file = info_span!("y8.file", "code.file.path" = path).entered();
        let source = info_span!("y8.read_source").in_scope(|| Source::new(raw));
        let tree = info_span!("y8.parse").in_scope(|| Tree::parse(&source.text, source.body_start));
        let checked = if self.rules.is_empty() {
            Checked {
                diagnostics: Vec::new(),
            }
        } else {
            self.check(&source, &tree)
        };
        FileResult {
            path: path.to_owned(),
            diagnostics: checked
                .diagnostics
                .into_iter()
                .map(|(_, diagnostic)| diagnostic)
                .collect(),
            transfer: match transfer {
                Transfer::Nothing => None,
                Transfer::Text => Some(transfer::encode(None, &source.text, &source.line_starts)),
                Transfer::TextAndTree => {
                    Some(info_span!("y8.encode_tree").in_scope(|| {
                        transfer::encode(Some(&tree), &source.text, &source.line_starts)
                    }))
                }
            },
        }
    }

    #[must_use]
    pub fn lint_all(&self, inputs: &[Input], transfer: Transfer) -> Vec<FileResult> {
        let parent = tracing::Span::current();
        inputs
            .par_iter()
            .map(|input| {
                let _guard = parent.enter();
                self.lint(&input.path, &input.text, transfer)
            })
            .collect()
    }
}

fn unused_directives(ranges: &ranges::Ranges, used: &HashSet<(usize, usize)>) -> Vec<Diagnostic> {
    let meta = &ranges::UNUSED_DIRECTIVE;
    ranges
        .owners
        .iter()
        .enumerate()
        .flat_map(|(owner_index, owner)| {
            owner
                .names
                .iter()
                .enumerate()
                .filter(move |(name_index, _)| !used.contains(&(owner_index, *name_index)))
                .map(move |(_, name)| {
                    let subject = if name.text.is_empty() {
                        "all rules"
                    } else {
                        &name.text
                    };
                    Diagnostic {
                        line: owner.line + 1,
                        rule_names: meta.names.to_vec(),
                        description: meta.description,
                        detail: Some(format!(
                            "{subject} reports nothing in the range of this comment"
                        )),
                        context: None,
                        range: Some((owner.column, owner.length)),
                        severity: Severity::Error,
                        fix: None,
                    }
                })
        })
        .collect()
}
