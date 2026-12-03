use std::path::{Path, PathBuf};

pub fn policy_path(dir: &Path) -> PathBuf {
    let long = dir.canonicalize().unwrap();
    #[cfg(windows)]
    {
        // The broker accepts ordinary long drive paths, including for runner TEMP.
        PathBuf::from(long.to_str().unwrap().strip_prefix(r"\\?\").unwrap())
    }
    #[cfg(not(windows))]
    long
}
