use napi::bindgen_prelude::{AsyncTask, Buffer, Result};
use napi_derive::napi;
use rayon::prelude::*;
use serde_json::Map;
use tracing::info_span;
use vpa_lintframe::telemetry;

use y8_core::{External, Input, Linter, Transfer};

#[napi(object)]
pub struct ReadOptions {
    pub keep_tree: Option<bool>,
    pub traceparent: Option<String>,
}

#[napi(object)]
pub struct FileOutput {
    pub path: String,
    pub text: Option<String>,
    pub not_utf8: bool,
    pub source: Option<Buffer>,
}

enum Read {
    Text(Input),
    Missing,
    NotUtf8(String),
}

fn read_one(root: &std::path::Path, path: String) -> Result<Read> {
    match std::fs::read_to_string(root.join(&path)) {
        Ok(text) => Ok(Read::Text(Input { path, text })),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Read::Missing),
        Err(error) if error.kind() == std::io::ErrorKind::InvalidData => Ok(Read::NotUtf8(path)),
        Err(error) => Err(napi::Error::from_reason(format!("{path}: {error}"))),
    }
}

#[napi(object)]
pub struct TextInput {
    pub path: String,
    pub text: String,
}

fn parsed(inputs: Vec<Input>, outputs: &mut Vec<FileOutput>, keep_tree: bool) {
    let transfer = if keep_tree {
        Transfer::TextAndTree
    } else {
        Transfer::Text
    };
    let results = Linter::new(Vec::new(), Map::new(), true).lint_all(&inputs, transfer);
    for (input, result) in inputs.into_iter().zip(results) {
        outputs.push(FileOutput {
            path: result.path,
            text: Some(input.text),
            not_utf8: false,
            source: result.transfer.map(Buffer::from),
        });
    }
}

#[napi]
#[must_use]
pub fn parse_texts(files: Vec<TextInput>, options: ReadOptions) -> Vec<FileOutput> {
    let ReadOptions {
        keep_tree,
        traceparent,
    } = options;
    let span = info_span!("y8.parse_texts", "y8.files" = files.len());
    telemetry::adopt(&span, traceparent.as_deref());
    let _entered = span.enter();
    let inputs = files
        .into_iter()
        .map(|file| Input {
            path: file.path,
            text: file.text,
        })
        .collect();
    let mut outputs = Vec::new();
    parsed(inputs, &mut outputs, keep_tree.unwrap_or(false));
    outputs
}

#[napi]
pub fn read_sources(
    root: String,
    paths: Vec<String>,
    options: ReadOptions,
) -> Result<Vec<FileOutput>> {
    let ReadOptions {
        keep_tree,
        traceparent,
    } = options;
    telemetry::init("y8", env!("CARGO_PKG_VERSION"));
    let span = info_span!("y8.read_sources", "y8.files" = paths.len());
    telemetry::adopt(&span, traceparent.as_deref());
    let _entered = span.enter();
    let parent = tracing::Span::current();
    let base = std::path::PathBuf::from(root);
    let read = paths
        .into_par_iter()
        .map(|path| {
            let _read =
                info_span!(parent: &parent, "y8.read_file", "code.file.path" = path.as_str())
                    .entered();
            read_one(&base, path)
        })
        .collect::<Result<Vec<Read>>>()?;
    let mut inputs = Vec::new();
    let mut outputs = Vec::new();
    for item in read {
        match item {
            Read::Text(input) => inputs.push(input),
            Read::Missing => {}
            Read::NotUtf8(path) => outputs.push(FileOutput {
                path,
                text: None,
                not_utf8: true,
                source: None,
            }),
        }
    }
    parsed(inputs, &mut outputs, keep_tree.unwrap_or(false));
    Ok(outputs)
}

#[napi(object)]
pub struct ExternalFinding {
    pub rule: String,
    pub line: u32,
    pub column: Option<u32>,
}

#[napi(object)]
pub struct FinishInput {
    pub text: String,
    pub findings: Vec<ExternalFinding>,
}

#[napi(object)]
#[derive(Clone, Copy)]
pub struct FinishOptions {
    pub inline_config: Option<bool>,
    pub report_unused_directives: Option<bool>,
}

#[napi(object)]
pub struct FinishOutput {
    pub suppressed: Vec<bool>,
    pub unused: String,
}

fn finish_one(linter: &Linter, input: FinishInput) -> Result<FinishOutput> {
    let findings: Vec<External> = input
        .findings
        .into_iter()
        .map(|finding| External {
            rule: finding.rule,
            line: finding.line as usize,
            column: finding.column.map(|column| column as usize),
        })
        .collect();
    let finished = linter.finish(&input.text, &findings);
    let unused = serde_json::to_string(&finished.unused)
        .map_err(|error| napi::Error::from_reason(error.to_string()))?;
    Ok(FinishOutput {
        suppressed: finished.suppressed,
        unused,
    })
}

#[napi]
pub fn finish_directives(
    files: Vec<FinishInput>,
    options: FinishOptions,
) -> Result<Vec<FinishOutput>> {
    let linter = Linter::new(
        Vec::new(),
        Map::new(),
        options.inline_config.unwrap_or(true),
    )
    .reporting_unused_directives(options.report_unused_directives.unwrap_or(false));
    files
        .into_iter()
        .map(|input| finish_one(&linter, input))
        .collect()
}

pub struct Flush;

impl napi::Task for Flush {
    type Output = ();
    type JsValue = ();

    fn compute(&mut self) -> Result<Self::Output> {
        telemetry::flush();
        Ok(())
    }

    fn resolve(&mut self, _env: napi::Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

#[napi]
#[must_use]
pub fn flush_telemetry() -> AsyncTask<Flush> {
    AsyncTask::new(Flush)
}
