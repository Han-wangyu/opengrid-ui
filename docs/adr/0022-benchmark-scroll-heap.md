# Scroll heap measurements come from the frame trace

The end-of-run heap metric is a point measurement. A scroll can allocate and reclaim memory before that measurement arrives.

The runner marks the measured frame interval in the Chromium trace and summarizes the renderer thread's `UpdateCounters` events in that interval. This keeps the frame and heap windows aligned without a separate heap measurement request on every frame. The gate requires a complete trace with heap samples and keeps the existing after-trace measurement for report consumers. [Chromium heap counter implementation](https://chromium.googlesource.com/chromium/src.git/+/314f6e10d705103d1787722c5088abf2f0325e28/third_party/blink/renderer/core/inspector/inspector_trace_events.cc)

The Rust/WASM benchmark runs the same scroll checks in its own pass. Both traces remain available for inspection. The stored heap values describe the measured renderer thread and remain distinct from Worker and WASM memory.
