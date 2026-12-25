mod read_files;
mod sources;

pub use read_files::read_texts;
pub use sources::{
    CommentOutput, FileOutput, Flush, ReadOptions, TextInput, flush_telemetry, parse_texts,
    read_sources,
};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;
