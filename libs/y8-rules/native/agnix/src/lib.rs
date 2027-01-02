use std::borrow::Cow;
use std::collections::HashMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use agnix_core::{
    Diagnostic, FileType, LintConfig, ValidatorRegistry, normalize_line_endings, validate_content,
};
use tracing::info_span;
use vpa_lintframe::{Call, File, Finding, Meta, NoOptions, Options};

static RULES: LazyLock<Vec<&'static str>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("rule-ids.json")).expect("rule-ids.json lists rule ids")
});

const COMMON_TYPES: [FileType; 3] = [
    FileType::ClaudeMd,
    FileType::GenericMarkdown,
    FileType::Skill,
];

const MARK: char = '\u{feff}';

const LINE_ENDS: [char; 3] = ['\n', '\u{b}', '\u{c}'];

fn knows(name: &str) -> bool {
    RULES.contains(&name)
}

#[must_use]
pub fn described() -> Vec<Meta> {
    agnix_rules::RULES_DATA
        .iter()
        .filter(|(id, _)| knows(id))
        .map(|&(id, name)| Meta {
            name: Cow::Borrowed(id),
            description: Cow::Borrowed(name),
            reads_other_files: true,
            extensions: &[],
            options: Options::of::<NoOptions>(),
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

fn message_of(diagnostic: Diagnostic) -> String {
    match diagnostic.suggestion {
        Some(suggestion) => format!("{} ({suggestion})", diagnostic.message),
        None => diagnostic.message,
    }
}

struct Place {
    file: String,
    line: usize,
    column: usize,
}

fn text_before<'text>(text: &'text str, diagnostic: &Diagnostic) -> &'text str {
    let line_start: usize = text
        .split_inclusive(LINE_ENDS)
        .take(diagnostic.line.saturating_sub(1))
        .map(str::len)
        .sum();
    let counted = match text.strip_prefix(MARK) {
        Some(unmarked) if line_start == 0 => unmarked,
        _ => &text[line_start..],
    };
    let after = counted
        .char_indices()
        .nth(diagnostic.column.saturating_sub(1))
        .map_or(0, |(place, _)| counted.len() - place);
    &text[..text.len() - after]
}

fn place_after(file: String, before: &str) -> Place {
    let start = before.rfind('\n').map_or(0, |end| end + 1);
    Place {
        file,
        line: before.matches('\n').count() + 1,
        column: before[start..].encode_utf16().count() + 1,
    }
}

struct Checker {
    root: PathBuf,
    config: LintConfig,
    registry: ValidatorRegistry,
}

impl Checker {
    fn name_of(&self, file: &Path) -> String {
        let parts: Vec<Cow<'_, str>> = file
            .strip_prefix(&self.root)
            .unwrap_or(file)
            .iter()
            .map(OsStr::to_string_lossy)
            .collect();
        parts.join("/")
    }

    fn place_of(&self, file: &File, text: &str, diagnostic: &Diagnostic) -> Result<Place, String> {
        let path = self.root.join(&file.path);
        let real = path.canonicalize();
        if diagnostic.file == path || real.is_ok_and(|real| diagnostic.file == real) {
            return Ok(place_after(
                file.path.clone(),
                text_before(text, diagnostic),
            ));
        }
        let name = self.name_of(&diagnostic.file);
        let imported = std::fs::read_to_string(&diagnostic.file)
            .map_err(|error| format!("agnix: {name}: {error}"))?;
        let imported = normalize_line_endings(&imported);
        let before = text_before(&imported, diagnostic);
        Ok(place_after(
            name,
            before.strip_prefix(MARK).unwrap_or(before),
        ))
    }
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
        let root = Path::new(root)
            .canonicalize()
            .map_err(|error| format!("agnix: {root}: {error}"))?;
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

    pub fn check(&self, file: &File) -> Result<Vec<(usize, Finding)>, String> {
        let Some(checker) = &self.checker else {
            return Ok(Vec::new());
        };
        let _span = info_span!("y8.agnix", "code.file.path" = file.path.as_str()).entered();
        let text = normalize_line_endings(file.text.strip_prefix(MARK).unwrap_or(&file.text));
        validate_content(
            &checker.root.join(&file.path),
            &text.replace(LINE_ENDS, "\n"),
            &checker.config,
            &checker.registry,
        )
        .into_iter()
        .filter_map(|diagnostic| Some((*self.asked.get(&diagnostic.rule)?, diagnostic)))
        .map(|(call, diagnostic)| {
            let place = checker.place_of(file, &text, &diagnostic)?;
            Ok((
                call,
                Finding {
                    file: place.file,
                    line: u32::try_from(place.line).ok(),
                    column: u32::try_from(place.column).ok(),
                    message: message_of(diagnostic),
                    ..Finding::default()
                },
            ))
        })
        .collect()
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use serde_json::json;
    use vpa_lintframe::{Call, File};

    use super::{Agents, RULES, described};

    fn asked(names: &[&str], root: &str) -> Agents {
        let calls: Vec<Call> = names
            .iter()
            .map(|name| Call {
                name: (*name).to_owned(),
                options: json!({}),
            })
            .collect();
        Agents::new(&calls, root).expect("the root is there")
    }

    fn said(agents: &Agents, path: &str, text: &str) -> Vec<String> {
        let file: File = serde_json::from_value(json!({ "path": path, "text": text }))
            .expect("the file decodes");
        let found = agents.check(&file).expect("the rules run");
        let mut said: Vec<String> = found
            .into_iter()
            .map(|(call, finding)| {
                let line = finding.line.expect("a finding has a line");
                let column = finding.column.expect("a finding has a column");
                format!(
                    "{call} {}:{line}:{column} {}",
                    finding.file, finding.message
                )
            })
            .collect();
        said.sort();
        said
    }

    #[test]
    fn a_finding_stands_at_its_place_in_the_file() {
        let agents = asked(
            &["CC-SK-008", "CC-SK-035", "REF-001"],
            env!("CARGO_MANIFEST_DIR"),
        );
        assert_eq!(
            said(&agents, "AGENTS.md", "# A\n\nRead @missing.md\n"),
            [format!(
                "2 AGENTS.md:3:6 Import target not found: @missing.md (Check that the file exists: {}/missing.md)",
                env!("CARGO_MANIFEST_DIR")
            )]
        );
        let skill = said(
            &agents,
            "skills/a/SKILL.md",
            "---\nname: a\nallowed-tools: None\n---\n\n# A\n#B\n\n```md\n!`date`\n```\n",
        );
        let starts = [
            "0 skills/a/SKILL.md:3:1 Unknown tool 'None'.",
            "1 skills/a/SKILL.md:10:1 Injected command in '!`date`'",
        ];
        assert_eq!(skill.len(), starts.len(), "{skill:?}");
        for (one, start) in skill.iter().zip(starts) {
            assert!(one.starts_with(start), "{one}");
        }
    }

    #[test]
    fn a_finding_in_an_imported_file_stands_at_its_place_there() {
        let root = std::env::temp_dir().join(format!("y8-agnix-{}", std::process::id()));
        std::fs::create_dir_all(root.join("docs")).expect("the directory is made");
        std::fs::write(
            root.join("docs/more.md"),
            "\u{feff}a @one.md\n\n日本 @two.md\n",
        )
        .expect("the file is written");
        let real = root.canonicalize().expect("the directory is there");
        let agents = asked(&["REF-001"], root.to_str().expect("the path is text"));
        let said = said(&agents, "CLAUDE.md", "See @docs/more.md\n");
        std::fs::remove_dir_all(&root).expect("the directory is removed");
        let missing = |place: &str, name: &str| {
            let target = real.join("docs").join(name);
            format!(
                "0 docs/more.md:{place} Import target not found: @{name} (Check that the file exists: {})",
                target.display()
            )
        };
        assert_eq!(said, [missing("1:3", "one.md"), missing("3:4", "two.md")]);
    }

    #[test]
    fn only_the_listed_rules_are_described() {
        let mut names: Vec<_> = described().into_iter().map(|rule| rule.name).collect();
        let mut listed = RULES.clone();
        names.sort();
        listed.sort_unstable();
        assert_eq!(names, listed);
    }

    #[test]
    fn agnix_has_only_the_rules_compared_with_agent_md_rules() {
        let compared: Vec<&str> =
            serde_json::from_str(include_str!("../tests/fixtures/agnix-ids.json"))
                .expect("the ids decode");
        let now: BTreeMap<&str, &str> = agnix_rules::RULES_DATA.iter().copied().collect();
        let added: Vec<_> = now
            .iter()
            .filter(|(id, _)| !compared.contains(id))
            .collect();
        let removed: Vec<_> = compared
            .iter()
            .filter(|id| !now.contains_key(*id))
            .collect();
        assert!(
            added.is_empty() && removed.is_empty(),
            "added {added:?}, removed {removed:?}"
        );
    }
}
