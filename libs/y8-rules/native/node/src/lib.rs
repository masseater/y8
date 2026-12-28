use y8_rules_core::{described, run};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

vpa_lintframe::plugin!(rules: described, check: run);
vpa_lintframe::telemetry!();
