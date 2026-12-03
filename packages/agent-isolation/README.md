# agent-isolation

Independent Rust workspace, package version 0.1.0, host protocol version 1.
One trusted host starts one CLI for one run over private stdin/stdout pipes.
The executable's default build exposes `probe` only. Enabling the
`file-api` Cargo feature makes the file route available on Windows.
No application integration or service installation is required.

## Build and test

```sh
cargo build --locked
cargo test --locked
cargo test --locked --features file-api
cargo run --locked --features file-api
```

On Windows the default test suite exercises the native boundary independently
of the CLI feature. File tests require local NTFS and Windows Developer Mode
or the privilege to create test symlinks. Run the feature suite to exercise
the active CLI. Other platforms expose only the protocol and probe.
Rebuild the three published schemas with `cargo run --locked --example schemas`.
The test suite compares them to the Rust definitions.

## Wire format

Each message consists of a four-byte unsigned big-endian byte count and one
UTF-8 JSON body. Both directions have a 524,288-byte body limit. The CLI
flushes after each reply. EOF between messages closes the session. A partial
or oversized frame produces one error with a null ID and ends the connection.
Malformed JSON in a complete frame produces an error and permits the next
frame. Valid headers preserve their unsigned request ID on method errors.

```json
{"version":1,"id":1,"request":{"method":"probe"}}
```

```json
{"version":1,"id":1,"result":{"type":"capabilities","os":"windows","file":true,"exec":false,"cancel":false}}
```

This example reply is for the feature-enabled Windows build. Successful
`openSession` additionally checks the supplied workspace and policy.
See [request](schema/request-v1.json), [response](schema/response-v1.json)
and [policy](schema/policy-v1.json) for payloads, results and error codes.

The host owns the transport, run ID, workspace and grants. It opens one session
with `openSession`, then sends `file` requests carrying that run ID. Closing
it releases its handles and retires the connection for file access. A second
open, a mismatched run ID or an operation outside the session fails. A fresh
run needs a fresh process. Access to the host pipe confers its authority.

## File contract

Use a dedicated workspace on a fixed local NTFS drive. The workspace and policy
paths use absolute long names and their on-disk spelling. Read and write roots
independently select directories within that workspace. An empty list grants
nothing. The trusted host must include the long paths of its own administration
directories, credential stores and other private areas in `read.deny`. A denial
also excludes creation and all descendants, even inside a granted root.
Common credential names and repository control directories have built-in
exclusions. This package does not discover host-specific secret stores.

File requests name a relative path below the workspace. `read` returns UTF-8
text. `create` writes UTF-8 text into a **new** regular file under an existing
directory. Name collisions return `exists` and preserve the existing entry.
Missing names return `notFound`, and sharing or lock conflicts return `busy`.
Policy exclusions return `denied` before the broker looks up the name.
Calls support printable ASCII and uncased alphabetic characters such as kana
and kanji. Namespace prefixes, alternate streams, DOS devices, dot segments,
ambiguous trailing dots/spaces and short-name spellings are refused.
Each accepted operation checks normalized handle names. NTFS traversal uses
directory-relative opens and holds directory handles through I/O. Reparse
points and regular files with more than one link fail closed.

File data per request is bounded by the smaller of `limits.outputBytes` and
65,536 bytes. Limits default to 120,000 ms and 65,536 bytes. V1 reserves
environment and wall time for the command route. This version starts no
commands, accepts only network mode `off` with an empty destination list
and reports `exec` and `cancel` as unavailable. Directory enumeration,
replacement of existing files and execution isolation are outside this
package version's advertised capabilities.

## License

MIT. See [LICENSE](LICENSE).
