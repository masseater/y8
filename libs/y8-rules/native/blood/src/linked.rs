use std::ffi::{CStr, c_char};

use y8_core::{Edit, Finding, LinkKind, Records, Source, Tree};

use crate::{BloodRules, Outcome};

const ANSWERED: u8 = 1;
const REFUSED: u8 = 2;
const WORDS: usize = 10;

#[expect(unsafe_code, reason = "the rules in Blood are called over the C ABI")]
unsafe extern "C" {
    fn y8_rules_check(
        text: *const u8,
        text_size: usize,
        clean: *const u8,
        clean_size: usize,
        starts: *const u32,
        starts_size: usize,
        nodes: *const u32,
        nodes_size: usize,
        extras: *const u32,
        extras_size: usize,
        spans: *const u32,
        spans_size: usize,
        blob: *const u8,
        blob_size: usize,
        calls: *const u32,
        calls_size: usize,
        names: *const u8,
        names_size: usize,
        letters: *const u32,
        letters_size: usize,
        digits: *const u32,
        digits_size: usize,
        target: u64,
    ) -> u8;
    fn y8_blood_last_trap_msg() -> *const c_char;
}

#[expect(
    unsafe_code,
    reason = "`check` passes a vector that outlives the call, and Blood a view valid for it"
)]
#[unsafe(no_mangle)]
extern "C" fn y8_rules_answer(target: u64, bytes: *const u8, size: usize) {
    if size == 0 {
        return;
    }
    let answer = target as *mut Vec<u8>;
    unsafe { (*answer).extend_from_slice(std::slice::from_raw_parts(bytes, size)) };
}

const fn link_code(link: LinkKind) -> u32 {
    match link {
        LinkKind::Collapsed => 2,
        LinkKind::Shortcut => 3,
        _ => 1,
    }
}

const fn word(value: usize) -> u32 {
    value as u32
}

fn extras(source: &Source, tree: &Tree, records: &mut Records) -> Vec<u32> {
    let mut words = vec![word(source.body_line), word(tree.definitions.len())];
    for definition in &tree.definitions {
        let label = records.strings.add(&definition.label);
        words.extend([word(definition.start), word(definition.end), label]);
    }
    for reference in &tree.undefined_references {
        words.extend([
            link_code(reference.link),
            word(reference.start),
            word(reference.end),
        ]);
    }
    words
}

struct Answer<'a> {
    bytes: &'a [u8],
}

impl Answer<'_> {
    fn words(&mut self) -> Option<[usize; WORDS]> {
        let (words, rest) = self.bytes.split_at_checked(WORDS * 4)?;
        self.bytes = rest;
        let mut out = [0; WORDS];
        for (slot, chunk) in out.iter_mut().zip(words.as_chunks::<4>().0) {
            *slot = u32::from_le_bytes(*chunk) as usize;
        }
        Some(out)
    }

    fn text(&mut self, size: usize) -> String {
        let (text, rest) = self.bytes.split_at(size);
        self.bytes = rest;
        String::from_utf8_lossy(text).into_owned()
    }
}

fn read(rules: &BloodRules, bytes: &[u8]) -> Vec<Option<Vec<Finding>>> {
    let mut found: Vec<Option<Vec<Finding>>> = vec![None; rules.rules];
    for &index in &rules.plan.indexes {
        found[index] = Some(Vec::new());
    }
    let mut answer = Answer { bytes };
    while let Some(words) = answer.words() {
        let [
            rule,
            flags,
            line,
            column,
            length,
            start,
            end,
            detail,
            context,
            text,
        ] = words;
        let (detail, context, text) =
            (answer.text(detail), answer.text(context), answer.text(text));
        let has = |bit: usize| flags & bit != 0;
        let finding = Finding {
            line,
            detail: has(1).then_some(detail),
            context: has(2).then_some(context),
            range: has(4).then_some((column, length)),
            fix: has(8).then_some(Edit { start, end, text }),
            keeps_meaning: has(16),
        };
        if let Some(Some(findings)) = found.get_mut(rules.plan.indexes[rule]) {
            findings.push(finding);
        }
    }
    found
}

pub fn check(rules: &BloodRules, source: &Source, tree: &Tree) -> Outcome {
    let text = source.text.as_bytes();
    let clean = source.sanitized().as_bytes();
    let starts: Vec<u32> = source.line_starts.iter().copied().map(word).collect();
    let mut records = Records::new(tree);
    let extras = extras(source, tree, &mut records);
    let (nodes, strings) = (&records.nodes, &records.strings);
    let (calls, names) = (&rules.plan.calls, &rules.plan.names);
    let mut answer: Vec<u8> = Vec::new();
    #[expect(
        unsafe_code,
        reason = "each pointer has the length of its slice, and every slice outlives the call"
    )]
    let status = unsafe {
        y8_rules_check(
            text.as_ptr(),
            text.len(),
            clean.as_ptr(),
            clean.len(),
            starts.as_ptr(),
            starts.len(),
            nodes.as_ptr(),
            nodes.len(),
            extras.as_ptr(),
            extras.len(),
            strings.spans.as_ptr(),
            strings.spans.len(),
            strings.blob.as_ptr(),
            strings.blob.len(),
            calls.as_ptr(),
            calls.len(),
            names.as_ptr(),
            names.len(),
            rules.letters.as_ptr(),
            rules.letters.len(),
            rules.digits.as_ptr(),
            rules.digits.len(),
            &raw mut answer as u64,
        )
    };
    match status {
        ANSWERED => Outcome::Answered(read(rules, &answer)),
        REFUSED => Outcome::Refused,
        _ => Outcome::Trapped(trap_message()),
    }
}

#[expect(
    unsafe_code,
    reason = "Blood returns null or a string that lives as long as the thread"
)]
fn trap_message() -> String {
    unsafe {
        let message = y8_blood_last_trap_msg();
        if message.is_null() {
            return String::new();
        }
        CStr::from_ptr(message).to_string_lossy().into_owned()
    }
}
