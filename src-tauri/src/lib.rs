mod folder;

use folder::{Folder, Inspection, Scan};
use std::{
    fs,
    path::Path,
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::Duration,
};
use tauri::{Manager, WindowEvent};
use tauri_plugin_dialog::DialogExt;

const REPOSITORY: &str = "https://github.com/MrK235/RohrRunner";

/// Öffnet eine Adresse im Standardbrowser. Aufrufer bilden sie selbst; die Oberfläche übergibt keine freien Adressen.
fn open_in_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(0x08000000)
            .status()
            .map_err(|error| format!("Browser konnte nicht gestartet werden: {error}"))?
            .success()
            .then_some(())
            .ok_or("Browser-Start wurde vom System abgelehnt.")?;
    }
    #[cfg(target_os = "linux")]
    Command::new("xdg-open")
        .arg(url)
        .status()
        .map_err(|error| format!("Browser konnte nicht gestartet werden: {error}"))?
        .success()
        .then_some(())
        .ok_or("Browser-Start wurde vom System abgelehnt.")?;
    Ok(())
}

#[tauri::command]
async fn open_release_page(version: String) -> Result<(), String> {
    let valid = version.split('.').count() == 3
        && version.split('.').all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()));
    if !valid {
        return Err("Ungültige Release-Version.".into());
    }
    open_in_browser(&format!("{REPOSITORY}/releases/tag/v{version}"))
}

#[tauri::command]
async fn open_repository_page() -> Result<(), String> {
    open_in_browser(REPOSITORY)
}

/// Wandelt Prozentkodierung in Text um; Kopfzeilen dürfen nur ASCII enthalten.
fn decode_header(value: &str) -> String {
    let source = value.as_bytes();
    let mut bytes = Vec::with_capacity(source.len());
    let mut index = 0;
    while index < source.len() {
        let hex = (source[index] == b'%')
            .then(|| source.get(index + 1..index + 3))
            .flatten()
            .and_then(|pair| std::str::from_utf8(pair).ok())
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());
        match hex {
            Some(byte) => {
                bytes.push(byte);
                index += 3;
            }
            None => {
                bytes.push(source[index]);
                index += 1;
            }
        }
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

/// Der Dateiinhalt kommt als Rohdaten; Name und Dateityp stehen in den Kopfzeilen.
#[tauri::command]
async fn save_export_file(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<Option<String>, String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(decode_header)
            .ok_or_else(|| format!("Exportangabe fehlt: {name}"))
    };
    let default_name = header("x-default-name")?;
    let extension = header("x-extension")?;
    let data = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        // Ältere WebViews übertragen Rohdaten ersatzweise als Zahlenliste.
        tauri::ipc::InvokeBody::Json(value) => serde_json::from_value::<Vec<u8>>(value.clone())
            .map_err(|error| format!("Exportdaten sind ungültig: {error}"))?,
    };
    let selected = app
        .dialog()
        .file()
        .set_file_name(default_name)
        .add_filter(extension.to_uppercase(), &[extension.as_str()])
        .blocking_save_file();
    let Some(file_path) = selected else {
        return Ok(None);
    };
    let path = file_path
        .into_path()
        .map_err(|error| format!("Zieldatei konnte nicht bestimmt werden: {error}"))?;
    fs::write(&path, data).map_err(|error| format!("Datei konnte nicht gespeichert werden: {error}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
async fn folder_pick(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let Some(selected) = app.dialog().file().blocking_pick_folder() else {
        return Ok(None);
    };
    let path = selected
        .into_path()
        .map_err(|error| format!("Ordner konnte nicht bestimmt werden: {error}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Führt Dateizugriffe auf eigenen Threads aus: Ein weggebrochenes Netzlaufwerk kann sie minutenlang aufhalten,
/// die übrige Anwendung soll dabei bedienbar bleiben.
async fn on_folder<T: Send + 'static>(
    app: tauri::AppHandle,
    run: impl FnOnce(&Folder) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || run(&app.state::<Folder>()))
        .await
        .map_err(|error| format!("Dateizugriff abgebrochen: {error}"))?
}

#[tauri::command]
async fn folder_inspect(app: tauri::AppHandle, path: String) -> Result<Inspection, String> {
    on_folder(app, move |_| Ok(folder::inspect(Path::new(&path)))).await
}

#[tauri::command]
async fn folder_open(app: tauri::AppHandle, path: String, create: bool) -> Result<(), String> {
    on_folder(app, move |folder| folder.open(Path::new(&path), create)).await
}

#[tauri::command]
async fn folder_close(app: tauri::AppHandle) -> Result<(), String> {
    app.state::<Folder>().close();
    Ok(())
}

#[tauri::command]
async fn folder_scan(app: tauri::AppHandle) -> Result<Scan, String> {
    on_folder(app, |folder| folder.scan()).await
}

#[tauri::command]
async fn folder_read(app: tauri::AppHandle, path: String) -> Result<tauri::ipc::Response, String> {
    on_folder(app, move |folder| folder.read(&path))
        .await
        .map(tauri::ipc::Response::new)
}

/// Der Inhalt kommt wie bei Exporten als Rohdaten, der Pfad in der Kopfzeile.
#[tauri::command]
async fn folder_write(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let path = request
        .headers()
        .get("x-path")
        .and_then(|value| value.to_str().ok())
        .map(decode_header)
        .ok_or("Pfad fehlt.")?;
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        tauri::ipc::InvokeBody::Json(value) => serde_json::from_value::<Vec<u8>>(value.clone())
            .map_err(|error| format!("Daten sind ungültig: {error}"))?,
    };
    on_folder(app, move |folder| folder.write(&path, &bytes)).await
}

#[tauri::command]
async fn folder_create_new(app: tauri::AppHandle, path: String, text: String) -> Result<bool, String> {
    on_folder(app, move |folder| folder.create_new(&path, text.as_bytes())).await
}

#[tauri::command]
async fn folder_make_directory(app: tauri::AppHandle, path: String) -> Result<bool, String> {
    on_folder(app, move |folder| folder.make_directory(&path)).await
}

#[tauri::command]
async fn folder_rename(app: tauri::AppHandle, from: String, to: String) -> Result<(), String> {
    on_folder(app, move |folder| folder.rename(&from, &to)).await
}

#[tauri::command]
async fn folder_copy(app: tauri::AppHandle, from: String, to: String) -> Result<(), String> {
    on_folder(app, move |folder| folder.copy(&from, &to)).await
}

#[tauri::command]
async fn folder_discard(app: tauri::AppHandle, path: String) -> Result<(), String> {
    on_folder(app, move |folder| folder.discard(&path)).await
}

#[tauri::command]
async fn folder_lock_age(app: tauri::AppHandle, path: String) -> Result<Option<f64>, String> {
    on_folder(app, move |folder| folder.lock_age(&path)).await
}

#[tauri::command]
async fn folder_trash(app: tauri::AppHandle, path: String, label: String) -> Result<String, String> {
    on_folder(app, move |folder| folder.trash(&path, &label)).await
}

/// Schließt das Fenster, nachdem die Oberfläche die letzten Änderungen gespeichert hat.
#[tauri::command]
fn finish_close(window: tauri::Window) -> Result<(), String> {
    window.destroy().map_err(|error| error.to_string())
}

static CLOSING: AtomicBool = AtomicBool::new(false);

/// Die Oberfläche fragt erst nach, weil sich etwas nicht speichern ließ; das Fenster bleibt vorerst offen.
#[tauri::command]
fn cancel_close() {
    CLOSING.store(false, Ordering::SeqCst);
}

/// Hält das Schließen an, bis gespeichert ist. Antwortet die Oberfläche nicht, schließt das Fenster trotzdem;
/// ein zweiter Klick schließt sofort.
fn close_after_saving(window: &tauri::Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    let Some(webview) = window.app_handle().get_webview_window(window.label()) else {
        return;
    };
    if CLOSING.swap(true, Ordering::SeqCst)
        || webview.eval("window.dispatchEvent(new Event('rohrrunner-close'))").is_err()
    {
        return;
    }
    api.prevent_close();
    let window = window.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(10));
        if CLOSING.load(Ordering::SeqCst) {
            let _ = window.destroy();
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Folder::default())
        .on_window_event(close_after_saving)
        .invoke_handler(tauri::generate_handler![
            save_export_file,
            open_release_page,
            open_repository_page,
            folder_pick,
            folder_inspect,
            folder_open,
            folder_close,
            folder_scan,
            folder_read,
            folder_write,
            folder_create_new,
            folder_make_directory,
            folder_rename,
            folder_copy,
            folder_discard,
            folder_lock_age,
            folder_trash,
            finish_close,
            cancel_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running RohrRunner");
}

#[cfg(test)]
mod tests {
    use super::decode_header;

    #[test]
    fn decodes_names_with_umlauts_and_keeps_plain_percent_signs() {
        assert_eq!(decode_header("K%C3%BChlraum%20100%25.pdf"), "Kühlraum 100%.pdf");
        assert_eq!(decode_header("50% fertig"), "50% fertig");
    }
}
