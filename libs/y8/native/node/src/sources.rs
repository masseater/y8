use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use napi::bindgen_prelude::{Buffer, Result};
use napi_derive::napi;
use rayon::prelude::*;
use tracing::info_span;

use y8_core::read;

#[napi(object)]
#[derive(Clone, Copy)]
pub struct ReadOptions {
    pub tree: bool,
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
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) if error.kind() == ErrorKind::InvalidData => Ok(Some(FileOutput {
            path,
            text: None,
            source: None,
        })),
        Err(error) => Err(unreadable(path, &error)),
    }
}

fn unreadable(path: String, error: &std::io::Error) -> napi::Error {
    napi::Error::from_reason(path + ": " + &error.to_string())
}

const fn names_no_text(kind: ErrorKind) -> bool {
    matches!(
        kind,
        ErrorKind::NotFound
            | ErrorKind::NotADirectory
            | ErrorKind::IsADirectory
            | ErrorKind::InvalidData
            | ErrorKind::InvalidFilename
            | ErrorKind::InvalidInput
    )
}

#[napi]
pub fn read_text(root: String, path: String) -> Result<Option<String>> {
    let _span = info_span!("y8.read_text", "code.file.path" = path).entered();
    match std::fs::read_to_string(PathBuf::from(root).join(&path)) {
        Ok(text) => Ok(Some(text)),
        Err(error) if names_no_text(error.kind()) => Ok(None),
        Err(error) => Err(unreadable(path, &error)),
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
    let span = info_span!("y8.parse_texts", "y8.files" = files.len());
    files
        .into_par_iter()
        .map(|TextInput { path, text }| {
            let _entered = span.enter();
            FileOutput {
                text: None,
                ..output_of(path, text, options.tree)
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
    let span = info_span!("y8.read_sources", "y8.files" = paths.len());
    let base = PathBuf::from(root);
    paths
        .into_par_iter()
        .filter_map(|path| {
            let _entered = span.enter();
            read_one(&base, path, options.tree).transpose()
        })
        .collect()
}
