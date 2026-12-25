use napi::bindgen_prelude::Buffer;
use y8_rules_core::{described, run};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

#[napi_derive::napi]
#[must_use]
pub fn vpa_lintframe_version() -> String {
    vpa_lintframe::VERSION.to_owned()
}

#[napi_derive::napi]
pub fn rules() -> napi::Result<String> {
    serde_json::to_string(&described()).map_err(|error| napi::Error::from_reason(error.to_string()))
}

#[napi_derive::napi]
pub fn check(name: String, input: Buffer, options: String) -> napi::Result<String> {
    let name = name.into_boxed_str();
    let options = options.into_boxed_str();
    let input = Vec::<u8>::from(input);
    let found = run(&name, &input, &options).map_err(napi::Error::from_reason)?;
    serde_json::to_string(&found).map_err(|error| napi::Error::from_reason(error.to_string()))
}
