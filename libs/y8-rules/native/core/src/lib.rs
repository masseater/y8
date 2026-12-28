mod agnix;
mod markdown;
mod rules;

#[cfg(all(test, target_os = "linux"))]
mod blood_agreement;
#[cfg(test)]
mod conformance;
#[cfg(test)]
mod fixing;
#[cfg(test)]
mod inline_config;

use rayon::prelude::*;
use serde::de::IgnoredAny;
use vpa_lintframe::{Call, File, Finding, Fix, Input, Meta};
use y8_core::{Edit, Written};

use agnix::Agents;
use markdown::Markdown;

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

pub fn run(input: &Input<IgnoredAny>, calls: &[Call]) -> Result<Vec<Vec<Finding>>, String> {
    let markdown = Markdown::new(calls);
    let agents = Agents::new(calls, &input.root)?;
    if let Some(unknown) = calls
        .iter()
        .find(|call| !markdown.knows(&call.name) && !agnix::knows(&call.name))
    {
        return Err(format!("no rule {}", unknown.name));
    }
    let check = |file: &File| {
        let mut found = markdown.check(file, &fixes_in(file));
        found.append(&mut agents.check(file)?);
        Ok(found)
    };
    let per_file: Vec<Vec<Found>> = input
        .files
        .par_iter()
        .map(check)
        .collect::<Result<_, String>>()?;
    let mut findings: Vec<Vec<Finding>> = calls.iter().map(|_| Vec::new()).collect();
    for Found { call, finding } in per_file.into_iter().flatten() {
        findings[call].push(finding);
    }
    Ok(findings)
}

#[cfg(test)]
mod tests {
    use serde::de::IgnoredAny;
    use serde_json::json;
    use vpa_lintframe::{Call, Input};

    use super::{described, run};

    fn call(name: &str) -> Call {
        Call {
            name: name.to_owned(),
            options: json!({}),
        }
    }

    fn agent_documents() -> Input<IgnoredAny> {
        serde_json::from_value(json!({
            "root": env!("CARGO_MANIFEST_DIR"),
            "files": [
                { "path": "AGENTS.md", "text": "# A\n\nRead @missing.md\n\n<example>\n" },
                { "path": "skills/a/SKILL.md", "text": "---\nname: a\nallowed-tools: None\n---\n\n# A\n#B\n\n```md\n!`date`\n```\n" },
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
    fn each_rule_of_agnix_reports_its_place() {
        let calls = [call("CC-SK-008"), call("CC-SK-035"), call("REF-001")];
        let found = run(&agent_documents(), &calls).expect("the rules run");
        let places: Vec<(&str, Option<u32>, Option<u32>)> = found
            .iter()
            .flatten()
            .map(|finding| (finding.file.as_str(), finding.line, finding.column))
            .collect();
        assert_eq!(
            places,
            [
                ("skills/a/SKILL.md", Some(3), Some(1)),
                ("skills/a/SKILL.md", Some(10), Some(1)),
                ("AGENTS.md", Some(3), Some(6)),
            ]
        );
    }

    #[test]
    fn a_rule_that_does_not_exist_is_an_error() {
        let outcome = run(&agent_documents(), &[call("MD000")]);
        assert_eq!(outcome.err().as_deref(), Some("no rule MD000"));
    }
}
