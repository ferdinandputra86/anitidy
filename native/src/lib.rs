//! Logika inti AniTidy (port dari `src/core` dan `src/shared` versi TypeScript).
//! Murni: tidak menyentuh disk atau jaringan, jadi semuanya bisa diuji unit.

pub mod ignore;
pub mod matcher;
pub mod parser;
pub mod planner;
pub mod text;
pub mod types;
