mod fixes;
mod sources;

pub use fixes::{Fix, WrittenFixes, place_fixes};
pub use sources::{ReadOptions, ReadOutput, SourceFile, parse_texts, read_sources, read_text};

vpa_lintframe::telemetry!();

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;
