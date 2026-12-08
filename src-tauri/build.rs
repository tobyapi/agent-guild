fn main() {
    if let Ok(target) = std::env::var("TARGET") {
        println!("cargo:rustc-env=GUILD_BUILD_TARGET={target}");
    }
    #[cfg(target_os = "macos")]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        let source = "native/private_search.m";
        println!("cargo:rerun-if-changed={source}");
        cc::Build::new().file(source).flag("-fobjc-arc").compile("guild_private_search");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=WebKit");
    }
    tauri_build::build();
}
