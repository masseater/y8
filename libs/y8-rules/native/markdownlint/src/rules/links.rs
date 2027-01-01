use std::collections::HashMap;
use std::sync::LazyLock;

use memchr::{memchr, memmem};
use regex::Regex;
use y8_core::{Kind, LinkKind, Tag};

use crate::facts::{Facts, LineCursor, defined_destination, resource, unescape, utf16_len};
use crate::rule::{Options, Report, Rule, RuleMeta, rule};

rule!(Md011, "MD011", "Reversed link syntax");

rule!(Md039, "MD039", "Spaces inside link text");

rule!(Md042, "MD042", "No empty links");

rule!(Md054, "MD054", "Link and image style");

rule!(Md059, "MD059", "Link text should be descriptive");

pub const RULES: &[&dyn Rule] = &[&Md011, &Md039, &Md042, &Md054, &Md059];

fn reversed_link(line: &str, from: usize, (close, end): (usize, usize)) -> Option<usize> {
    let open = line[..close].rfind(['(', ')'])?;
    let is_open = match line[..open].chars().next_back() {
        None => from == 0,
        Some(before) => before != '\\' && open - before.len_utf8() >= from,
    };
    let label = &line[close + 2..end];
    (is_open
        && line[open..].starts_with('(')
        && open + 1 < close
        && !label.is_empty()
        && !label.starts_with('^'))
    .then_some(open)
}

impl Rule for Md011 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        let clean = facts.sanitized();
        let mut cursor = LineCursor::new(facts.source);
        let mut from = facts.source.body_start;
        let mut next = from;
        let mut bracket = from;
        while let Some(found) = memmem::find(&clean.as_bytes()[next..], b")[") {
            let close = next + found;
            next = close + 2;
            let index = cursor.line_of(close);
            if facts.ignored_lines().has(index) {
                continue;
            }
            let line = facts.masked_line(index);
            let (line_start, line_end) = facts.source.line_range(index);
            if bracket < next {
                bracket = memchr(b']', &clean.as_bytes()[next..])
                    .map_or(clean.len(), |ahead| next + ahead);
            }
            if bracket >= line_end {
                continue;
            }
            let written_from = from.saturating_sub(line_start);
            let (closing, end) = (close - line_start, bracket - line_start + 1);
            let Some(open) = reversed_link(line, written_from, (closing, end - 1)) else {
                continue;
            };
            from = line_start + end;
            next = from;
            if line[end..].starts_with('(')
                || line[..closing].ends_with('\\')
                || line[..end - 1].ends_with('\\')
                || facts.verbatim().overlap(line_start + open, from)
            {
                continue;
            }
            let text = &line[open..end];
            let written = facts.source.line(index);
            let link = format!(
                "[{}]({})",
                &written[open + 1..closing],
                &written[closing + 2..end - 1]
            );
            report
                .add(index)
                .detail(text)
                .range(utf16_len(&line[..open]) + 1, utf16_len(text))
                .replace(line_start + open, from, link);
        }
    }
}

fn collapse_ws(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_ws = false;
    for c in text.chars() {
        if c.is_whitespace() {
            if !in_ws {
                out.push(' ');
            }
            in_ws = true;
        } else {
            out.push(c);
            in_ws = false;
        }
    }
    out
}

impl Rule for Md039 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for (_, node) in facts.tree.of(Tag::Link) {
            let Kind::Link { link, .. } = &node.kind else {
                continue;
            };
            if matches!(link, LinkKind::Autolink | LinkKind::Email) {
                continue;
            }
            let Some((start, end)) = facts.label_range(node.start, node.end) else {
                continue;
            };
            let text = &facts.source.text[start..end];
            if text.trim().len() == text.len() {
                continue;
            }
            let label_context = collapse_ws(&facts.source.text[start - 1..=end]);
            if text.trim_start().len() != text.len() {
                let lead = text.len() - text.trim_start_matches([' ', '\t']).len();
                if lead > 0 {
                    report
                        .context(facts.source.line_of(start), &label_context, true, false)
                        .range(facts.column_of(start), lead)
                        .replace(start, start + lead, "");
                } else {
                    report.context(facts.source.line_of(start) + 1, &label_context, true, false);
                }
            }
            if text.trim_end().len() != text.len() {
                let trail = text.len() - text.trim_end_matches([' ', '\t']).len();
                if trail > 0 {
                    report
                        .context(facts.source.line_of(end), &label_context, false, true)
                        .range(facts.column_of(end) - trail, trail)
                        .replace(end - trail, end, "");
                } else {
                    report.context(
                        facts.source.line_of(end).saturating_sub(1),
                        &label_context,
                        false,
                        true,
                    );
                }
            }
        }
    }
}

impl Rule for Md042 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, _: &Options<'_>, report: &mut Report) {
        for (_, node) in facts.tree.of(Tag::Link) {
            let Kind::Link {
                link, destination, ..
            } = &node.kind
            else {
                continue;
            };
            if matches!(link, LinkKind::Autolink | LinkKind::Email) {
                continue;
            }
            let empty = match link {
                LinkKind::Inline => {
                    let raw = &facts.source.text[node.start..node.end];
                    let resource = raw.rfind("](").map_or("", |p| &raw[p + 2..raw.len() - 1]);
                    let dest = resource.trim();
                    let dest = dest
                        .strip_prefix('<')
                        .and_then(|d| d.split_once('>'))
                        .map_or_else(|| dest.split_whitespace().next().unwrap_or(""), |(d, _)| d);
                    dest.is_empty() || dest.trim() == "#"
                }
                _ => destination == "#",
            };
            if empty {
                let text = &facts.source.text[node.start..node.end];
                report
                    .context(facts.source.line_of(node.start), text, false, false)
                    .range(facts.column_of(node.start), utf16_len(text));
            }
        }
    }
}

static BRACKET: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)(\\.)|([\[\]])").expect("bracket"));

static PARENTHESIS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)(\\.)|([()])").expect("parenthesis"));

fn autolink_able(destination: &str) -> bool {
    static SCHEME: LazyLock<Regex> =
        LazyLock::new(|| Regex::new("^([A-Za-z][A-Za-z0-9+.-]*):(.*)$").expect("scheme"));
    let Some(caps) = SCHEME.captures(destination) else {
        return false;
    };
    let special =
        ["http", "https", "ws", "wss", "ftp", "file"].contains(&caps[1].to_lowercase().as_str());
    if special
        && caps[1].to_lowercase() != "file"
        && caps[2].trim_start_matches(['/', '\\']).is_empty()
    {
        return false;
    }
    !destination.contains([' ', '<', '>'])
}

fn escaped(pattern: &Regex, text: &str) -> String {
    pattern
        .replace_all(text, |found: &regex::Captures<'_>| {
            found.get(1).map_or_else(
                || format!("\\{}", &found[2]),
                |pair| pair.as_str().to_owned(),
            )
        })
        .into_owned()
}

fn defined_destinations<'doc>(facts: &Facts<'doc>) -> HashMap<&'doc str, &'doc str> {
    let in_order = facts.tree.definitions.iter();
    in_order
        .rev()
        .filter_map(|definition| {
            let written = &facts.source.text[definition.start..definition.end];
            Some((&*definition.destination, defined_destination(written)?))
        })
        .collect()
}

fn written_destination(
    facts: &Facts<'_>,
    start: usize,
    end: usize,
    link: LinkKind,
    destination: &str,
    defined: &HashMap<&str, &str>,
) -> String {
    let text = &facts.source.text;
    match link {
        LinkKind::Autolink | LinkKind::Email => text[start + 1..end - 1].to_owned(),
        LinkKind::Inline => facts
            .label_range(start, end)
            .and_then(|(_, label_end)| {
                text[label_end + 1..end]
                    .strip_prefix('(')
                    .and_then(resource)
            })
            .map_or_else(|| destination.to_owned(), |(raw, _)| raw.to_owned()),
        _ => (*defined.get(destination).unwrap_or(&destination)).to_owned(),
    }
}

impl Rule for Md054 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let autolink = options.bool("autolink", true);
        let inline = options.bool("inline", true);
        let full = options.bool("full", true);
        let collapsed = options.bool("collapsed", true);
        let shortcut = options.bool("shortcut", true);
        let url_inline = options.bool("url_inline", true);
        if autolink && inline && full && collapsed && shortcut && url_inline {
            return;
        }
        let defined = defined_destinations(facts);
        for (_, node) in facts.tree.of([Tag::Link, Tag::Image]) {
            let (link, destination, title, image) = match &node.kind {
                Kind::Link {
                    link,
                    destination,
                    title,
                    ..
                } => (link, destination, title, false),
                Kind::Image {
                    link,
                    destination,
                    title,
                    ..
                } => (link, destination, title, true),
                _ => continue,
            };
            let error = match link {
                LinkKind::Autolink | LinkKind::Email => !autolink && !destination.is_empty(),
                LinkKind::Inline => {
                    let Some((label_start, label_end)) = facts.label_range(node.start, node.end)
                    else {
                        continue;
                    };
                    let label = &facts.source.text[label_start..label_end];
                    let Some((raw, titled)) = facts.source.text[label_end + 1..node.end]
                        .strip_prefix('(')
                        .and_then(resource)
                    else {
                        continue;
                    };
                    !raw.is_empty()
                        && (!inline
                            || (!url_inline
                                && autolink
                                && !image
                                && !titled
                                && label == raw
                                && autolink_able(raw)))
                }
                LinkKind::Reference => !destination.is_empty() && !full,
                LinkKind::Collapsed => !destination.is_empty() && !collapsed,
                LinkKind::Shortcut => !destination.is_empty() && !shortcut,
                LinkKind::Wiki => false,
            };
            if !error {
                continue;
            }
            let text = &facts.source.text[node.start..node.end];
            let first_line = text.split(['\n', '\r']).next().unwrap_or("");
            let written =
                written_destination(facts, node.start, node.end, *link, destination, &defined);
            let can_autolink = autolink && !image && autolink_able(&written);
            let rewritten = if inline && (url_inline || !can_autolink) {
                let label = match facts.label_range(node.start, node.end) {
                    Some((start, end)) if !matches!(link, LinkKind::Autolink | LinkKind::Email) => {
                        &facts.source.text[start..end]
                    }
                    _ => written.as_str(),
                };
                (!label.is_empty()).then(|| {
                    format!(
                        "{}[{}]({})",
                        if image { "!" } else { "" },
                        escaped(&BRACKET, label),
                        escaped(&PARENTHESIS, &written)
                    )
                })
            } else {
                can_autolink.then(|| format!("<{}>", unescape(&written)))
            };
            let finding =
                report.context(facts.source.line_of(node.start), first_line, false, false);
            if first_line.len() == text.len() {
                finding.range(facts.column_of(node.start), utf16_len(text));
                if let Some(link) = rewritten
                    && title.is_empty()
                    && !written.contains(char::is_whitespace)
                {
                    finding.replace(node.start, node.end, link);
                }
            }
        }
    }
}

fn normalize_text(text: &str) -> String {
    text.split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

impl Rule for Md059 {
    fn meta(&self) -> &'static RuleMeta {
        &Self::META
    }
    fn check(&self, facts: &Facts<'_>, options: &Options<'_>, report: &mut Report) {
        let prohibited: Vec<String> = options
            .strings("prohibited_texts")
            .unwrap_or_else(|| {
                ["click here", "here", "link", "more"]
                    .map(str::to_owned)
                    .to_vec()
            })
            .iter()
            .map(|t| normalize_text(t))
            .collect();
        if prohibited.is_empty() {
            return;
        }
        for (id, node) in facts.tree.of(Tag::Link) {
            let Kind::Link { link, .. } = &node.kind else {
                continue;
            };
            if facts.math().hold(node.start) {
                continue;
            }
            if matches!(link, LinkKind::Autolink | LinkKind::Email | LinkKind::Wiki) {
                continue;
            }
            if facts
                .tree
                .children(id)
                .any(|(_, child)| matches!(child.kind, Kind::Code | Kind::InlineHtml))
            {
                continue;
            }
            let Some((start, end)) = facts.label_range(node.start, node.end) else {
                continue;
            };
            let text = &facts.source.text[start..end];
            if !prohibited.contains(&normalize_text(text)) {
                continue;
            }
            let finding = report.context(
                facts.source.line_of(start),
                &facts.source.text[start - 1..=end].replace('\n', " "),
                false,
                false,
            );
            if !text.contains('\n') {
                finding.range(facts.column_of(start), utf16_len(text));
            }
        }
    }
}
