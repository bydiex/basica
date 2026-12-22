use tauri_build::{AppManifest, Attributes};

fn main() {
    let comandos = AppManifest::new().commands(&["conectar"]);
    tauri_build::try_build(Attributes::new().app_manifest(comandos))
        .expect("não foi possível preparar o aplicativo");
}
