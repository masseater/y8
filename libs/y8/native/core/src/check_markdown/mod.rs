mod layout_fixes;
mod meaning;
mod parsed;
mod rule;
mod written;

pub use parsed::{
    CodeBlock, Heading, HeadingStyle, HtmlTag, InlineSpans, Item, List, ReferenceData, Row, Spans,
    Table, Usage,
};
pub use rule::{Context, Edit, Finding, Report, Rule, RuleMeta, ellipsify};
pub use written::Written;

use serde_json::Value;
use tracing::{debug_span, info_span};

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

pub struct Linter {
    rules: Vec<(&'static dyn Rule, Value)>,
}

impl Linter {
    #[must_use]
    pub const fn new(rules: Vec<(&'static dyn Rule, Value)>) -> Self {
        Self { rules }
    }

    fn check(&self, source: &Source, tree: &Tree) -> Vec<Diagnostic> {
        let cache = Cache::default();
        let mut found: Vec<(usize, Finding)> = Vec::new();
        for (index, (rule, options)) in self.rules.iter().enumerate() {
            let mut report = Report::default();
            let _rule = debug_span!("y8.rule", "y8.rule.id" = rule.meta().id()).entered();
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
