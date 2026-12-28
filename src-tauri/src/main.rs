#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Err(error) = stickypicky_lib::run() {
        eprintln!("stickypicky could not start: {error}");
        std::process::exit(1);
    }
}
