use std::path::{Path, PathBuf};

use napi::bindgen_prelude::{AsyncTask, Buffer, Result};
use napi_derive::napi;
use rayon::prelude::*;
use tracing::info_span;
use vpa_lintframe::telemetry;

use y8_core::{Comment, Wanted, read};

#[napi(object)]
pub struct ReadOptions {
    pub tree: bool,
    pub comments: bool,
    pub traceparent: Option<String>,
}

#[napi(object)]
pub struct CommentOutput {
    pub action: String,
    pub names: Vec<String>,
    pub line: u32,
    pub column: u32,
    pub length: u32,
    pub next_line: Option<u32>,
}

impl From<Comment> for CommentOutput {
    fn from(comment: Comment) -> Self {
        Self {
            action: comment.action.name().to_owned(),
            names: comment.names,
            line: comment.line as u32,
            column: comment.column as u32,
            length: comment.length as u32,
            next_line: comment.next_line.map(|line| line as u32),
        }
    }
}

#[napi(object)]
pub struct FileOutput {
    pub path: String,
    pub text: Option<String>,
    pub source: Option<Buffer>,
    pub comments: Vec<CommentOutput>,
}

fn output_of(path: String, text: String, wanted: Wanted) -> FileOutput {
    let reading = read(&path, &text, wanted);
    FileOutput {
        path,
        text: Some(text),
        source: reading.source.map(Buffer::from),
        comments: reading.comments.into_iter().map(Into::into).collect(),
    }
}

fn read_one(root: &Path, path: String, wanted: Wanted) -> Result<Option<FileOutput>> {
    match std::fs::read_to_string(root.join(&path)) {
        Ok(text) => Ok(Some(output_of(path, text, wanted))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) if error.kind() == std::io::ErrorKind::InvalidData => Ok(Some(FileOutput {
            path,
            text: None,
            source: None,
            comments: Vec::new(),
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
    let ReadOptions {
        tree,
        comments,
        traceparent,
    } = options;
    let span = info_span!("y8.parse_texts", "y8.files" = files.len());
    telemetry::adopt(&span, traceparent.as_deref());
    let wanted = Wanted { tree, comments };
    files
        .into_par_iter()
        .map(|TextInput { path, text }| {
            let _entered = span.enter();
            FileOutput {
                text: None,
                ..output_of(path, text, wanted)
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
    let ReadOptions {
        tree,
        comments,
        traceparent,
    } = options;
    telemetry::init("y8", env!("CARGO_PKG_VERSION"));
    let span = info_span!("y8.read_sources", "y8.files" = paths.len());
    telemetry::adopt(&span, traceparent.as_deref());
    let wanted = Wanted { tree, comments };
    let base = PathBuf::from(root);
    paths
        .into_par_iter()
        .filter_map(|path| {
            let _entered = span.enter();
            read_one(&base, path, wanted).transpose()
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
