mod cache;
mod config;
#[cfg(test)]
mod conformance;
mod directives;
mod parsed;
mod ranges;
mod rule;
mod rules;

pub use cache::ResultCache;
pub use config::Severity;
pub use rule::{Rule, RuleMeta};
pub use rules::builtin as builtin_rules;

use std::collections::HashSet;

use rayon::prelude::*;
use serde::Serialize;
use serde_json::{Map, Value};
use tracing::info_span;

use crate::source::Source;
use crate::transfer;
use crate::tree::Tree;
use config::Names;
use rule::{Cache, Context, Report};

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
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileResult {
    pub path: String,
    pub diagnostics: Vec<Diagnostic>,
    pub directive_use: Option<Vec<(usize, usize)>>,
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
    cache: Option<ResultCache>,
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
    used: Option<Vec<(usize, usize)>>,
}

impl Linter {
    #[must_use]
    pub fn new(config: Map<String, Value>, inline: bool) -> Self {
        let rules = rules::builtin();
        let names = Names::new(&rules);
        Self {
            rules,
            names,
            config,
            inline,
            report_unused: false,
            cache: None,
        }
    }

    #[must_use]
    pub fn reporting_unused_directives(mut self, report: bool) -> Self {
        self.report_unused = report;
        self
    }

    #[must_use]
    pub fn with_cache(mut self, directory: &std::path::Path) -> Self {
        self.cache = Some(ResultCache::new(directory, &self.config, self.inline));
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
        let mut used: HashSet<(usize, usize)> = HashSet::new();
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
                if !plan.ranges.is_empty() {
                    let column = finding.range.map(|(column, _)| column);
                    let offset = ranges::offset_of(source, finding.line, column);
                    let covering = plan.ranges.covering(index, offset);
                    if !covering.is_empty() {
                        used.extend(covering);
                        continue;
                    }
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
                    },
                ));
            }
        }
        diagnostics.sort_by_key(|(_, d)| d.line);
        let used = (!plan.ranges.owners.is_empty()).then(|| {
            let mut pairs: Vec<(usize, usize)> = used.into_iter().collect();
            pairs.sort_unstable();
            pairs
        });
        Checked { diagnostics, used }
    }

    #[must_use]
    pub fn finish(&self, raw: &str, used: &[(usize, usize)], findings: &[External]) -> Finished {
        let source = Source::new(raw);
        let ranges = config::ranges_of(&source, &self.names, self.rules.len(), self.inline);
        let mut used: HashSet<(usize, usize)> = used.iter().copied().collect();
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
        let cached = self.cache.as_ref().and_then(|cache| {
            info_span!("y8.cache.load").in_scope(|| cache.load(path, raw, &self.rules))
        });
        if transfer == Transfer::Nothing
            && let Some((diagnostics, used)) = cached
        {
            return FileResult {
                path: path.to_owned(),
                diagnostics,
                directive_use: used,
                transfer: None,
            };
        }
        let source = info_span!("y8.read_source").in_scope(|| Source::new(raw));
        let tree = info_span!("y8.parse").in_scope(|| Tree::parse(&source.text, source.body_start));
        let (diagnostics, used) = if let Some(hit) = cached {
            hit
        } else {
            let checked = self.check(&source, &tree);
            if let Some(cache) = &self.cache {
                info_span!("y8.cache.store").in_scope(|| {
                    cache.store(path, raw, &checked.diagnostics, checked.used.as_deref());
                });
            }
            (
                checked
                    .diagnostics
                    .into_iter()
                    .map(|(_, diagnostic)| diagnostic)
                    .collect(),
                checked.used,
            )
        };
        FileResult {
            path: path.to_owned(),
            diagnostics,
            directive_use: used,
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
                    }
                })
        })
        .collect()
}
