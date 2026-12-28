use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn copied(from: &Path, to: &Path) {
    fs::create_dir_all(to).expect("the build directory is writable");
    for entry in fs::read_dir(from).expect("the Blood sources are readable") {
        let source = entry.expect("the Blood sources are readable").path();
        let name = source.file_name().expect("a source file has a name");
        fs::copy(&source, to.join(name)).expect("a Blood source is copied");
    }
}

fn found(directory: &Path) -> Option<PathBuf> {
    directory
        .ancestors()
        .map(|parent| parent.join("node_modules/.bin/blood"))
        .find(|command| command.exists())
}

fn installed(directory: &Path) -> PathBuf {
    if let Some(command) = found(directory) {
        return command;
    }
    let status = Command::new("msch")
        .arg("--prepare")
        .current_dir(directory.join("../../../.."))
        .env_remove("VPA_TOOLS")
        .status()
        .expect("msch runs");
    assert!(status.success(), "msch could not install blood: {status}");
    found(directory).expect("msch puts blood in node_modules/.bin")
}

fn cache(out: &Path) -> PathBuf {
    let name = out.to_string_lossy().replace(['/', '\\', ':'], "-");
    env::temp_dir().join("y8-rules-blood").join(name)
}

fn main() {
    println!("cargo:rerun-if-changed=lint");
    println!("cargo:rerun-if-changed=build.rs");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("linux") {
        return;
    }
    let directory = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").expect("cargo sets it"));
    let out = PathBuf::from(env::var_os("OUT_DIR").expect("cargo sets it"));
    let sources = out.join("lint");
    copied(&directory.join("lint"), &sources);
    let library = out.join("liby8_rules.a");
    let status = Command::new(installed(&directory))
        .args(["build", "--emit", "staticlib", "--release", "--symbols"])
        .args(["--rt-prefix", "y8_blood", "-o"])
        .arg(&library)
        .current_dir(&sources)
        .env("BLOOD_CACHE_DIR", cache(&out))
        .env("BLOOD_CPU", "generic")
        .status()
        .expect("blood runs");
    assert!(status.success(), "blood build failed: {status}");
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=y8_rules");
}
