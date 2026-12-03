mod native;
mod path;

use crate::contract::*;
use native::Access;
use std::fs::File;
use std::io::{Read, Write};

pub(crate) struct Session {
    // Includes the drive and every ancestor: an ancestor cannot be renamed
    // out from under the workspace while a session is active.
    ancestors: Vec<File>,
    workspace: String,
    read: Vec<Vec<String>>,
    write: Vec<Vec<String>>,
    deny: Vec<Vec<String>>,
    limit: usize,
}

fn roots(values: Vec<String>, drive: &str, workspace: &[String]) -> Result<Vec<Vec<String>>, Code> {
    values
        .into_iter()
        .map(|value| {
            let (d, parts) = path::absolute(&value)?;
            if d != drive || !parts.starts_with(workspace) {
                return Err(Code::InvalidPolicy);
            }
            Ok(parts[workspace.len()..].to_vec())
        })
        .collect()
}

fn push_name(parent: &mut String, name: &str) {
    if !parent.ends_with('\\') {
        parent.push('\\');
    }
    parent.push_str(name);
}

fn descend(parent: &File, name: &str, actual: &mut String) -> Result<File, Code> {
    let next = native::child(parent, name, Access::Directory)?;
    push_name(actual, name);
    native::identity(&next, actual, true)?;
    Ok(next)
}

impl Session {
    pub(crate) fn open(policy: PolicyV1) -> Result<Self, Code> {
        if policy.network.mode != NetworkMode::Off
            || !policy.network.destinations.is_empty()
            || policy.limits.output_bytes == 0
            || policy.limits.wall_ms == 0
        {
            return Err(Code::InvalidPolicy);
        }
        let (drive, parts) = path::absolute(&policy.workspace).map_err(|_| Code::InvalidPolicy)?;
        if parts.iter().any(|s| path::protected(s)) {
            return Err(Code::Denied);
        }
        let read = roots(policy.read.roots, &drive, &parts)?;
        let write = roots(policy.write.roots, &drive, &parts)?;
        let mut deny = Vec::new();
        for denied in policy.read.deny {
            let (d, named) = path::absolute(&denied).map_err(|_| Code::InvalidPolicy)?;
            if d == drive {
                if path::under(&parts, &named) {
                    return Err(Code::Denied);
                }
                if path::under(&named, &parts) {
                    deny.push(named[parts.len()..].to_vec());
                }
            }
        }
        let mut ancestors = vec![native::volume(&drive)?];
        let mut workspace = drive;
        for segment in parts {
            let parent = ancestors.last().ok_or(Code::Denied)?;
            ancestors.push(descend(parent, &segment, &mut workspace)?);
        }
        Ok(Self {
            ancestors,
            workspace,
            read,
            write,
            deny,
            limit: FILE_BYTES.min(policy.limits.output_bytes as usize),
        })
    }

    pub(crate) fn file(&self, op: FileOp) -> Result<Outcome, Code> {
        let (name, text, allowed) = match op {
            FileOp::Read { path } => (path, None, &self.read),
            FileOp::Create { path, text } => (path, Some(text), &self.write),
        };
        let parts = path::relative(&name)?;
        if !allowed.iter().any(|root| parts.starts_with(root))
            || self.deny.iter().any(|root| path::under(&parts, root))
            || parts.iter().any(|name| path::protected(name))
        {
            return Err(Code::Denied);
        }
        if text.as_ref().is_some_and(|s| s.len() > self.limit) {
            return Err(Code::FileLimit);
        }
        let (leaf, dirs) = parts.split_last().ok_or(Code::Denied)?;
        let root = self.ancestors.last().ok_or(Code::Denied)?;
        let mut held = Vec::new();
        let mut actual = self.workspace.clone();
        for dir in dirs {
            held.push(descend(held.last().unwrap_or(root), dir, &mut actual)?);
        }
        let parent = held.last().unwrap_or(root);
        push_name(&mut actual, leaf);
        if let Some(text) = text {
            // Exclusive create never truncates an existing entry. Pending deletion
            // keeps an incomplete payload from being published on an I/O error.
            let mut file = native::child(parent, leaf, Access::Create)?;
            if let Err(reason) = native::identity(&file, &actual, false) {
                native::delete_on_close(&file, true)?;
                return Err(reason);
            }
            native::delete_on_close(&file, true)?;
            file.write_all(text.as_bytes())
                .and_then(|_| file.sync_all())
                .map_err(|_| Code::Io)?;
            native::delete_on_close(&file, false)?;
            Ok(Outcome::Created {})
        } else {
            let file = native::child(parent, leaf, Access::Read)?;
            native::identity(&file, &actual, false)?;
            let mut bytes = Vec::new();
            file.take(self.limit as u64 + 1)
                .read_to_end(&mut bytes)
                .map_err(|_| Code::Io)?;
            if bytes.len() > self.limit {
                return Err(Code::FileLimit);
            }
            let text = String::from_utf8(bytes).map_err(|_| Code::InvalidText)?;
            Ok(Outcome::Text { text })
        }
    }
}

#[cfg(test)]
mod tests;
