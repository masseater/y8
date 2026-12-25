mod agnix;
mod markdown;
mod rules;

#[cfg(test)]
mod conformance;
#[cfg(test)]
mod fixing;

use rayon::prelude::*;
use serde::Deserialize;
use vpa_lintframe::{Call, File, Finding, Fix, Input, Meta};
use y8_core::{Edit, Written};

use agnix::Agents;
use markdown::Markdown;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Read {
    #[serde(default = "inline_by_default")]
    pub inline_config: bool,
}

const fn inline_by_default() -> bool {
    true
}

#[must_use]
pub fn described() -> Vec<Meta> {
    let markdown = markdown::described();
    let agents = agnix::described();
    markdown.into_iter().chain(agents).collect()
}

struct Found {
    call: usize,
    finding: Finding,
}

fn fixes_in(file: &File) -> impl Fn(&Edit) -> Fix {
    let written = Written::new(&file.text);
    move |edit| {
        let edit = written.edit(edit);
        file.fix(edit.start..edit.end, edit.text)
    }
}

pub fn run(input: &Input<Read>, calls: &[Call]) -> Result<Vec<Vec<Finding>>, String> {
    let markdown = Markdown::new(calls, input.read.inline_config);
    let agents = Agents::new(calls, &input.root)?;
    if let Some(unknown) = calls
        .iter()
        .find(|call| !markdown.knows(&call.name) && !agnix::knows(&call.name))
    {
        return Err(format!("no rule {}", unknown.name));
    }
    let check = |file: &File| {
        let fix = fixes_in(file);
        let mut found = markdown.check(file, &fix);
        found.append(&mut agents.check(file, &fix));
        found
    };
    let per_file: Vec<Vec<Found>> = input.files.par_iter().map(check).collect();
    let mut findings: Vec<Vec<Finding>> = calls.iter().map(|_| Vec::new()).collect();
    for Found { call, finding } in per_file.into_iter().flatten() {
        findings[call].push(finding);
    }
    Ok(findings)
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use vpa_lintframe::{Call, Input};

    use super::{Read, described, run};

    fn call(name: &str) -> Call {
        Call {
            name: name.to_owned(),
            options: json!({}),
        }
    }

    fn agent_documents() -> Input<Read> {
        serde_json::from_value(json!({
            "root": env!("CARGO_MANIFEST_DIR"),
            "files": [
                { "path": "AGENTS.md", "text": "# A\n\n[a](missing.md) and @missing.md\n\n<example>\n" },
                { "path": "skills/Bad_Name/SKILL.md", "text": "---\nname: Bad_Name\n---\n\n# A\n#B\n\n[a](missing.md)\n" },
                { "path": "a.md", "text": "\u{feff}# A\r\n\r\n- a\r\n* b\r\n\r\n<example>\r\n" },
            ],
            "read": {},
        }))
        .expect("the input decodes")
    }

    #[test]
    fn a_rule_finds_the_same_alone_and_among_all_rules() {
        let input = agent_documents();
        let all: Vec<Call> = described().iter().map(|rule| call(&rule.name)).collect();
        let together = run(&input, &all).expect("every rule runs");
        let mut reporting = 0;
        for (rule, together) in all.iter().zip(&together) {
            let alone = run(&input, &[call(&rule.name)]).expect("the rule runs");
            assert_eq!(json!(alone), json!([together]), "{}", rule.name);
            reporting += usize::from(!together.is_empty());
        }
        assert!(reporting > 5, "only {reporting} rules reported");
    }

    #[test]
    fn a_link_to_a_missing_file_is_broken() {
        let found = run(&agent_documents(), &[call("REF-002")]).expect("the rule runs");
        let places: Vec<(&str, Option<u32>)> = found
            .iter()
            .flatten()
            .map(|finding| (finding.file.as_str(), finding.line))
            .collect();
        assert_eq!(
            places,
            [
                ("AGENTS.md", Some(3)),
                ("skills/Bad_Name/SKILL.md", Some(8))
            ]
        );
    }

    #[test]
    fn a_rule_that_does_not_exist_is_an_error() {
        let outcome = run(&agent_documents(), &[call("MD000")]);
        assert_eq!(outcome.err().as_deref(), Some("no rule MD000"));
    }
}
