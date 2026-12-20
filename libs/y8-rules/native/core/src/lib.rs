mod agnix;
mod markdown;
mod rules;

#[cfg(test)]
mod conformance;

use serde::{Deserialize, Serialize};
use vpa_lintframe::{Finding, Input};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Read {
    #[serde(default = "inline_by_default")]
    pub inline_config: bool,
}

const fn inline_by_default() -> bool {
    true
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Described {
    pub name: String,
    pub description: String,
    pub reads_other_files: bool,
}

#[must_use]
pub fn described() -> Vec<Described> {
    let markdown = markdown::described();
    let agents = agnix::described();
    markdown.into_iter().chain(agents).collect()
}

pub fn run(name: &str, input: &[u8], options: &str) -> Result<Vec<Finding>, String> {
    let input: Input<Read> = serde_json::from_slice(input)
        .map_err(|error| format!("{name} could not read its input: {error}"))?;
    let options: serde_json::Value = serde_json::from_str(options)
        .map_err(|error| format!("{name} could not read its options: {error}"))?;
    if let Some(found) = markdown::check(name, &input, &options) {
        return Ok(found);
    }
    if let Some(found) = agnix::check(name, &input) {
        return Ok(found);
    }
    Err(format!("no rule {name}"))
}
