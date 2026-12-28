#[cfg(target_os = "linux")]
mod linked;
mod plan;

use serde_json::Value;
use y8_core::{Finding, Rule, Source, Tree};

use plan::{Plan, ranges};

pub struct BloodRules {
    plan: Plan,
    letters: Vec<u32>,
    digits: Vec<u32>,
    rules: usize,
}

#[derive(Debug)]
pub enum Outcome {
    Answered(Vec<Option<Vec<Finding>>>),
    Refused,
    Trapped(String),
}

impl BloodRules {
    #[must_use]
    pub fn new(rules: &[(&'static dyn Rule, Value)]) -> Self {
        let mut plan = Plan::default();
        for (index, (rule, options)) in rules.iter().enumerate() {
            plan.add(index, rule.meta().id(), options);
        }
        Self {
            plan,
            letters: ranges(r"[\p{L}\p{M}\p{N}\p{Pc}]"),
            digits: ranges(r"\d"),
            rules: rules.len(),
        }
    }

    #[cfg(target_os = "linux")]
    #[must_use]
    pub fn check(&self, source: &Source, tree: &Tree) -> Outcome {
        if self.plan.indexes.is_empty() {
            return Outcome::Refused;
        }
        linked::check(self, source, tree)
    }

    #[cfg(not(target_os = "linux"))]
    #[must_use]
    pub fn check(&self, _source: &Source, _tree: &Tree) -> Outcome {
        Outcome::Refused
    }

    #[must_use]
    pub fn findings(&self, source: &Source, tree: &Tree) -> Vec<Option<Vec<Finding>>> {
        match self.check(source, tree) {
            Outcome::Answered(findings) => findings,
            Outcome::Refused => Vec::new(),
            Outcome::Trapped(message) => {
                tracing::error!("y8.blood.trap" = message);
                Vec::new()
            }
        }
    }
}
