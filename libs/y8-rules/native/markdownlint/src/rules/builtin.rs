use super::{
    bare_urls, code, emphasis, fragments, headings, html, line_length, links, lists, proper_names,
    quotes, references, tables, thematic_breaks, whitespace,
};
use crate::rule::Builtin;

pub fn builtin() -> impl Iterator<Item = &'static Builtin> {
    [
        bare_urls::RULES,
        code::RULES,
        emphasis::RULES,
        fragments::RULES,
        headings::RULES,
        html::RULES,
        line_length::RULES,
        links::RULES,
        lists::RULES,
        proper_names::RULES,
        quotes::RULES,
        references::RULES,
        tables::RULES,
        thematic_breaks::RULES,
        whitespace::RULES,
    ]
    .into_iter()
    .flatten()
}
