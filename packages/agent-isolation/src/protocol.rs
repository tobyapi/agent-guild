use crate::contract::*;
use std::io::{self, Read, Write};

const ENABLED: bool = cfg!(all(windows, feature = "file-api"));

#[derive(Default)]
struct Host {
    #[cfg(all(windows, feature = "file-api"))]
    closed: bool,
    #[cfg(all(windows, feature = "file-api"))]
    session: Option<(String, crate::files::Session)>,
}

impl Host {
    fn dispatch(&mut self, op: Operation) -> Result<Outcome, Code> {
        match op {
            Operation::Probe {} => Ok(Outcome::Capabilities {
                os: std::env::consts::OS.to_owned(),
                file: ENABLED,
                exec: false,
                cancel: false,
            }),
            Operation::Exec {} | Operation::Cancel {} => Err(Code::Unavailable),
            #[cfg(all(windows, feature = "file-api"))]
            Operation::OpenSession { run_id, policy } => {
                if self.closed || self.session.is_some() {
                    return Err(Code::SessionState);
                }
                if run_id.is_empty() || run_id.len() > 128 {
                    return Err(Code::InvalidRequest);
                }
                self.session = Some((run_id, crate::files::Session::open(policy)?));
                Ok(Outcome::Opened {})
            }
            #[cfg(all(windows, feature = "file-api"))]
            Operation::File { run_id, operation } => {
                let (_, session) = self
                    .session
                    .as_ref()
                    .filter(|(id, _)| id == &run_id)
                    .ok_or(Code::SessionState)?;
                session.file(operation)
            }
            #[cfg(all(windows, feature = "file-api"))]
            Operation::CloseSession { run_id } => {
                if !self.session.as_ref().is_some_and(|(id, _)| id == &run_id) {
                    return Err(Code::SessionState);
                }
                self.session = None;
                self.closed = true;
                Ok(Outcome::Closed {})
            }
            #[cfg(not(all(windows, feature = "file-api")))]
            _ => Err(Code::Unavailable),
        }
    }

    fn handle(&mut self, data: &[u8]) -> Response {
        // Decode the header before the method, preserving a valid ID on a bad payload.
        #[derive(serde::Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Header<'a> {
            id: u32,
            version: u32,
            #[serde(borrow)]
            request: &'a serde_json::value::RawValue,
        }
        let Ok(header) = serde_json::from_slice::<Header>(data) else {
            return error(None, Code::InvalidRequest);
        };
        let id = Some(header.id);
        if header.version != VERSION {
            return error(id, Code::UnsupportedVersion);
        }
        let result = serde_json::from_str(header.request.get())
            .map_err(|_| Code::InvalidRequest)
            .and_then(|op| self.dispatch(op))
            .unwrap_or_else(|code| Outcome::Error { code });
        Response {
            version: VERSION,
            id,
            result,
        }
    }
}

fn error(id: Option<u32>, code: Code) -> Response {
    Response {
        version: VERSION,
        id,
        result: Outcome::Error { code },
    }
}

fn send(out: &mut impl Write, response: &Response) -> io::Result<()> {
    let body = serde_json::to_vec(response)?;
    if body.len() > FRAME_BYTES {
        return send(out, &error(response.id, Code::FrameLimit));
    }
    out.write_all(&(body.len() as u32).to_be_bytes())?;
    out.write_all(&body)?;
    out.flush()
}

/// Serve one trusted host connection. Framing errors end the stream.
pub fn serve(mut input: impl Read, mut output: impl Write) -> io::Result<()> {
    let mut host = Host::default();
    loop {
        let mut prefix = [0; 4];
        match input.read_exact(&mut prefix[..1]) {
            Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(()),
            result => result?,
        }
        if !complete(&mut input, &mut prefix[1..])? {
            return send(&mut output, &error(None, Code::TruncatedFrame));
        }
        let size = u32::from_be_bytes(prefix) as usize;
        if size > FRAME_BYTES {
            return send(&mut output, &error(None, Code::FrameLimit));
        }
        let mut frame = vec![0; size];
        if !complete(&mut input, &mut frame)? {
            return send(&mut output, &error(None, Code::TruncatedFrame));
        }
        send(&mut output, &host.handle(&frame))?;
    }
}

fn complete(input: &mut impl Read, buffer: &mut [u8]) -> io::Result<bool> {
    match input.read_exact(buffer) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => Ok(false),
        Err(e) => Err(e),
    }
}
