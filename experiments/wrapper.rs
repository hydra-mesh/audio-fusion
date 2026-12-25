// Expose scratch storage for two 10 ms channels and their pointers.
// Single allocation per short-lived WebAssembly instance.
include!(env!("DSP"));

#[no_mangle]
pub extern "C" fn scratch() -> *mut f32 {
    Box::into_raw(Box::new([0.0f32; 962])) as *mut f32
}
