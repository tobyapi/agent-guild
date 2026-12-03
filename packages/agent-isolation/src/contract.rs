use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const VERSION: u32 = 1;
pub const FRAME_BYTES: usize = 512 * 1024;
pub const FILE_BYTES: usize = 64 * 1024;

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct PolicyV1 {
    pub workspace: String,
    pub read: ReadScope,
    pub write: WriteScope,
    pub network: Network,
    #[serde(default)]
    pub limits: Limits,
    pub env: Environment,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct ReadScope {
    pub roots: Vec<String>,
    pub deny: Vec<String>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct WriteScope {
    pub roots: Vec<String>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Network {
    pub mode: NetworkMode,
    pub destinations: Vec<Destination>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum NetworkMode {
    Off,
    Dev,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Destination {
    pub host: String,
    pub port: u16,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct Limits {
    pub wall_ms: u32,
    pub output_bytes: u32,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            wall_ms: 120_000,
            output_bytes: FILE_BYTES as u32,
        }
    }
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Environment {
    pub fixed: BTreeMap<String, String>,
    pub inherit_allow: Vec<String>,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Request {
    #[schemars(range(min = 1, max = 1))]
    pub version: u32,
    pub id: u32,
    pub request: Operation,
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(
    tag = "method",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Operation {
    Probe {},
    OpenSession { run_id: String, policy: PolicyV1 },
    File { run_id: String, operation: FileOp },
    CloseSession { run_id: String },
    Exec {},
    Cancel {},
}

#[derive(Debug, Deserialize, Serialize, JsonSchema)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum FileOp {
    Read { path: String },
    Create { path: String, text: String },
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Response {
    #[schemars(range(min = 1, max = 1))]
    pub version: u32,
    pub id: Option<u32>,
    pub result: Outcome,
}

#[derive(Debug, Serialize, Deserialize, JsonSchema)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Outcome {
    Capabilities {
        os: String,
        file: bool,
        exec: bool,
        cancel: bool,
    },
    Opened {},
    Closed {},
    Text {
        text: String,
    },
    Created {},
    Error {
        code: Code,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub enum Code {
    InvalidRequest,
    UnsupportedVersion,
    FrameLimit,
    TruncatedFrame,
    Unavailable,
    InvalidPolicy,
    SessionState,
    Denied,
    NotFound,
    Exists,
    Busy,
    FileLimit,
    InvalidText,
    Io,
}
