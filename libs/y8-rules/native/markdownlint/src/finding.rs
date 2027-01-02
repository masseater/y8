use std::cell::OnceCell;

use vpa_lintframe::tree::{Edit, Written};
use vpa_lintframe::{File, Fix};

use crate::rule::Finding;

fn message_of(description: &str, finding: &Finding) -> String {
    let detail = finding.detail.iter().map(|detail| format!(" [{detail}]"));
    let context = finding
        .context
        .iter()
        .filter(|context| !context.is_empty())
        .map(|context| format!(" [Context: \"{context}\"]"));
    std::iter::once(description.to_owned())
        .chain(detail)
        .chain(context)
        .collect()
}

pub struct AsWritten<'file> {
    file: &'file File,
    written: OnceCell<Written>,
}

impl<'file> AsWritten<'file> {
    pub const fn new(file: &'file File) -> Self {
        Self {
            file,
            written: OnceCell::new(),
        }
    }

    fn fix(&self, edit: &Edit) -> Fix {
        let written = self.written.get_or_init(|| Written::new(&self.file.text));
        let edit = written.edit(edit);
        self.file.fix(edit.start..edit.end, edit.text)
    }

    pub fn finding(&self, description: &str, finding: &Finding) -> vpa_lintframe::Finding {
        let (column, length) = finding.range.unzip();
        vpa_lintframe::Finding {
            file: self.file.path.clone(),
            line: u32::try_from(finding.line + 1).ok(),
            column: column.and_then(|column| u32::try_from(column).ok()),
            length: length.and_then(|length| u32::try_from(length).ok()),
            message: message_of(description, finding),
            fix: finding.fix.as_ref().map(|edit| self.fix(edit)),
        }
    }
}
