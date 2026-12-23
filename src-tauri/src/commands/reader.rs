use chrono::Utc;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;
use tauri::State;

use crate::database::{self, AppStorage};

/// Maximum document byte size served to the in-app reader (100 MB).
/// Protects against unbounded memory allocation when loading raw PDF/text bytes.
pub const MAX_READ_DOCUMENT_BYTES: u64 = 100 * 1024 * 1024;

const READING_POSITION_KEY_PREFIX: &str = "reader_pos:";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReadingPosition {
    pub version: u32,
    pub format: String,
    #[serde(default)]
    pub page: Option<u32>,
    #[serde(default)]
    pub scroll_top: Option<f64>,
    #[serde(default)]
    pub zoom: Option<f64>,
    pub updated_at: String,
}

#[tauri::command]
pub fn read_document_bytes(
    storage: State<AppStorage>,
    document_id: String,
) -> Result<tauri::ipc::Response, String> {
    let conn = storage.conn.lock().map_err(|e| e.to_string())?;
    let bytes = read_document_bytes_internal(&conn, &storage.documents_dir, &document_id)?;
    Ok(tauri::ipc::Response::new(bytes))
}

pub fn read_document_bytes_internal(
    conn: &Connection,
    documents_dir: &Path,
    document_id: &str,
) -> Result<Vec<u8>, String> {
    validate_document_id(document_id)?;

    let doc = database::get_document_by_id(conn, document_id)
        .map_err(|e| format!("Failed to query document metadata: {}", e))?
        .ok_or_else(|| "Document not found.".to_string())?;

    let canonical_root = fs::canonicalize(documents_dir)
        .map_err(|_| "Managed document storage directory is unavailable.".to_string())?;

    let target_path = Path::new(&doc.stored_path);
    let canonical_target = fs::canonicalize(target_path)
        .map_err(|_| "Document file is missing or inaccessible.".to_string())?;

    // Component-aware containment check (prevents sibling-prefix and symlink escapes)
    if !canonical_target.starts_with(&canonical_root) {
        return Err("Access denied: document path is outside managed storage.".to_string());
    }

    if !canonical_target.is_file() {
        return Err("Document target is not a regular file.".to_string());
    }

    let file = File::open(&canonical_target)
        .map_err(|_| "Failed to open document file for reading.".to_string())?;

    let metadata = file
        .metadata()
        .map_err(|_| "Failed to inspect document file metadata.".to_string())?;

    if metadata.len() > MAX_READ_DOCUMENT_BYTES {
        return Err(format!(
            "Document exceeds the {} MB reader size limit.",
            MAX_READ_DOCUMENT_BYTES / (1024 * 1024)
        ));
    }

    let mut buffer = Vec::with_capacity(metadata.len() as usize);
    file.take(MAX_READ_DOCUMENT_BYTES + 1)
        .read_to_end(&mut buffer)
        .map_err(|_| "Failed to read document bytes.".to_string())?;

    if buffer.len() as u64 > MAX_READ_DOCUMENT_BYTES {
        return Err(format!(
            "Document exceeds the {} MB reader size limit.",
            MAX_READ_DOCUMENT_BYTES / (1024 * 1024)
        ));
    }

    Ok(buffer)
}

#[tauri::command]
pub fn get_reading_position(
    storage: State<AppStorage>,
    document_id: String,
) -> Result<Option<ReadingPosition>, String> {
    let conn = storage.conn.lock().map_err(|e| e.to_string())?;
    get_reading_position_internal(&conn, &document_id)
}

#[tauri::command]
pub fn save_reading_position(
    storage: State<AppStorage>,
    document_id: String,
    position: ReadingPosition,
) -> Result<(), String> {
    let conn = storage.conn.lock().map_err(|e| e.to_string())?;
    save_reading_position_internal(&conn, &document_id, position)
}

#[tauri::command]
pub fn clear_reading_position(
    storage: State<AppStorage>,
    document_id: String,
) -> Result<(), String> {
    let conn = storage.conn.lock().map_err(|e| e.to_string())?;
    clear_reading_position_internal(&conn, &document_id)
}

fn validate_document_id(document_id: &str) -> Result<(), String> {
    if document_id.is_empty()
        || document_id.len() > 128
        || document_id.chars().any(|c| c.is_control() || c == '/' || c == '\\')
    {
        return Err("Invalid document ID.".to_string());
    }
    Ok(())
}

fn reading_position_key(document_id: &str) -> Result<String, String> {
    validate_document_id(document_id)?;
    Ok(format!("{}{}", READING_POSITION_KEY_PREFIX, document_id))
}

fn validate_reading_position(pos: &ReadingPosition) -> Result<(), String> {
    if !matches!(pos.format.as_str(), "pdf" | "markdown" | "txt" | "docx" | "html") {
        return Err(format!("Unsupported reader format '{}'.", pos.format));
    }

    if let Some(page) = pos.page {
        if page < 1 {
            return Err("Page number must be at least 1.".to_string());
        }
    }

    if let Some(scroll_top) = pos.scroll_top {
        if !scroll_top.is_finite() || scroll_top < 0.0 {
            return Err("Scroll position must be a non-negative finite number.".to_string());
        }
    }

    if let Some(zoom) = pos.zoom {
        if !zoom.is_finite() || !(25.0..=500.0).contains(&zoom) {
            return Err("Zoom must be between 25% and 500%.".to_string());
        }
    }

    Ok(())
}

pub fn get_reading_position_internal(
    conn: &Connection,
    document_id: &str,
) -> Result<Option<ReadingPosition>, String> {
    let key = reading_position_key(document_id)?;
    let raw_opt = database::get_app_setting(conn, &key)
        .map_err(|e| format!("Failed to read saved reading position: {}", e))?;

    let Some(raw) = raw_opt else {
        return Ok(None);
    };

    match serde_json::from_str::<ReadingPosition>(&raw) {
        Ok(pos) if validate_reading_position(&pos).is_ok() => Ok(Some(pos)),
        _ => Ok(None),
    }
}

pub fn save_reading_position_internal(
    conn: &Connection,
    document_id: &str,
    mut position: ReadingPosition,
) -> Result<(), String> {
    let key = reading_position_key(document_id)?;

    let exists = database::get_document_by_id(conn, document_id)
        .map_err(|e| format!("Failed to verify document existence: {}", e))?
        .is_some();
    if !exists {
        return Err("Cannot save reading position for unknown document.".to_string());
    }

    validate_reading_position(&position)?;
    if position.version == 0 {
        position.version = 1;
    }
    if position.updated_at.trim().is_empty() {
        position.updated_at = Utc::now().to_rfc3339();
    }

    let serialized = serde_json::to_string(&position)
        .map_err(|e| format!("Failed to serialize reading position: {}", e))?;

    database::set_app_setting(conn, &key, &serialized)
        .map_err(|e| format!("Failed to persist reading position: {}", e))?;

    Ok(())
}

pub fn clear_reading_position_internal(
    conn: &Connection,
    document_id: &str,
) -> Result<(), String> {
    let key = reading_position_key(document_id)?;
    database::delete_app_setting(conn, &key)
        .map_err(|e| format!("Failed to clear reading position: {}", e))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::migrations::run_migrations;
    use crate::database::DocumentRecord;
    use sha2::{Digest, Sha256};
    use std::path::PathBuf;
    use uuid::Uuid;

    struct TempTestDir(PathBuf);

    impl TempTestDir {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("echo_reader_test_{}", Uuid::new_v4()));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempTestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn setup_test_env() -> (Connection, TempTestDir) {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        run_migrations(&conn).unwrap();
        let dir = TempTestDir::new();
        (conn, dir)
    }

    fn insert_doc_record(conn: &Connection, id: &str, stored_path: &Path, file_type: &str) {
        let now = Utc::now().to_rfc3339();
        let doc = DocumentRecord {
            id: id.to_string(),
            filename: format!("{}.{}", id, file_type),
            original_path: format!("/orig/{}.{}", id, file_type),
            stored_path: stored_path.to_string_lossy().to_string(),
            file_type: file_type.to_string(),
            file_size: 16,
            extracted_text: "test".to_string(),
            content_hash: format!("hash-{}", id),
            imported_at: now.clone(),
            updated_at: now,
            source_url: None,
            author: None,
            favicon_url: None,
            metadata_json: None,
        };
        database::insert_document(conn, &doc).unwrap();
    }

    #[test]
    fn test_read_document_bytes_valid_and_unchanged() {
        let (conn, dir) = setup_test_env();
        let file_path = dir.path().join("doc-1.pdf");
        let payload = b"%PDF-1.4\nhello world\n";
        fs::write(&file_path, payload).unwrap();

        let mut hasher_before = Sha256::new();
        hasher_before.update(payload);
        let hash_before = hex::encode(hasher_before.finalize());

        insert_doc_record(&conn, "doc-1", &file_path, "pdf");

        let read_bytes = read_document_bytes_internal(&conn, dir.path(), "doc-1").unwrap();
        assert_eq!(read_bytes, payload);

        let disk_after = fs::read(&file_path).unwrap();
        let mut hasher_after = Sha256::new();
        hasher_after.update(&disk_after);
        assert_eq!(hex::encode(hasher_after.finalize()), hash_before);
    }

    #[test]
    fn test_read_document_bytes_unknown_and_missing() {
        let (conn, dir) = setup_test_env();
        let err_unknown = read_document_bytes_internal(&conn, dir.path(), "missing-id").unwrap_err();
        assert!(err_unknown.contains("Document not found"));

        let missing_file = dir.path().join("nope.pdf");
        insert_doc_record(&conn, "doc-missing", &missing_file, "pdf");
        let err_missing = read_document_bytes_internal(&conn, dir.path(), "doc-missing").unwrap_err();
        assert!(err_missing.contains("missing or inaccessible"));
    }

    #[test]
    fn test_read_document_bytes_rejects_traversal_and_outside_dir() {
        let (conn, dir) = setup_test_env();
        let err_id = read_document_bytes_internal(&conn, dir.path(), "../secret").unwrap_err();
        assert!(err_id.contains("Invalid document ID"));

        let outside_dir = TempTestDir::new();
        let outside_file = outside_dir.path().join("outside.txt");
        fs::write(&outside_file, b"secret").unwrap();
        insert_doc_record(&conn, "doc-outside", &outside_file, "txt");

        let err_outside = read_document_bytes_internal(&conn, dir.path(), "doc-outside").unwrap_err();
        assert!(err_outside.contains("outside managed storage"));
    }

    #[test]
    fn test_read_document_bytes_rejects_oversized_file() {
        let (conn, dir) = setup_test_env();
        let big_file = dir.path().join("huge.txt");
        let f = File::create(&big_file).unwrap();
        f.set_len(MAX_READ_DOCUMENT_BYTES + 1).unwrap();
        insert_doc_record(&conn, "doc-huge", &big_file, "txt");

        let err = read_document_bytes_internal(&conn, dir.path(), "doc-huge").unwrap_err();
        assert!(err.contains("size limit"));
    }

    #[test]
    fn test_reading_position_lifecycle_and_validation() {
        let (conn, dir) = setup_test_env();
        database::set_app_setting(&conn, "unrelated_setting", "keep-me").unwrap();

        let p1 = dir.path().join("a.pdf");
        let p2 = dir.path().join("b.md");
        let p3 = dir.path().join("c.txt");
        let p4 = dir.path().join("d.docx");
        let p5 = dir.path().join("e.html");
        insert_doc_record(&conn, "doc-pdf", &p1, "pdf");
        insert_doc_record(&conn, "doc-md", &p2, "md");
        insert_doc_record(&conn, "doc-txt", &p3, "txt");
        insert_doc_record(&conn, "doc-docx", &p4, "docx");
        insert_doc_record(&conn, "doc-html", &p5, "html");

        let pos_html = ReadingPosition {
            version: 1,
            format: "html".to_string(),
            page: None,
            scroll_top: Some(150.25),
            zoom: Some(110.0),
            updated_at: "".to_string(),
        };
        save_reading_position_internal(&conn, "doc-html", pos_html).unwrap();
        let loaded_html = get_reading_position_internal(&conn, "doc-html").unwrap().unwrap();
        assert_eq!(loaded_html.format, "html");
        assert_eq!(loaded_html.scroll_top, Some(150.25));
        assert_eq!(loaded_html.zoom, Some(110.0));

        let pos_docx = ReadingPosition {
            version: 1,
            format: "docx".to_string(),
            page: None,
            scroll_top: Some(215.5),
            zoom: Some(120.0),
            updated_at: "".to_string(),
        };
        save_reading_position_internal(&conn, "doc-docx", pos_docx).unwrap();
        let loaded_docx = get_reading_position_internal(&conn, "doc-docx").unwrap().unwrap();
        assert_eq!(loaded_docx.format, "docx");
        assert_eq!(loaded_docx.scroll_top, Some(215.5));
        assert_eq!(loaded_docx.zoom, Some(120.0));

        let pos_pdf = ReadingPosition {
            version: 1,
            format: "pdf".to_string(),
            page: Some(4),
            scroll_top: Some(120.5),
            zoom: Some(125.0),
            updated_at: "".to_string(),
        };
        save_reading_position_internal(&conn, "doc-pdf", pos_pdf).unwrap();

        let pos_md = ReadingPosition {
            version: 1,
            format: "markdown".to_string(),
            page: None,
            scroll_top: Some(340.0),
            zoom: Some(100.0),
            updated_at: "".to_string(),
        };
        save_reading_position_internal(&conn, "doc-md", pos_md).unwrap();

        let pos_txt = ReadingPosition {
            version: 1,
            format: "txt".to_string(),
            page: None,
            scroll_top: Some(80.0),
            zoom: None,
            updated_at: "".to_string(),
        };
        save_reading_position_internal(&conn, "doc-txt", pos_txt).unwrap();

        assert_eq!(get_reading_position_internal(&conn, "doc-pdf").unwrap().unwrap().page, Some(4));
        assert_eq!(get_reading_position_internal(&conn, "doc-md").unwrap().unwrap().scroll_top, Some(340.0));
        assert_eq!(get_reading_position_internal(&conn, "doc-txt").unwrap().unwrap().scroll_top, Some(80.0));

        // Invalid values rejected
        assert!(save_reading_position_internal(&conn, "doc-txt", ReadingPosition {
            version: 1, format: "txt".to_string(), page: None, scroll_top: Some(-1.0), zoom: None, updated_at: "".to_string()
        }).is_err());
        assert!(save_reading_position_internal(&conn, "doc-pdf", ReadingPosition {
            version: 1, format: "pdf".to_string(), page: Some(1), scroll_top: None, zoom: Some(900.0), updated_at: "".to_string()
        }).is_err());

        // Malformed JSON handled gracefully
        database::set_app_setting(&conn, "reader_pos:doc-txt", "{bad json").unwrap();
        assert_eq!(get_reading_position_internal(&conn, "doc-txt").unwrap(), None);

        // Clear position & preserve unrelated setting
        clear_reading_position_internal(&conn, "doc-pdf").unwrap();
        assert_eq!(get_reading_position_internal(&conn, "doc-pdf").unwrap(), None);
        assert_eq!(database::get_app_setting(&conn, "unrelated_setting").unwrap().as_deref(), Some("keep-me"));
    }
}
