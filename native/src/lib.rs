//! Logika inti AniTidy (port dari versi TypeScript/Electron).
//! `core`-nya murni (tanpa disk atau jaringan) sehingga bisa diuji unit; sisanya lapisan disk dan jaringan.

pub mod executor;
pub mod ignore;
pub mod matcher;
pub mod net;
pub mod parser;
pub mod planner;
pub mod posters;
pub mod scanner;
pub mod service;
pub mod store;
pub mod text;
pub mod types;
pub mod watcher;
