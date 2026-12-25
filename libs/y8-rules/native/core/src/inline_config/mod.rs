mod config;
mod directives;

pub use config::Severity;

use serde_json::{Map, Value};
use y8_core::{Diagnostic, Linter, Rule, Source};

use directives::Names;

pub struct InlineLinter {
    rules: Vec<&'static dyn Rule>,
    names: Names,
    config: Map<String, Value>,
    inline: bool,
}

impl InlineLinter {
    pub fn new(rules: Vec<&'static dyn Rule>, config: Map<String, Value>, inline: bool) -> Self {
        let names = Names::new(&rules);
        Self {
            rules,
            names,
            config,
            inline,
        }
    }

    pub fn lint(&self, path: &str, raw: &str) -> Vec<(Diagnostic, Severity)> {
        let plan = config::plan(
            &Source::new(raw),
            &self.names,
            self.rules.len(),
            &self.config,
            self.inline,
        );
        let used: Vec<usize> = (0..self.rules.len())
            .filter(|&rule| plan.used(rule))
            .collect();
        let rules = used
            .iter()
            .map(|&rule| (self.rules[rule], plan.settings[rule].options.clone()))
            .collect();
        Linter::new(rules)
            .lint(path, raw)
            .into_iter()
            .map(|diagnostic| (used[diagnostic.rule], diagnostic))
            .filter(|(rule, diagnostic)| plan.enabled(*rule, diagnostic.line - 1))
            .map(|(rule, diagnostic)| (diagnostic, plan.settings[rule].severity))
            .collect()
    }
}
