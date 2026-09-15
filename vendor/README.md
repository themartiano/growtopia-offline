# Native transport source provenance

Only the native build inputs are included here. These are open-source server
transport dependencies, not original game assets. Both upstream MIT license
files are retained in their respective directories.

| Directory | Upstream revision | Included files |
| --- | --- | --- |
| `growtopia-native` | [StileDevs/growtopia.js 4c6965414e1669c5b87737976efedab544ee6a30](https://github.com/StileDevs/growtopia.js/tree/4c6965414e1669c5b87737976efedab544ee6a30) (v2.2.0) | `src/`, `Cargo.toml`, `build.rs`, `LICENSE`, `README.md` |
| `rusty-enet` | [StileDevs/rusty_enet b67cf73c9b00fb59b097938fa938dca2b2d9d521](https://github.com/StileDevs/rusty_enet/tree/b67cf73c9b00fb59b097938fa938dca2b2d9d521) | `src/`, `Cargo.toml`, `LICENSE`, `README.md` |

The SDK's pinned Cargo dependency names exactly this ENet revision. The JavaScript
SDK and packet serializers continue to come from the npm lockfile.

Local changes:

- `growtopia-native/Cargo.toml` resolves ENet through `../rusty-enet`.
- `growtopia-native/src/host.rs` adds explicit, idempotent socket/callback close,
  guards operations after close, releases replaced callbacks, and returns
  JavaScript errors for invalid addresses, socket binding and host settings.
- `growtopia-native/Cargo.lock` pins the native build's registry dependencies.
  Upstream did not provide a lockfile in this SDK revision.
- `rusty-enet/Cargo.toml` omits its unused `ci` workspace member.
- `rusty-enet/src/c/protocol.rs` calls `new_header_random_port` for the first
  new-header random value. `src/lib.rs` declares that new private module.
- `rusty-enet/src/new_header_port.rs` widens the modulo arithmetic to prevent
  overflow for port 65535 and contains two standalone Rust regression tests.
- The SDK license uses LF line endings locally, and one trailing pair of
  spaces was removed from an ENet documentation comment; license text is unchanged.

Downloaded GitHub API source archive SHA-256 values:

- SDK: `188f2855b8b9fb03c1aac2f2fdac0950b5968077c5af0a528b48b69590db60b7`
- ENet: `3dd0a9a65c460cfb9a48ef545a2e621a6ced9798449121073145107f6ff91a1b`

See [build and verification](../docs/native-transport.md). Generated binaries,
Cargo registry downloads and build caches belong in `runtime/native-build/`.
