use std::path::{Path, PathBuf};

use napi::bindgen_prelude::{AsyncTask, Buffer, Result};
use napi_derive::napi;
use rayon::prelude::*;
use tracing::info_span;
use vpa_lintframe::telemetry;

use y8_core::read;

#[napi(object)]
pub struct ReadOptions {
    pub tree: bool,
    pub traceparent: Option<String>,
}

#[napi(object)]
pub struct FileOutput {
    pub path: String,
    pub text: Option<String>,
    pub source: Option<Buffer>,
}

fn output_of(path: String, text: String, tree: bool) -> FileOutput {
    let source = tree.then(|| Buffer::from(read(&path, &text)));
    FileOutput {
        path,
        text: Some(text),
        source,
    }
}

fn read_one(root: &Path, path: String, tree: bool) -> Result<Option<FileOutput>> {
    match std::fs::read_to_string(root.join(&path)) {
        Ok(text) => Ok(Some(output_of(path, text, tree))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) if error.kind() == std::io::ErrorKind::InvalidData => Ok(Some(FileOutput {
            path,
            text: None,
            source: None,
        })),
        Err(error) => Err(napi::Error::from_reason(format!("{path}: {error}"))),
    }
}

#[napi(object)]
pub struct TextInput {
    pub path: String,
    pub text: String,
}

#[napi]
#[must_use]
pub fn parse_texts(files: Vec<TextInput>, options: ReadOptions) -> Vec<FileOutput> {
    let ReadOptions { tree, traceparent } = options;
    let span = info_span!("y8.parse_texts", "y8.files" = files.len());
    telemetry::adopt(&span, traceparent.as_deref());
    files
        .into_par_iter()
        .map(|TextInput { path, text }| {
            let _entered = span.enter();
            FileOutput {
                text: None,
                ..output_of(path, text, tree)
            }
        })
        .collect()
}

#[napi]
pub fn read_sources(
    root: String,
    paths: Vec<String>,
    options: ReadOptions,
) -> Result<Vec<FileOutput>> {
    let ReadOptions { tree, traceparent } = options;
    telemetry::init("y8", env!("CARGO_PKG_VERSION"));
    let span = info_span!("y8.read_sources", "y8.files" = paths.len());
    telemetry::adopt(&span, traceparent.as_deref());
    let base = PathBuf::from(root);
    paths
        .into_par_iter()
        .filter_map(|path| {
            let _entered = span.enter();
            read_one(&base, path, tree).transpose()
        })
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
