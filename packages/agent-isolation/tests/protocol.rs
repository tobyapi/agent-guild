mod support;

use agent_isolation::contract::{PolicyV1, Request, Response, FRAME_BYTES};
use schemars::schema_for;
use serde_json::{json, Value};
use std::{
    io::Write,
    process::{Command, Stdio},
};

fn framed(body: &[u8]) -> Vec<u8> {
    let mut bytes = (body.len() as u32).to_be_bytes().to_vec();
    bytes.extend(body);
    bytes
}

fn invoke(input: &[u8]) -> Vec<Value> {
    let mut child = Command::new(env!("CARGO_BIN_EXE_agent-isolation"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(input).unwrap();
    let out = child.wait_with_output().unwrap();
    assert!(out.status.success());
    let mut data = &out.stdout[..];
    let mut replies = Vec::new();
    while !data.is_empty() {
        let n = u32::from_be_bytes(data[..4].try_into().unwrap()) as usize;
        assert!(n <= FRAME_BYTES);
        let (message, rest) = data[4..].split_at(n);
        serde_json::from_slice::<Response>(message).unwrap();
        replies.push(serde_json::from_slice(message).unwrap());
        data = rest;
    }
    replies
}

fn request(id: u32, op: Value) -> Vec<u8> {
    framed(&serde_json::to_vec(&json!({"version":1,"id":id,"request":op})).unwrap())
}

#[test]
fn schemas_match_public_types() {
    for (generated, saved) in [
        (
            schema_for!(PolicyV1),
            include_str!("../schema/policy-v1.json"),
        ),
        (
            schema_for!(Request),
            include_str!("../schema/request-v1.json"),
        ),
        (
            schema_for!(Response),
            include_str!("../schema/response-v1.json"),
        ),
    ] {
        assert_eq!(
            serde_json::to_value(generated).unwrap(),
            serde_json::from_str::<Value>(saved).unwrap()
        );
    }
}

#[test]
fn probe_reports_compiled_routes_and_commands_are_unavailable() {
    let input = [
        request(1, json!({"method":"probe"})),
        request(2, json!({"method":"exec"})),
        request(3, json!({"method":"cancel"})),
    ]
    .concat();
    let r = invoke(&input);
    assert_eq!(r.len(), 3);
    assert_eq!(
        r[0],
        json!({"version":1,"id":1,"result":{"type":"capabilities","os":std::env::consts::OS,
        "file":cfg!(all(windows,feature="file-api")), "exec":false,"cancel":false}})
    );
    for (id, reply) in r[1..].iter().enumerate() {
        assert_eq!(
            reply,
            &json!({"version":1,"id":id+2,"result":{"type":"error","code":"unavailable"}})
        );
    }
}

#[test]
fn invalid_frames_fail_before_reading_payload_and_end_the_stream() {
    for (input, code) in [
        (vec![0, 0], "truncatedFrame"),
        (vec![0, 0, 0, 5, b'{'], "truncatedFrame"),
        (
            ((FRAME_BYTES + 1) as u32).to_be_bytes().to_vec(),
            "frameLimit",
        ),
    ] {
        assert_eq!(
            invoke(&input),
            [json!({"version":1,"id":null,"result":{"type":"error","code":code}})]
        );
    }
}

#[test]
fn bad_json_duplicate_fields_unknown_version_and_method() {
    let input = [
        framed(b"{"),
        framed(br#"{"id":7,"version":9,"request":{"future":1}}"#),
        request(8, json!({"method":"future"})),
        request(9, json!({"method":"probe","policy":{}})),
        framed(br#"{"id":10,"version":1,"request":{"method":"read","method":"probe"}}"#),
        framed(br#"{"id":11,"id":12,"version":1,"request":{"method":"probe"}}"#),
        request(13, json!({"method":"probe"})),
    ]
    .concat();
    let r = invoke(&input);
    for (i, (id, code)) in [
        (json!(null), "invalidRequest"),
        (json!(7), "unsupportedVersion"),
        (json!(8), "invalidRequest"),
        (json!(9), "invalidRequest"),
        (json!(10), "invalidRequest"),
        (json!(null), "invalidRequest"),
    ]
    .iter()
    .enumerate()
    {
        assert_eq!(r[i]["id"], *id);
        assert_eq!(r[i]["result"]["code"], *code);
    }
    assert_eq!(r[6]["result"]["type"], "capabilities");
}

#[test]
fn session_binding_and_typed_io_through_pipes() {
    let temp = tempfile::tempdir().unwrap();
    let path = support::policy_path(temp.path());
    let open = json!({"method":"openSession","runId":"run","policy":{
        "workspace":path,"read":{"roots":[path],"deny":[path.join("private")]},
        "write":{"roots":[path]},"network":{"mode":"off","destinations":[]},"env":{"fixed":{},"inheritAllow":[]}
    }});
    let read = json!({"method":"file","runId":"run","operation":{"op":"read","path":"note"}});
    let operations = [
        read.clone(),
        open.clone(),
        open.clone(),
        json!({"method":"file","runId":"other","operation":{"op":"read","path":"note"}}),
        json!({"method":"file","runId":"run","operation":{"op":"create","path":"note","text":"ok"}}),
        read.clone(),
        json!({"method":"file","runId":"run","operation":{"op":"read","path":"../other"}}),
        json!({"method":"closeSession","runId":"other"}),
        json!({"method":"closeSession","runId":"run"}),
        read,
        open,
    ];
    let input = operations
        .into_iter()
        .enumerate()
        .flat_map(|(i, op)| request(i as u32, op))
        .collect::<Vec<_>>();
    let r = invoke(&input);
    assert_eq!(r.len(), 11);
    for (i, reply) in r.iter().enumerate() {
        assert_eq!(reply["id"], i);
    }
    if cfg!(all(windows, feature = "file-api")) {
        for (index, code) in [
            (0, "sessionState"),
            (2, "sessionState"),
            (3, "sessionState"),
            (6, "denied"),
            (7, "sessionState"),
            (9, "sessionState"),
            (10, "sessionState"),
        ] {
            assert_eq!(r[index]["result"]["code"], code);
        }
        assert_eq!(r[1]["result"]["type"], "opened");
        assert_eq!(r[4]["result"]["type"], "created");
        assert_eq!(r[5]["result"], json!({"type":"text","text":"ok"}));
        assert_eq!(r[8]["result"]["type"], "closed");
    } else {
        assert!(r
            .iter()
            .all(|reply| reply["result"]["code"] == "unavailable"));
        assert!(!path.join("note").exists());
    }
}
