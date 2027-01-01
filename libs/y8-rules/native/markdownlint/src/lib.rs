mod facts;
mod finding;
mod linter;
mod meaning;
mod options;
mod rule;
mod rules;

#[cfg(test)]
mod apply_fixes;
#[cfg(test)]
mod conformance;

pub use linter::{Markdownlint, described};
