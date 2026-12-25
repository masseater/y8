use std::borrow::Cow;
use std::collections::HashMap;
use std::path::PathBuf;

use agnix_core::{
    Diagnostic, DiagnosticLevel, FileType, LintConfig, ValidatorRegistry, validate_content,
};
use tracing::info_span;
use vpa_lintframe::{Call, File, Finding, Fix, Meta};
use y8_core::Edit;

use crate::Found;

const COMMON_TYPES: [FileType; 3] = [
    FileType::ClaudeMd,
    FileType::GenericMarkdown,
    FileType::Skill,
];

pub fn knows(name: &str) -> bool {
    agnix_rules::RULES_DATA.iter().any(|(id, _)| *id == name)
}

pub fn described() -> Vec<Meta> {
    agnix_rules::RULES_DATA
        .iter()
        .map(|&(id, name)| Meta {
            name: Cow::Borrowed(id),
            description: Cow::Borrowed(name),
            reads_other_files: true,
        })
        .collect()
}

fn registry_for(asked: &HashMap<String, usize>) -> ValidatorRegistry {
    let mut registry = ValidatorRegistry::with_defaults();
    let idle: Vec<&'static str> = COMMON_TYPES
        .iter()
        .flat_map(|&file_type| registry.validators_for(file_type))
        .map(|validator| validator.metadata())
        .filter(|metadata| {
            !metadata.rule_ids.is_empty()
                && !metadata.rule_ids.iter().any(|id| asked.contains_key(*id))
        })
        .map(|metadata| metadata.name)
        .collect();
    for name in idle {
        registry.disable_validator(name);
    }
    registry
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

fn message_of(diagnostic: Diagnostic) -> String {
    match diagnostic.suggestion {
        Some(suggestion) => format!("{} ({suggestion})", diagnostic.message),
        None => diagnostic.message,
    }
}

struct Checker {
    root: PathBuf,
    config: LintConfig,
    registry: ValidatorRegistry,
}

pub struct Agents {
    asked: HashMap<String, usize>,
    checker: Option<Checker>,
}

impl Agents {
    pub fn new(calls: &[Call], root: &str) -> Result<Self, String> {
        let asked: HashMap<String, usize> = calls
            .iter()
            .enumerate()
            .filter(|(_, call)| knows(&call.name))
            .map(|(place, call)| (call.name.clone(), place))
            .collect();
        if asked.is_empty() {
            return Ok(Self {
                asked,
                checker: None,
            });
        }
        let root = PathBuf::from(root);
        let config = LintConfig::builder()
            .root_dir(root.clone())
            .build_lenient()
            .map_err(|error| format!("agnix: {error}"))?;
        let checker = Some(Checker {
            root,
            config,
            registry: registry_for(&asked),
        });
        Ok(Self { asked, checker })
    }

    pub fn check(&self, file: &File, fix: &dyn Fn(&Edit) -> Fix) -> Vec<Found> {
        let Some(checker) = &self.checker else {
            return Vec::new();
        };
        let _span = info_span!("y8.agnix", "code.file.path" = file.path.as_str()).entered();
        let text = file.text.strip_prefix('\u{feff}').unwrap_or(&file.text);
        let path = checker.root.join(&file.path);
        validate_content(&path, text, &checker.config, &checker.registry)
            .into_iter()
            .filter(|diagnostic| diagnostic.level == DiagnosticLevel::Error)
            .filter_map(|diagnostic| {
                Some(Found {
                    call: *self.asked.get(&diagnostic.rule)?,
                    finding: Finding {
                        file: file.path.clone(),
                        line: u32::try_from(diagnostic.line.max(1)).ok(),
                        column: u32::try_from(diagnostic.column.max(1)).ok(),
                        length: None,
                        fix: certain_fix(&diagnostic.fixes).as_ref().map(fix),
                        message: message_of(diagnostic),
                    },
                })
            })
            .collect()
    }
}
