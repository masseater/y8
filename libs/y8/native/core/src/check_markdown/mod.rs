mod layout_fixes;
mod meaning;
mod parsed;
mod rule;
mod written;

pub use parsed::{
    CodeBlock, Heading, HeadingStyle, Item, List, Piece, ReferenceData, Row, Table, Usage,
};
pub use rule::{Context, Edit, Finding, Options, Report, Rule, RuleMeta, ellipsify};
pub use written::Written;

use serde_json::Value;
use tracing::info_span;

use crate::source::Source;
use crate::tree::Tree;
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
    pub fix: Option<Edit>,
}

type Ahead = Box<dyn Fn(&Source, &Tree) -> Vec<Option<Vec<Finding>>> + Send + Sync>;

pub struct Linter {
    rules: Vec<(&'static dyn Rule, Value)>,
    ahead: Option<Ahead>,
}

impl Linter {
    #[must_use]
    pub const fn new(rules: Vec<(&'static dyn Rule, Value)>) -> Self {
        Self { rules, ahead: None }
    }

    #[must_use]
    pub fn with_findings_ahead(mut self, ahead: Ahead) -> Self {
        self.ahead = Some(ahead);
        self
    }

    fn check(&self, source: &Source, tree: &Tree) -> Vec<Diagnostic> {
        let cache = Cache::default();
        let mut found: Vec<(usize, Finding)> = Vec::new();
        let mut ready = info_span!("y8.rules_ahead").in_scope(|| {
            self.ahead
                .as_ref()
                .map_or_else(Vec::new, |ahead| ahead(source, tree))
        });
        for (index, (rule, options)) in self.rules.iter().enumerate() {
            if let Some(findings) = ready.get_mut(index).and_then(Option::take) {
                found.extend(findings.into_iter().map(|finding| (index, finding)));
                continue;
            }
            let mut report = Report::default();
            let _rule = info_span!("y8.rule", "y8.rule.id" = rule.meta().id()).entered();
            let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                rule.check(
                    &Context {
                        source,
                        tree,
                        options,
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
            found.extend(report.findings.into_iter().map(|finding| (index, finding)));
        }
        found.sort_by_key(|(_, finding)| finding.line);
        info_span!("y8.check_fixes").in_scope(|| {
            keep_the_meaning(source, tree, found.iter_mut().map(|(_, finding)| finding));
        });
        found
            .into_iter()
            .map(|(index, finding)| {
                let meta = self.rules[index].0.meta();
                Diagnostic {
                    line: finding.line + 1,
                    rule: index,
                    rule_names: meta.names,
                    description: meta.description,
                    detail: finding.detail,
                    context: finding.context.filter(|c| !c.is_empty()),
                    range: finding.range,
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
