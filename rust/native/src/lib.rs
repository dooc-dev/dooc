use napi::bindgen_prelude::Uint8Array;
use napi_derive::napi;

#[napi]
pub fn version() -> u32 {
    dooc_engine::VERSION
}

#[napi(catch_unwind)]
pub fn execute(input: &[u8]) -> Uint8Array {
    dooc_engine::execute(input).into()
}
