mod bare_urls;
mod blank_lines;
mod code;
mod emphasis;
mod fragments;
mod headings;
mod html;
mod line_length;
mod links;
mod lists;
mod move_block;
mod proper_names;
mod quotes;
mod references;
mod tables;
mod thematic_breaks;
mod whitespace;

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
