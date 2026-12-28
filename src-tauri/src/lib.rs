use std::fs;
use tauri_plugin_dialog::DialogExt;
use std::process::Command;

#[tauri::command]
async fn open_release_page(version: String) -> Result<(), String> {
    let valid = version.split('.').count() == 3
        && version.split('.').all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()));
    if !valid {
        return Err("Ungültige Release-Version.".into());
    }
    let url = format!("https://github.com/MrK235/RohrRunner/releases/tag/v{version}");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("cmd")
            .args(["/C", "start", "", &url])
            .creation_flags(0x08000000)
            .status()
            .map_err(|error| format!("Browser konnte nicht gestartet werden: {error}"))?
            .success()
            .then_some(())
            .ok_or("Browser-Start wurde vom System abgelehnt.")?;
    }
    #[cfg(target_os = "linux")]
    Command::new("xdg-open")
        .arg(&url)
        .status()
        .map_err(|error| format!("Browser konnte nicht gestartet werden: {error}"))?
        .success()
        .then_some(())
        .ok_or("Browser-Start wurde vom System abgelehnt.")?;
    Ok(())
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![save_export_file, open_release_page])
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
