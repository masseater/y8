mod config;
mod directives;
mod layout_fixes;
mod meaning;
pub mod parsed;
mod rule;
mod written;

pub use config::Severity;
pub use rule::{Context, Edit, Finding, Report, Rule, RuleMeta, ellipsify};
pub use written::Written;

use serde_json::{Map, Value};
use tracing::info_span;

use crate::source::Source;
use crate::tree::Tree;
use config::Names;
use layout_fixes::keep_the_meaning;
use rule::Cache;

#[derive(Debug, Clone)]
pub struct Diagnostic {
    pub line: usize,
    pub rule: usize,
    pub rule_names: &'static [&'static str],
    pub description: &'static str,
    pub detail: Option<String>,
    pub context: Option<String>,
    pub range: Option<(usize, usize)>,
    pub severity: Severity,
    pub fix: Option<Edit>,
}

pub struct Linter {
    rules: Vec<&'static dyn Rule>,
    names: Names,
    config: Map<String, Value>,
    inline: bool,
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
        }
    }

    fn check(&self, source: &Source, tree: &Tree) -> Vec<Diagnostic> {
        let plan = config::plan(
            source,
            &self.names,
            self.rules.len(),
            &self.config,
            self.inline,
        );
        let cache = Cache::default();
        let mut found: Vec<(usize, Finding)> = Vec::new();
        for (index, rule) in self.rules.iter().enumerate() {
            if !plan.used(index) {
                continue;
            }
            let mut report = Report::default();
            let _rule = info_span!("y8.rule", "y8.rule.id" = rule.meta().id()).entered();
            let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                rule.check(
                    &Context {
                        source,
                        tree,
                        options: &plan.settings[index].options,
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
            let findings = report.findings.into_iter();
            found.extend(
                findings
                    .filter(|finding| plan.enabled(index, finding.line))
                    .map(|finding| (index, finding)),
            );
        }
        found.sort_by_key(|(_, finding)| finding.line);
        info_span!("y8.check_fixes").in_scope(|| {
            keep_the_meaning(source, tree, found.iter_mut().map(|(_, finding)| finding));
        });
        found
            .into_iter()
            .map(|(index, finding)| {
                let meta = self.rules[index].meta();
                Diagnostic {
                    line: finding.line + 1,
                    rule: index,
                    rule_names: meta.names,
                    description: meta.description,
                    detail: finding.detail,
                    context: finding.context.filter(|c| !c.is_empty()),
                    range: finding.range,
                    severity: plan.settings[index].severity,
                    fix: finding.fix,
                }
            })
            .collect()
    }

    #[must_use]
    pub fn lint(&self, path: &str, raw: &str) -> Vec<Diagnostic> {
        let _file = info_span!("y8.file", "code.file.path" = path).entered();
        let source = info_span!("y8.read_source").in_scope(|| Source::new(raw));
        let tree = info_span!("y8.parse").in_scope(|| Tree::parse(&source.text, source.body_start));
        self.check(&source, &tree)
    }
}
