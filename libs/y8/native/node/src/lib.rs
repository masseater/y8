mod read_files;
mod sources;

pub use read_files::read_texts;
pub use sources::{FileOutput, ReadOptions, TextInput, parse_texts, read_sources};

vpa_lintframe::telemetry!();

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;
