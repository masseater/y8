mod agnix;
mod markdown;
mod rules;

#[cfg(test)]
mod conformance;
#[cfg(test)]
mod fixing;
#[cfg(test)]
mod inline_config;

use std::cell::LazyCell;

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
    let written = LazyCell::new(|| Written::new(&file.text));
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

    #[test]
    fn finds_what_generated_documents_showed() {
        let cases = [
            ("MD001", json!({}), "---\ntitle: x\n---\n\n### A\n"),
            (
                "MD009",
                json!({ "strict": true, "code_blocks": true }),
                "```\n \n```\n",
            ),
            ("MD020", json!({}), "# A#\u{a0}\n"),
            ("MD022", json!({}), "> a\n> # B\n> c\n"),
            ("MD038", json!({}), "``)`\u{a0}``\n"),
            ("MD038", json!({}), "`` \u{3000}` a``\n"),
            ("MD038", json!({}), "` a  \n`\n"),
            ("MD007", json!({}), "[^\u{8a9e}]: - a\n"),
            ("MD011", json!({}), "(a)[ (b)[\n(c)[d]\n"),
            ("MD034", json!({}), "\\` [ http://a.bc ` http://c.de\n"),
            ("MD051", json!({}), "[#]: \u{3000}\n"),
            (
                "MD052",
                json!({ "shortcut_syntax": true }),
                "[*\u{8a9e}]\\[]\n",
            ),
            (
                "MD054",
                json!({ "full": false }),
                "[x][b]\n\n[a]: a&#98;\n[b]: ab\n[c]: ab\n[d]: ab\n",
            ),
        ];
        let found = cases.map(|(name, options, text)| {
            let input = serde_json::from_value(json!({
                "root": "/",
                "files": [{ "path": "a.md", "text": text }],
                "read": {},
            }))
            .expect("the input decodes");
            let name = name.to_owned();
            let found = run(&input, &[Call { name, options }]).expect("the rule runs");
            json!(
                found[0]
                    .iter()
                    .map(|one| json!([one.line, one.column, one.length, one.fix]))
                    .collect::<Vec<_>>()
            )
        });
        assert_eq!(
            json!(found),
            json!([
                [[5, null, null, null]],
                [[2, 1, 1, { "start": 4, "end": 5, "text": "" }]],
                [[1, 3, 2, { "start": 0, "end": 5, "text": "# A #" }]],
                [
                    [2, null, null, { "start": 3, "end": 3, "text": "\n>" }],
                    [2, null, null, { "start": 9, "end": 9, "text": "\n>" }]
                ],
                [],
                [[1, 3, 1, { "start": 2, "end": 3, "text": "" }]],
                [[1, 4, 2, { "start": 3, "end": 5, "text": "" }]],
                [[1, 1, 8, null]],
                [[2, 1, 6, { "start": 10, "end": 16, "text": "[c](d)" }]],
                [[1, 20, 11, { "start": 19, "end": 30, "text": "<http://c.de>" }]],
                [],
                [[1, 1, 4, null]],
                [[1, 1, 6, { "start": 0, "end": 6, "text": "[x](a&#98;)" }]],
            ])
        );
    }
}
