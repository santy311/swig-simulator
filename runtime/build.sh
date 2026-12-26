#!/bin/sh
# Builds the runtime for browsers. Only needed after changing something in this folder.
set -eu
cd "$(dirname "$0")"

# macOS's own `ar` writes archives that the WebAssembly linker reads as empty.
host=$(rustc -vV | sed -n 's/^host: //p')
export AR_wasm64_unknown_unknown="$(rustc --print sysroot)/lib/rustlib/$host/bin/llvm-ar"

cargo build --release --locked
install -m 644 target/wasm64-unknown-unknown/release/swig_simulator_runtime.wasm ../src/chain/runtime.wasm
