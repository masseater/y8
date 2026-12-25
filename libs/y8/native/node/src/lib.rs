mod read_files;
mod sources;

pub use read_files::read_texts;
pub use sources::{
    ExternalFinding, FileOutput, FinishInput, FinishOptions, FinishOutput, Flush, ReadOptions,
    TextInput, finish_directives, flush_telemetry, parse_texts, read_sources,
};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;
