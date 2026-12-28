use regex_syntax::hir::{Class, HirKind};
use serde_json::Value;
use y8_core::Options;

#[derive(Default)]
pub struct Plan {
    pub calls: Vec<u32>,
    pub names: Vec<u8>,
    pub indexes: Vec<usize>,
}

pub fn ranges(pattern: &str) -> Vec<u32> {
    let parsed = regex_syntax::parse(pattern).expect("the class is a valid pattern");
    let HirKind::Class(Class::Unicode(class)) = parsed.kind() else {
        return Vec::new();
    };
    class
        .ranges()
        .iter()
        .flat_map(|range| [u32::from(range.start()), u32::from(range.end())])
        .collect()
}

fn number(value: u64) -> Option<u32> {
    u32::try_from(value).ok()
}

fn lines_around(value: Option<&Value>) -> Option<Vec<u32>> {
    let single = |value: &Value| value.as_i64().unwrap_or(1);
    (0..6)
        .map(|level| match value {
            Some(Value::Array(items)) => items.get(level).map_or(1, single),
            Some(value @ Value::Number(_)) => single(value),
            Some(Value::Bool(value)) => i64::from(*value),
            _ => 1,
        })
        .map(|count| u32::try_from(count.max(-1) + 1).ok())
        .collect()
}

impl Plan {
    fn text(&mut self, value: &str) -> Option<[u32; 2]> {
        let start = u32::try_from(self.names.len()).ok()?;
        self.names.extend_from_slice(value.as_bytes());
        Some([start, u32::try_from(value.len()).ok()?])
    }

    fn list(&mut self, values: &[String]) -> Option<Vec<u32>> {
        let mut words = vec![u32::try_from(values.len()).ok()?];
        for value in values {
            words.extend(self.text(value)?);
        }
        Some(words)
    }

    fn words(&mut self, id: &str, options: Options<'_>) -> Option<Vec<u32>> {
        let flag = |key: &str| u32::from(options.flag(key, false));
        let titled = options.get("front_matter_title").is_none();
        Some(match id {
            "MD001" if titled => Vec::new(),
            "MD009" => vec![
                number(options.number("br_spaces", 2))?,
                flag("code_blocks"),
                flag("list_item_empty_lines"),
                flag("strict"),
            ],
            "MD012" => vec![number(options.number("maximum", 1))?],
            "MD022" => {
                let mut words = vec![flag("include_front_matter")];
                words.extend(lines_around(options.get("lines_above"))?);
                words.extend(lines_around(options.get("lines_below"))?);
                words
            }
            "MD025" if titled => vec![number(options.number("level", 1))?],
            "MD041" if titled => vec![number(options.number("level", 1))?, flag("allow_preamble")],
            "MD051" if options.text("ignored_pattern", "").is_empty() => vec![flag("ignore_case")],
            "MD052" => {
                let ignored = options.texts("ignored_labels");
                let mut words = vec![flag("shortcut_syntax")];
                words.extend(self.list(&ignored.unwrap_or_else(|| vec!["x".to_owned()]))?);
                words
            }
            "MD053" => {
                let ignored = options.texts("ignored_definitions");
                self.list(&ignored.unwrap_or_else(|| vec!["//".to_owned()]))?
            }
            "MD055" => self.text(options.text("style", "consistent"))?.to_vec(),
            "MD011" | "MD018" | "MD020" | "MD037" | "MD047" | "MD056" | "MD058" => Vec::new(),
            _ => return None,
        })
    }

    pub fn add(&mut self, index: usize, id: &str, options: &Value) {
        let Some(words) = self.words(id, Options(options)) else {
            return;
        };
        let rule = id.trim_start_matches("MD").parse().expect("a rule number");
        self.calls
            .extend([self.indexes.len() as u32, rule, words.len() as u32]);
        self.calls.extend(words);
        self.indexes.push(index);
    }
}
