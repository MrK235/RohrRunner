//! Zugriff auf den gemeinsamen Projektordner, meist auf einem Netzlaufwerk.
//!
//! Die Oberfläche nennt nur Pfade relativ zum gewählten Ordner; alles andere wird abgewiesen. Geschrieben wird
//! über eine temporäre Datei im selben Verzeichnis, damit andere nie eine halbe Datei lesen. Endgültig gelöscht
//! werden nur Sperren, überzählige automatische Sicherungsstände und eigene temporäre Dateien, alles Übrige
//! wandert in den Papierkorb des Ordners.

use serde::Serialize;
use std::{
    collections::HashMap,
    ffi::OsStr,
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

pub const MARKER: &str = "rohrrunner-ordner.json";
const TRASH: &str = "_Papierkorb";
const HEADERS: [&str; 3] = ["kunde.json", "projekt.json", "anlage.json"];
const LOCK_SUFFIX: &str = "sperre.json";
/// Kunde, Projekt, Anlage und deren Unterordner.
const MAX_DEPTH: usize = 4;
const MAX_HEADER_BYTES: u64 = 1024 * 1024;
/// Listing-Aufträge laufen parallel, weil jede Anfrage an den Server Wartezeit kostet.
const SCAN_THREADS: usize = 8;

type Cached = (SystemTime, u64, String);

#[derive(Default)]
pub struct Folder {
    root: Mutex<Option<PathBuf>>,
    headers: Mutex<HashMap<String, Cached>>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Entry {
    pub path: String,
    pub modified: f64,
    pub size: u64,
    /// Inhalt der Kopfdateien und Bearbeitungssperren; bei allen anderen Dateien leer.
    pub text: Option<String>,
}

#[derive(Serialize, Default, Debug)]
pub struct Scan {
    pub entries: Vec<Entry>,
    /// Verzeichnisse und Kopfdateien, die sich nicht lesen ließen.
    pub problems: Vec<String>,
    /// Uhrzeit des Servers in Millisekunden, falls Bearbeitungssperren vorhanden sind.
    pub now: Option<f64>,
}

#[derive(Serialize, Default, Debug)]
pub struct Inspection {
    pub exists: bool,
    pub empty: bool,
    pub marker: Option<String>,
    pub people: Option<String>,
    pub writable: bool,
    /// Eine vorhandene Datei lässt sich nicht noch einmal anlegen; darauf beruhen die Sperren.
    pub exclusive: bool,
    /// Eine fertige Datei ersetzt die alte in einem Schritt.
    pub replaceable: bool,
    pub message: String,
}

fn text(error: io::Error) -> String {
    match error.kind() {
        io::ErrorKind::NotFound => "Datei oder Ordner wurde nicht gefunden.".into(),
        io::ErrorKind::PermissionDenied => "Keine Berechtigung für den Projektordner.".into(),
        _ => format!("Zugriff auf den Projektordner fehlgeschlagen: {error}"),
    }
}

fn millis(time: SystemTime) -> f64 {
    time.duration_since(UNIX_EPOCH)
        .map(|age| age.as_millis() as f64)
        .unwrap_or(0.0)
}

fn temporary(directory: &Path, name: &str) -> PathBuf {
    static COUNTER: AtomicUsize = AtomicUsize::new(0);
    let number = COUNTER.fetch_add(1, Ordering::Relaxed);
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|age| age.subsec_nanos())
        .unwrap_or(0);
    directory.join(format!(".{name}.{}-{number}-{nonce}.tmp", std::process::id()))
}

/// Uhrzeit des Servers, abgelesen an einer eben angelegten Datei.
fn server_time(directory: &Path) -> io::Result<SystemTime> {
    let probe = temporary(directory, "uhr");
    let now = fs::write(&probe, b"")
        .and_then(|()| fs::metadata(&probe))
        .and_then(|data| data.modified());
    let _ = fs::remove_file(&probe);
    now
}

/// Ersetzt die Zieldatei. Unter Windows scheitert das kurzzeitig, solange jemand sie gerade liest.
fn replace(from: &Path, to: &Path) -> io::Result<()> {
    let mut attempt = 0;
    loop {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(error) if attempt == 6 => {
                let _ = fs::remove_file(from);
                return Err(error);
            }
            Err(_) => {
                attempt += 1;
                thread::sleep(Duration::from_millis(40 * attempt));
            }
        }
    }
}

fn write_replacing(target: &Path, data: &[u8]) -> io::Result<()> {
    let directory = target.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let name = target.file_name().and_then(OsStr::to_str).unwrap_or("datei");
    let draft = temporary(directory, name);
    let written = (|| {
        let mut file = OpenOptions::new().write(true).create_new(true).open(&draft)?;
        file.write_all(data)?;
        file.sync_all()
    })();
    if let Err(error) = written {
        let _ = fs::remove_file(&draft);
        return Err(error);
    }
    replace(&draft, target)
}

/// Prüft einen Ordner praktisch, statt sich auf Angaben des Systems zu verlassen: NAS-Geräte weichen davon ab.
pub fn inspect(path: &Path) -> Inspection {
    let mut result = Inspection::default();
    let entries = match fs::read_dir(path) {
        Ok(entries) => entries,
        Err(error) => {
            result.message = text(error);
            return result;
        }
    };
    result.exists = true;
    result.empty = entries.flatten().all(|entry| {
        let name = entry.file_name().to_string_lossy().to_lowercase();
        name.starts_with('.') || ["thumbs.db", "desktop.ini"].contains(&name.as_str())
    });
    result.marker = fs::read_to_string(path.join(MARKER)).ok();
    result.people = fs::read_to_string(path.join("bearbeiter.json")).ok();
    let (first, second) = (temporary(path, "pruefung"), temporary(path, "pruefung"));
    let create = |file: &Path, data: &[u8]| {
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(file)
            .and_then(|mut file| file.write_all(data))
    };
    match create(&first, b"1") {
        Ok(()) => {
            result.writable = true;
            result.exclusive = matches!(create(&first, b"2"), Err(error) if error.kind() == io::ErrorKind::AlreadyExists);
            result.replaceable = create(&second, b"3").is_ok()
                && fs::rename(&second, &first).is_ok()
                && fs::read(&first).is_ok_and(|data| data == b"3");
        }
        Err(error) => result.message = text(error),
    }
    let _ = fs::remove_file(&first);
    let _ = fs::remove_file(&second);
    result
}

impl Folder {
    /// Legt fest, in welchem Ordner alle weiteren Befehle arbeiten.
    pub fn open(&self, path: &Path, create: bool) -> Result<(), String> {
        if !path.is_absolute() {
            return Err("Bitte den vollständigen Pfad des Projektordners angeben.".into());
        }
        if create && !path.exists() {
            fs::create_dir(path).map_err(text)?;
        }
        fs::read_dir(path).map_err(text)?;
        *self.root.lock().unwrap() = Some(path.to_path_buf());
        self.headers.lock().unwrap().clear();
        Ok(())
    }

    pub fn close(&self) {
        *self.root.lock().unwrap() = None;
        self.headers.lock().unwrap().clear();
    }

    fn root(&self) -> Result<PathBuf, String> {
        self.root
            .lock()
            .unwrap()
            .clone()
            .ok_or_else(|| "Kein Projektordner verbunden.".into())
    }

    /// Nur Namen innerhalb des Ordners; keine Laufwerke, keine Rücksprünge, keine Windows-Datenströme.
    fn resolve(&self, relative: &str) -> Result<PathBuf, String> {
        let valid = !relative.is_empty()
            && relative.split('/').all(|part| {
                !part.is_empty()
                    && !part.contains(['\\', ':', '\0'])
                    && matches!(Path::new(part).components().collect::<Vec<_>>()[..], [Component::Normal(_)])
            });
        if !valid {
            return Err("Ungültiger Pfad im Projektordner.".into());
        }
        Ok(self.root()?.join(relative.split('/').collect::<PathBuf>()))
    }

    pub fn read(&self, path: &str) -> Result<Vec<u8>, String> {
        fs::read(self.resolve(path)?).map_err(text)
    }

    pub fn write(&self, path: &str, data: &[u8]) -> Result<(), String> {
        write_replacing(&self.resolve(path)?, data).map_err(text)
    }

    /// Legt eine Datei nur an, wenn es sie noch nicht gibt; false, wenn jemand schneller war.
    pub fn create_new(&self, path: &str, data: &[u8]) -> Result<bool, String> {
        match OpenOptions::new().write(true).create_new(true).open(self.resolve(path)?) {
            Ok(mut file) => {
                file.write_all(data).and_then(|()| file.sync_all()).map_err(text)?;
                Ok(true)
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Ok(false),
            // Windows meldet eine Datei, die gerade gelöscht wird, als gesperrt.
            Err(error) if cfg!(windows) && error.kind() == io::ErrorKind::PermissionDenied => Ok(false),
            Err(error) => Err(text(error)),
        }
    }

    pub fn make_directory(&self, path: &str) -> Result<bool, String> {
        match fs::create_dir(self.resolve(path)?) {
            Ok(()) => Ok(true),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Ok(false),
            Err(error) => Err(text(error)),
        }
    }

    pub fn rename(&self, from: &str, to: &str) -> Result<(), String> {
        let target = self.resolve(to)?;
        if target.exists() {
            return Err("Am Ziel gibt es bereits einen Eintrag mit diesem Namen.".into());
        }
        fs::rename(self.resolve(from)?, target).map_err(text)
    }

    pub fn copy(&self, from: &str, to: &str) -> Result<(), String> {
        let data = self.read(from)?;
        self.write(to, &data)
    }

    /// Löscht endgültig, aber nur Sperren und automatische Sicherungsstände.
    pub fn discard(&self, path: &str) -> Result<(), String> {
        if !(path.ends_with(LOCK_SUFFIX) || path.contains("/Staende/") && path.ends_with("_auto.rohrrunner")) {
            return Err("Nur Sperren und automatische Sicherungsstände werden endgültig gelöscht.".into());
        }
        match fs::remove_file(self.resolve(path)?) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(text(error)),
            _ => Ok(()),
        }
    }

    /// Alter einer Sperre in Sekunden nach der Uhr des Servers: Verglichen wird mit einer eben angelegten Datei.
    pub fn lock_age(&self, path: &str) -> Result<Option<f64>, String> {
        let lock = self.resolve(path)?;
        let changed = match fs::metadata(&lock).and_then(|data| data.modified()) {
            Ok(time) => time,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(text(error)),
        };
        let now = server_time(lock.parent().unwrap_or(&lock)).map_err(text)?;
        Ok(Some(now.duration_since(changed).unwrap_or_default().as_secs_f64()))
    }

    /// Verschiebt einen Eintrag in den Papierkorb des Projektordners und nennt seinen neuen Ort.
    pub fn trash(&self, path: &str, label: &str) -> Result<String, String> {
        self.make_directory(TRASH)?;
        let source = self.resolve(path)?;
        for number in 1..1000 {
            let name = if number == 1 { label.to_string() } else { format!("{label} ({number})") };
            let target = format!("{TRASH}/{name}");
            let destination = self.resolve(&target)?;
            if !destination.exists() {
                fs::rename(&source, destination).map_err(text)?;
                return Ok(target);
            }
        }
        Err("Im Papierkorb ist kein freier Name mehr verfügbar.".into())
    }

    /// Liest alle Kopfdateien und die Namen der übrigen Projektdateien. Unveränderte Kopfdateien kommen aus dem
    /// Zwischenspeicher; dafür genügen Zeitstempel und Größe aus dem Verzeichnis.
    pub fn scan(&self) -> Result<Scan, String> {
        let root = self.root()?;
        let mut result = Scan::default();
        let mut directories = Vec::new();
        for entry in fs::read_dir(&root).map_err(text)?.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) && name != TRASH && !name.starts_with('.') {
                directories.push((entry.path(), name));
            }
        }
        let next = AtomicUsize::new(0);
        let parts = thread::scope(|scope| {
            let workers: Vec<_> = (0..SCAN_THREADS.min(directories.len()))
                .map(|_| {
                    scope.spawn(|| {
                        let mut part = Scan::default();
                        while let Some((path, name)) = directories.get(next.fetch_add(1, Ordering::Relaxed)) {
                            self.scan_directory(path, name, 1, &mut part);
                        }
                        part
                    })
                })
                .collect();
            workers.into_iter().filter_map(|worker| worker.join().ok()).collect::<Vec<_>>()
        });
        for part in parts {
            result.entries.extend(part.entries);
            result.problems.extend(part.problems);
        }
        result.entries.sort_by(|a, b| a.path.cmp(&b.path));
        // Nur mit der Uhr des Servers lässt sich beurteilen, wie alt eine Bearbeitungssperre ist.
        if result.entries.iter().any(|entry| entry.path.ends_with(&format!("/{LOCK_SUFFIX}"))) {
            result.now = server_time(&root).ok().map(millis);
        }
        Ok(result)
    }

    fn scan_directory(&self, directory: &Path, relative: &str, depth: usize, result: &mut Scan) {
        let Ok(entries) = fs::read_dir(directory) else {
            result.problems.push(relative.to_string());
            return;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let path = format!("{relative}/{name}");
            let Ok(kind) = entry.file_type() else { continue };
            if name.starts_with('.') {
                continue;
            }
            if kind.is_dir() {
                if depth < MAX_DEPTH {
                    self.scan_directory(&entry.path(), &path, depth + 1, result);
                }
                continue;
            }
            let header = HEADERS.contains(&name.as_str());
            let lock = name == LOCK_SUFFIX;
            let lower = name.to_lowercase();
            if !kind.is_file() || !(header || lower.ends_with(".rohrrunner") || lower.ends_with(".pdf") || lock) {
                continue;
            }
            let Ok(data) = entry.metadata() else { continue };
            let modified = data.modified().unwrap_or(UNIX_EPOCH);
            let content = if header {
                match self.header(&entry.path(), &path, modified, data.len()) {
                    Some(content) => Some(content),
                    None => {
                        result.problems.push(path.clone());
                        None
                    }
                }
            } else if lock && data.len() <= MAX_HEADER_BYTES {
                // Bearbeitungssperren ändern sich laufend und dürfen jederzeit verschwinden.
                fs::read_to_string(entry.path()).ok()
            } else {
                None
            };
            result.entries.push(Entry { path, modified: millis(modified), size: data.len(), text: content });
        }
    }

    fn header(&self, file: &Path, path: &str, modified: SystemTime, size: u64) -> Option<String> {
        if let Some((time, length, content)) = self.headers.lock().unwrap().get(path) {
            if *time == modified && *length == size {
                return Some(content.clone());
            }
        }
        if size > MAX_HEADER_BYTES {
            return None;
        }
        let content = fs::read_to_string(file).ok()?;
        // Eine eben erst geschriebene Datei kann sich innerhalb der Zeitauflösung des Servers noch einmal ändern.
        let settled = SystemTime::now().duration_since(modified).is_ok_and(|age| age > Duration::from_secs(5));
        if settled {
            self.headers
                .lock()
                .unwrap()
                .insert(path.to_string(), (modified, size, content.clone()));
        }
        Some(content)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    struct Temp(PathBuf);
    impl Temp {
        fn new(name: &str) -> Self {
            let path = temporary(&std::env::temp_dir(), name);
            fs::create_dir(&path).unwrap();
            Temp(path)
        }
        fn folder(&self) -> Folder {
            let folder = Folder::default();
            folder.open(&self.0, false).unwrap();
            folder
        }
        fn names(&self) -> Vec<String> {
            let mut names: Vec<_> = fs::read_dir(&self.0)
                .unwrap()
                .flatten()
                .map(|entry| entry.file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            names
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn accepts_only_paths_inside_the_folder() {
        let temp = Temp::new("pfade");
        let folder = temp.folder();
        for path in ["", "/etc/passwd", "../x", "a/../../x", "a//b", "a/", "./a", "C:/x", "a\\b", "a:strom", "a/\0"] {
            assert!(folder.write(path, b"x").is_err(), "{path:?} muss abgewiesen werden");
            assert!(folder.read(path).is_err(), "{path:?} muss abgewiesen werden");
        }
        folder.write("Bäckerei & Söhne.json", b"x").unwrap();
        assert_eq!(folder.read("Bäckerei & Söhne.json").unwrap(), b"x");
        folder.close();
        assert!(folder.read("Bäckerei & Söhne.json").is_err(), "ohne verbundenen Ordner geht nichts");
        assert!(folder.open(Path::new("relativ"), false).is_err());
    }

    #[test]
    fn replaces_files_completely_and_leaves_nothing_behind() {
        let temp = Temp::new("schreiben");
        let folder = temp.folder();
        folder.write("a.json", b"alt und lang").unwrap();
        folder.write("a.json", b"neu").unwrap();
        assert_eq!(folder.read("a.json").unwrap(), b"neu");
        assert!(folder.write("fehlt/a.json", b"x").is_err(), "fehlende Ordner entstehen nicht nebenbei");
        assert_eq!(temp.names(), ["a.json"], "keine temporären Dateien");
    }

    #[test]
    fn readers_never_see_half_written_files() {
        let temp = Temp::new("halb");
        let folder = Arc::new(temp.folder());
        folder.write("a.json", &[b'0'; 200_000]).unwrap();
        let writer = {
            let folder = folder.clone();
            thread::spawn(move || {
                for digit in 0..60u8 {
                    folder.write("a.json", &vec![b'0' + digit % 10; 200_000]).unwrap();
                }
            })
        };
        while !writer.is_finished() {
            let data = folder.read("a.json").unwrap();
            assert!(data.len() == 200_000 && data.iter().all(|byte| *byte == data[0]));
        }
        writer.join().unwrap();
    }

    #[test]
    fn only_one_of_many_creates_a_lock() {
        let temp = Temp::new("sperre");
        let folder = Arc::new(temp.folder());
        for round in 0..20 {
            let path = format!("{round}.sperre.json");
            let winners: usize = (0..8)
                .map(|_| {
                    let (folder, path) = (folder.clone(), path.clone());
                    thread::spawn(move || folder.create_new(&path, b"{}").unwrap())
                })
                .collect::<Vec<_>>()
                .into_iter()
                .map(|worker| usize::from(worker.join().unwrap()))
                .sum();
            assert_eq!(winners, 1);
        }
        assert!(folder.lock_age("0.sperre.json").unwrap().unwrap() < 60.0);
        folder.discard("0.sperre.json").unwrap();
        folder.discard("0.sperre.json").unwrap();
        assert_eq!(folder.lock_age("0.sperre.json").unwrap(), None);
        folder.write("wichtig.json", b"x").unwrap();
        assert!(folder.discard("wichtig.json").is_err());
    }

    #[test]
    fn trash_keeps_everything_and_rename_overwrites_nothing() {
        let temp = Temp::new("papierkorb");
        let folder = temp.folder();
        for _ in 0..2 {
            folder.make_directory("Kunde").unwrap();
            folder.write("Kunde/kunde.json", b"{}").unwrap();
            folder.trash("Kunde", "2026-12-29 Kunde").unwrap();
        }
        assert!(folder.read("_Papierkorb/2026-12-29 Kunde/kunde.json").is_ok());
        assert!(folder.read("_Papierkorb/2026-12-29 Kunde (2)/kunde.json").is_ok());
        folder.write("a", b"1").unwrap();
        folder.write("b", b"2").unwrap();
        assert!(folder.rename("a", "b").is_err());
        folder.copy("a", "c").unwrap();
        folder.rename("a", "d").unwrap();
        assert_eq!((folder.read("b").unwrap(), folder.read("c").unwrap(), folder.read("d").unwrap()), (b"2".to_vec(), b"1".to_vec(), b"1".to_vec()));
    }

    #[test]
    fn scan_reads_headers_and_lists_project_files() {
        let temp = Temp::new("lesen");
        let folder = temp.folder();
        for path in ["K", "K/P", "K/P/A", "K/P/A/Staende", "K/P/Grundrisse", "_Papierkorb", "_Papierkorb/K"] {
            folder.make_directory(path).unwrap();
        }
        for path in ["K/kunde.json", "K/P/projekt.json", "K/P/A/anlage.json", "K/P/A/A.rohrrunner", "K/P/A/Staende/1.rohrrunner", "K/P/Grundrisse/eg.pdf", "K/P/notiz.txt", "_Papierkorb/K/kunde.json"] {
            folder.write(path, format!("\"{path}\"").as_bytes()).unwrap();
        }
        let scan = folder.scan().unwrap();
        let paths: Vec<_> = scan.entries.iter().map(|entry| entry.path.as_str()).collect();
        assert_eq!(paths, ["K/P/A/A.rohrrunner", "K/P/A/Staende/1.rohrrunner", "K/P/A/anlage.json", "K/P/Grundrisse/eg.pdf", "K/P/projekt.json", "K/kunde.json"]);
        assert_eq!(scan.entries[5].text.as_deref(), Some("\"K/kunde.json\""));
        assert!(scan.entries[0].text.is_none(), "Rohrnetze werden für die Übersicht nicht gelesen");
        folder.write("K/kunde.json", b"\"neu\"").unwrap();
        assert_eq!(folder.scan().unwrap().entries[5].text.as_deref(), Some("\"neu\""), "Änderungen erscheinen sofort");
        fs::write(temp.0.join("K/P/projekt.json"), [0xff, 0xfe]).unwrap();
        assert_eq!(folder.scan().unwrap().problems, ["K/P/projekt.json"]);
    }

    #[test]
    fn scan_reads_editing_locks_with_the_time_of_the_server() {
        let temp = Temp::new("bearbeitung");
        let folder = temp.folder();
        fs::create_dir_all(temp.0.join("K/P/A")).unwrap();
        folder.write("K/P/A/anlage.json", b"{}").unwrap();
        assert!(folder.scan().unwrap().now.is_none(), "ohne Sperre entsteht keine Prüfdatei");
        folder.write("K/P/A/sperre.json", b"\"wer\"").unwrap();
        folder.create_new("K/P/A/anlage.sperre.json", b"kurz").unwrap();
        let scan = folder.scan().unwrap();
        let lock = &scan.entries[1];
        assert_eq!((scan.entries.len(), lock.path.as_str(), lock.text.as_deref()), (2, "K/P/A/sperre.json", Some("\"wer\"")));
        assert!((scan.now.unwrap() - lock.modified).abs() < 60_000.0);
        assert!(temp.names().iter().all(|name| !name.ends_with(".tmp")));
    }

    #[test]
    fn inspection_checks_the_folder_in_practice() {
        let temp = Temp::new("pruefen");
        let fresh = inspect(&temp.0);
        assert!(fresh.exists && fresh.empty && fresh.writable && fresh.exclusive && fresh.replaceable && fresh.marker.is_none());
        assert!(temp.names().is_empty(), "die Prüfung hinterlässt nichts");
        fs::write(temp.0.join(MARKER), "{}").unwrap();
        let used = inspect(&temp.0);
        assert!(!used.empty && used.marker.as_deref() == Some("{}"));
        let missing = inspect(&temp.0.join("fehlt"));
        assert!(!missing.exists && !missing.message.is_empty());
    }
}
