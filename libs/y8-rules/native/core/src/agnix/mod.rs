use std::cell::RefCell;
use std::collections::HashMap;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::rc::Rc;

use agnix_core::{DiagnosticLevel, LintConfig, ValidatorRegistry, validate_content};
use serde::Serialize;
use vpa_lintframe::{File, Finding, Fix, Input};
use y8_core::Edit;

use crate::{Described, Read};
use tracing::info_span;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentDiagnostic {
    pub line: usize,
    pub column: usize,
    pub rule: String,
    pub message: String,
    pub suggestion: Option<String>,
    pub level: AgentLevel,
    pub fix: Option<Edit>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AgentLevel {
    Error,
    Warning,
    Info,
}

pub struct AgentChecker {
    root: PathBuf,
    config: LintConfig,
    registry: ValidatorRegistry,
}

impl AgentChecker {
    #[must_use]
    pub fn new(root: PathBuf) -> Option<Self> {
        let mut builder = LintConfig::builder();
        builder.root_dir(root.clone());
        let config = builder.build_lenient().ok()?;
        Some(Self {
            root,
            config,
            registry: ValidatorRegistry::with_defaults(),
        })
    }

    #[must_use]
    pub fn check(&self, path: &str, text: &str) -> Vec<AgentDiagnostic> {
        let _span = info_span!("y8.agnix", "code.file.path" = path).entered();
        let absolute = self.root.join(Path::new(path));
        let text = text.strip_prefix('\u{feff}').unwrap_or(text);
        validate_content(&absolute, text, &self.config, &self.registry)
            .into_iter()
            .map(|diagnostic| AgentDiagnostic {
                fix: certain_fix(&diagnostic.fixes),
                line: diagnostic.line.max(1),
                column: diagnostic.column.max(1),
                rule: diagnostic.rule,
                message: diagnostic.message,
                suggestion: diagnostic.suggestion,
                level: match diagnostic.level {
                    DiagnosticLevel::Error => AgentLevel::Error,
                    DiagnosticLevel::Warning => AgentLevel::Warning,
                    DiagnosticLevel::Info => AgentLevel::Info,
                },
            })
            .collect()
    }
}

fn certain_fix(fixes: &[agnix_core::Fix]) -> Option<Edit> {
    match fixes {
        [fix] if fix.is_safe() && fix.depends_on.is_none() => Some(Edit {
            start: fix.start_byte,
            end: fix.end_byte,
            text: fix.replacement.clone(),
        }),
        _ => None,
    }
}

type Memo = HashMap<(String, u64), Rc<[AgentDiagnostic]>>;

thread_local! {
    static CHECKERS: RefCell<HashMap<String, Rc<AgentChecker>>> = RefCell::new(HashMap::new());
    static MEMO: RefCell<Memo> = RefCell::new(HashMap::new());
}

fn checker_for(root: &str) -> Option<Rc<AgentChecker>> {
    CHECKERS.with(|checkers| {
        let mut checkers = checkers.borrow_mut();
        if let Some(found) = checkers.get(root) {
            return Some(Rc::clone(found));
        }
        let made = Rc::new(AgentChecker::new(PathBuf::from(root))?);
        checkers.insert(root.to_owned(), Rc::clone(&made));
        Some(made)
    })
}

fn diagnostics_of(root: &str, file: &File) -> Rc<[AgentDiagnostic]> {
    let mut hasher = DefaultHasher::new();
    root.hash(&mut hasher);
    file.path.hash(&mut hasher);
    file.text.hash(&mut hasher);
    let key = (file.path.clone(), hasher.finish());
    if let Some(found) = MEMO.with(|memo| memo.borrow().get(&key).cloned()) {
        return found;
    }
    let found: Rc<[AgentDiagnostic]> = checker_for(root)
        .map_or_default(|checker| checker.check(&file.path, &file.text))
        .into();
    MEMO.with(|memo| memo.borrow_mut().insert(key, Rc::clone(&found)));
    found
}

pub fn described() -> Vec<Described> {
    agnix_rules::RULES_DATA
        .iter()
        .map(|(id, name)| Described {
            name: (*id).to_owned(),
            description: (*name).to_owned(),
            reads_other_files: *id == "REF-002",
        })
        .collect()
}

pub fn check(name: &str, input: &Input<Read>) -> Option<Vec<Finding>> {
    agnix_rules::RULES_DATA
        .iter()
        .any(|(id, _)| *id == name)
        .then(|| {
            input
                .files
                .iter()
                .flat_map(|file| {
                    diagnostics_of(&input.root, file)
                        .iter()
                        .filter(|diagnostic| {
                            diagnostic.rule == name && diagnostic.level == AgentLevel::Error
                        })
                        .map(|diagnostic| Finding {
                            file: file.path.clone(),
                            line: u32::try_from(diagnostic.line).ok(),
                            column: u32::try_from(diagnostic.column).ok(),
                            length: None,
                            message: match &diagnostic.suggestion {
                                Some(suggestion) => {
                                    format!("{} ({suggestion})", diagnostic.message)
                                }
                                None => diagnostic.message.clone(),
                            },
                            fix: diagnostic.fix.as_ref().map(|edit| {
                                let written = edit.in_raw(&file.text);
                                let text = file.text.strip_prefix('\u{feff}').unwrap_or(&file.text);
                                Fix::new(text, written.start..written.end, written.text)
                            }),
                        })
                        .collect::<Vec<_>>()
                })
                .collect()
        })
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::AgentChecker;

    fn broken_links(text: &str) -> Vec<String> {
        let checker = AgentChecker::new(PathBuf::from(env!("CARGO_MANIFEST_DIR")))
            .expect("the checker builds");
        checker
            .check("AGENTS.md", text)
            .into_iter()
            .filter(|diagnostic| diagnostic.rule == "REF-002")
            .map(|diagnostic| diagnostic.message)
            .collect()
    }

    #[test]
    fn a_link_to_a_missing_file_is_broken() {
        assert_eq!(broken_links("[a](missing.md)\n").len(), 1);
    }
}
