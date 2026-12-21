// The instance owns both buffers. JS can only request a length, never pass a
// pointer back into Rust. No references into linear memory survive a call.
use std::cell::RefCell;

thread_local! {
    static BUFFER: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[unsafe(no_mangle)]
pub extern "C" fn version() -> u32 {
    dooc_engine::VERSION
}

#[unsafe(no_mangle)]
pub extern "C" fn reserve(size: usize) -> *mut u8 {
    if size == 0 || size > dooc_engine::MAX_INPUT {
        return std::ptr::null_mut();
    }
    BUFFER.with_borrow_mut(|bytes| {
        bytes.resize(size, 0);
        bytes.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn execute() -> *const u8 {
    BUFFER.with_borrow_mut(|bytes| {
        *bytes = dooc_engine::execute(bytes);
        bytes.as_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn length() -> usize {
    BUFFER.with_borrow(Vec::len)
}

#[unsafe(no_mangle)]
pub extern "C" fn release() {
    BUFFER.set(Vec::new());
}
