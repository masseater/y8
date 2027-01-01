mod sources;

pub use sources::{FileOutput, ReadOptions, TextInput, parse_texts, read_sources, read_text};

vpa_lintframe::telemetry!();

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;
