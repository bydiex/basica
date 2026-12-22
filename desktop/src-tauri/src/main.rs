#![windows_subsystem = "windows"]

use std::time::Duration;

use tauri::{
    App, Manager, Theme, Url, WebviewUrl, WebviewWindowBuilder,
    webview::{Color, NewWindowResponse, PageLoadEvent},
};
use tauri_plugin_window_state::StateFlags;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

/// Endereço do aplicativo, sem barra no fim.
/// BASICA_URL é lida só na compilação, para gerar um executável de teste.
const ENDERECO: &str = match option_env!("BASICA_URL") {
    Some(endereco) => endereco,
    None => "https://basica.bydiex.com",
};
const PAGINA_LOCAL: &str = "http://tauri.localhost";
const JANELA: &str = "principal";

/// Devolve o endereço quando o servidor responde. O erro diz qual aviso mostrar.
#[tauri::command(async)]
fn conectar() -> Result<&'static str, &'static str> {
    let tls = TlsConfig::builder()
        .provider(TlsProvider::NativeTls)
        .root_certs(RootCerts::PlatformVerifier)
        .build();
    let agente = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(8)))
        .http_status_as_error(false)
        .max_redirects(0)
        .tls_config(tls)
        .build()
        .new_agent();

    let mut resposta = agente
        .get(format!("{ENDERECO}/api/health"))
        .call()
        .map_err(|_| "sem-internet")?;
    let corpo = resposta.body_mut().read_to_string().unwrap_or_default();
    if resposta.status().is_success() && corpo.contains("\"ok\":true") {
        Ok(ENDERECO)
    } else {
        Err("fora-do-ar")
    }
}

fn abrir_no_navegador(url: &Url) {
    if matches!(url.scheme(), "http" | "https") {
        let url = url.to_string();
        std::thread::spawn(move || open::that_detached(url));
    }
}

fn criar_janela(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let site = Url::parse(ENDERECO)?.origin();
    let local = Url::parse(PAGINA_LOCAL)?.origin();
    let versao = &app.package_info().version;
    let marca = format!(
        "if (location.origin === '{}') Object.defineProperty(window, '__BASICA_DESKTOP__', \
         {{ value: Object.freeze({{ version: '{versao}' }}) }})",
        site.ascii_serialization()
    );

    let janela = WebviewWindowBuilder::new(app, JANELA, WebviewUrl::default())
        .title("Básica")
        .inner_size(1280.0, 820.0)
        .min_inner_size(380.0, 600.0)
        .center()
        .visible(false)
        .zoom_hotkeys_enabled(true)
        // sem isto o Windows não entrega à página os arquivos arrastados
        .disable_drag_drop_handler()
        .initialization_script(marca)
        .on_navigation(move |url| {
            // a aprovação do acesso precisa da sessão que está no navegador
            let aprovacao = url.path().trim_end_matches('/') == "/entrar-no-aplicativo";
            let fica = url.origin() == local || (url.origin() == site && !aprovacao);
            if !fica {
                abrir_no_navegador(url);
            }
            fica
        })
        .on_new_window(|url, _| {
            abrir_no_navegador(&url);
            NewWindowResponse::Deny
        })
        .on_page_load(|janela, carga| {
            if carga.event() == PageLoadEvent::Finished && !janela.is_visible().unwrap_or(false) {
                let _ = janela.show();
            }
        })
        .build()?;

    let fundo = match janela.theme()? {
        Theme::Dark => Color(0x17, 0x17, 0x17, 0xff),
        _ => Color(0xff, 0xff, 0xff, 0xff),
    };
    janela.set_background_color(Some(fundo))?;
    Ok(())
}

fn main() {
    let lembrar = StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED;

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(janela) = app.get_webview_window(JANELA) {
                let _ = janela.unminimize();
                let _ = janela.show();
                let _ = janela.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(lembrar)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![conectar])
        .setup(|app| criar_janela(app))
        .run(tauri::generate_context!())
        .expect("a Básica não conseguiu abrir");
}
