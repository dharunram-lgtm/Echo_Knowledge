use quick_xml::events::Event;
use quick_xml::Reader;
use std::fs::File;
use std::io::{Cursor, Read, Seek};
use std::path::Path;
use zip::ZipArchive;

/// Maximum uncompressed size allowed for `word/document.xml` (50 MB).
pub const MAX_DOCX_XML_BYTES: usize = 50 * 1024 * 1024;

/// OLE2 Compound File Binary header used by encrypted/password-protected OOXML files.
const OLE2_MAGIC: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];

/// Extracts structured text (paragraphs, headings 1-6, lists, tables) from a `.docx` file on disk.
pub fn extract_docx_text(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| format!("Failed to open DOCX file: {}", e))?;

    let mut header = [0u8; 8];
    let n = file
        .read(&mut header)
        .map_err(|e| format!("Failed to read DOCX header: {}", e))?;
    if n == 8 && header == OLE2_MAGIC {
        return Err(
            "This DOCX file appears to be encrypted or password-protected. Please remove password protection before importing."
                .to_string(),
        );
    }

    file.rewind()
        .map_err(|e| format!("Failed to rewind DOCX file: {}", e))?;

    extract_docx_from_reader(file)
}

/// Extracts structured text from in-memory `.docx` bytes.
pub fn extract_docx_text_from_bytes(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() >= 8 && bytes[..8] == OLE2_MAGIC {
        return Err(
            "This DOCX file appears to be encrypted or password-protected. Please remove password protection before importing."
                .to_string(),
        );
    }

    extract_docx_from_reader(Cursor::new(bytes))
}

fn extract_docx_from_reader<R: Read + Seek>(reader: R) -> Result<String, String> {
    let mut archive = ZipArchive::new(reader)
        .map_err(|e| format!("Invalid or corrupted DOCX archive: {}", e))?;

    let entry = archive.by_name("word/document.xml").map_err(|e| match e {
        zip::result::ZipError::FileNotFound => {
            "Invalid DOCX structure: missing 'word/document.xml'.".to_string()
        }
        other => format!("Failed to read 'word/document.xml' from DOCX: {}", other),
    })?;

    if entry.size() > MAX_DOCX_XML_BYTES as u64 {
        return Err(format!(
            "DOCX 'word/document.xml' exceeds the {} MB uncompressed size limit.",
            MAX_DOCX_XML_BYTES / (1024 * 1024)
        ));
    }

    let mut xml_bytes = Vec::new();
    entry
        .take((MAX_DOCX_XML_BYTES + 1) as u64)
        .read_to_end(&mut xml_bytes)
        .map_err(|e| format!("Failed to decompress 'word/document.xml': {}", e))?;

    if xml_bytes.len() > MAX_DOCX_XML_BYTES {
        return Err(format!(
            "DOCX 'word/document.xml' exceeds the {} MB uncompressed size limit.",
            MAX_DOCX_XML_BYTES / (1024 * 1024)
        ));
    }

    parse_document_xml(&xml_bytes)
}

fn parse_document_xml(xml_bytes: &[u8]) -> Result<String, String> {
    let mut reader = Reader::from_reader(xml_bytes);
    reader.config_mut().trim_text(false);

    let mut blocks: Vec<String> = Vec::new();

    // Paragraph state
    let mut in_paragraph = false;
    let mut current_para = String::new();
    let mut heading_level: Option<u8> = None;
    let mut is_list_item = false;
    let mut list_level: usize = 0;
    let mut in_text = false;

    // Table state
    let mut table_depth: usize = 0;
    let mut table_rows: Vec<Vec<String>> = Vec::new();
    let mut current_row: Vec<String> = Vec::new();
    let mut current_cell_paras: Vec<String> = Vec::new();
    let mut in_cell = false;

    let mut buf = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => {
                let name = e.local_name();
                match name.as_ref() {
                    "tbl" => {
                        if table_depth == 0 {
                            table_rows.clear();
                        }
                        table_depth += 1;
                    }
                    "tr" if table_depth == 1 => {
                        current_row.clear();
                    }
                    "tc" if table_depth == 1 => {
                        in_cell = true;
                        current_cell_paras.clear();
                    }
                    "p" => {
                        in_paragraph = true;
                        current_para.clear();
                        heading_level = None;
                        is_list_item = false;
                        list_level = 0;
                    }
                    "numPr" if in_paragraph => {
                        is_list_item = true;
                    }
                    "t" if in_paragraph => {
                        in_text = true;
                    }
                    "pStyle" if in_paragraph => {
                        heading_level = parse_heading_style(e);
                    }
                    "ilvl" if in_paragraph && is_list_item => {
                        if let Some(val) = get_attr_value(e, "val") {
                            list_level = val.parse::<usize>().unwrap_or(0).min(8);
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Empty(ref e)) => {
                let name = e.local_name();
                match name.as_ref() {
                    "pStyle" if in_paragraph => {
                        heading_level = parse_heading_style(e);
                    }
                    "ilvl" if in_paragraph && is_list_item => {
                        if let Some(val) = get_attr_value(e, "val") {
                            list_level = val.parse::<usize>().unwrap_or(0).min(8);
                        }
                    }
                    "br" if in_paragraph => {
                        current_para.push('\n');
                    }
                    "tab" if in_paragraph => {
                        current_para.push('\t');
                    }
                    _ => {}
                }
            }
            Ok(Event::Text(ref e)) if in_text && in_paragraph => {
                current_para.push_str(e.as_ref());
            }
            Ok(Event::GeneralRef(ref e)) if in_text && in_paragraph => {
                match e.as_ref() {
                    "amp" => current_para.push('&'),
                    "lt" => current_para.push('<'),
                    "gt" => current_para.push('>'),
                    "quot" => current_para.push('"'),
                    "apos" => current_para.push('\''),
                    other => {
                        if let Some(ch) = parse_numeric_entity(other) {
                            current_para.push(ch);
                        }
                    }
                }
            }
            Ok(Event::End(ref e)) => {
                let name = e.local_name();
                match name.as_ref() {
                    "t" => {
                        in_text = false;
                    }
                    "p" => {
                        let trimmed = current_para.trim();
                        if !trimmed.is_empty() {
                            if in_cell && table_depth == 1 {
                                current_cell_paras.push(trimmed.to_string());
                            } else if let Some(level) = heading_level {
                                let hashes = "#".repeat(level as usize);
                                blocks.push(format!("{} {}", hashes, trimmed));
                            } else if is_list_item {
                                let indent = "  ".repeat(list_level);
                                blocks.push(format!("{}- {}", indent, trimmed));
                            } else {
                                blocks.push(trimmed.to_string());
                            }
                        }
                        in_paragraph = false;
                        current_para.clear();
                    }
                    "tc" if table_depth == 1 => {
                        let cell_text = current_cell_paras
                            .join(" ")
                            .replace('|', "\\|")
                            .replace('\n', " ");
                        current_row.push(cell_text);
                        in_cell = false;
                        current_cell_paras.clear();
                    }
                    "tr" if table_depth == 1 => {
                        if !current_row.is_empty() {
                            table_rows.push(std::mem::take(&mut current_row));
                        }
                    }
                    "tbl" => {
                        if table_depth == 1 && !table_rows.is_empty() {
                            blocks.push(format_markdown_table(&table_rows));
                            table_rows.clear();
                        }
                        table_depth = table_depth.saturating_sub(1);
                    }
                    _ => {}
                }
            }
            Ok(Event::Eof) => break,
            Err(e) => {
                return Err(format!("Malformed DOCX XML at position {}: {}", reader.error_position(), e));
            }
            _ => {}
        }
        buf.clear();
    }

    Ok(blocks.join("\n\n"))
}

fn get_attr_value(
    e: &quick_xml::events::BytesStart<'_>,
    target_local_name: &str,
) -> Option<String> {
    for attr in e.attributes().flatten() {
        if attr.key.local_name().as_ref() == target_local_name {
            if let Ok(val) = attr.normalized_value(quick_xml::XmlVersion::default()) {
                return Some(val.into_owned());
            }
        }
    }
    None
}

fn parse_heading_style(e: &quick_xml::events::BytesStart<'_>) -> Option<u8> {
    let val = get_attr_value(e, "val")?;
    let lower = val.to_ascii_lowercase();
    match lower.as_str() {
        "title" | "heading1" => Some(1),
        "subtitle" | "heading2" => Some(2),
        "heading3" => Some(3),
        "heading4" => Some(4),
        "heading5" => Some(5),
        "heading6" => Some(6),
        _ => None,
    }
}

fn parse_numeric_entity(entity: &str) -> Option<char> {
    if let Some(hex) = entity.strip_prefix("#x").or_else(|| entity.strip_prefix("#X")) {
        u32::from_str_radix(hex, 16).ok().and_then(char::from_u32)
    } else if let Some(dec) = entity.strip_prefix('#') {
        dec.parse::<u32>().ok().and_then(char::from_u32)
    } else {
        None
    }
}

fn format_markdown_table(rows: &[Vec<String>]) -> String {
    let col_count = rows.iter().map(|r| r.len()).max().unwrap_or(0);
    if col_count == 0 {
        return String::new();
    }

    let mut lines = Vec::with_capacity(rows.len() + 1);
    for (idx, row) in rows.iter().enumerate() {
        let mut padded = row.clone();
        padded.resize(col_count, String::new());
        lines.push(format!("| {} |", padded.join(" | ")));
        if idx == 0 {
            let sep = vec!["---"; col_count].join(" | ");
            lines.push(format!("| {} |", sep));
        }
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn build_test_docx(document_xml: &str) -> Vec<u8> {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut zip = ZipWriter::new(&mut buf);
            let options = SimpleFileOptions::default();
            zip.start_file("word/document.xml", options).unwrap();
            zip.write_all(document_xml.as_bytes()).unwrap();
            zip.finish().unwrap();
        }
        buf.into_inner()
    }

    #[test]
    fn test_basic_paragraphs_and_line_breaks_tabs() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:r><w:t>First paragraph.</w:t></w:r></w:p>
            <w:p><w:r><w:t>Line one</w:t><w:br/><w:t>Line two</w:t><w:tab/><w:t>Tabbed</w:t></w:r></w:p>
          </w:body>
        </w:document>"#;

        let bytes = build_test_docx(xml);
        let text = extract_docx_text_from_bytes(&bytes).unwrap();
        assert_eq!(text, "First paragraph.\n\nLine one\nLine two\tTabbed");
    }

    #[test]
    fn test_headings_1_to_6() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>H1</w:t></w:r></w:p>
            <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>H2</w:t></w:r></w:p>
            <w:p><w:pPr><w:pStyle w:val="Heading6"/></w:pPr><w:r><w:t>H6</w:t></w:r></w:p>
          </w:body>
        </w:document>"#;

        let bytes = build_test_docx(xml);
        let text = extract_docx_text_from_bytes(&bytes).unwrap();
        assert_eq!(text, "# H1\n\n## H2\n\n###### H6");
    }

    #[test]
    fn test_tables_markdown_formatting() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:tbl>
              <w:tr>
                <w:tc><w:p><w:r><w:t>Name</w:t></w:r></w:p></w:tc>
                <w:tc><w:p><w:r><w:t>Role</w:t></w:r></w:p></w:tc>
              </w:tr>
              <w:tr>
                <w:tc><w:p><w:r><w:t>ECHO</w:t></w:r></w:p></w:tc>
                <w:tc><w:p><w:r><w:t>Knowledge OS</w:t></w:r></w:p></w:tc>
              </w:tr>
            </w:tbl>
          </w:body>
        </w:document>"#;

        let bytes = build_test_docx(xml);
        let text = extract_docx_text_from_bytes(&bytes).unwrap();
        assert_eq!(text, "| Name | Role |\n| --- | --- |\n| ECHO | Knowledge OS |");
    }

    #[test]
    fn test_lists_and_nesting() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Top item</w:t></w:r></w:p>
            <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Nested item</w:t></w:r></w:p>
          </w:body>
        </w:document>"#;

        let bytes = build_test_docx(xml);
        let text = extract_docx_text_from_bytes(&bytes).unwrap();
        assert_eq!(text, "- Top item\n\n  - Nested item");
    }

    #[test]
    fn test_unicode_and_xml_entities() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body>
            <w:p><w:r><w:t>R&amp;D &lt;2026&gt; — café 日本語 🚀</w:t></w:r></w:p>
          </w:body>
        </w:document>"#;

        let bytes = build_test_docx(xml);
        let text = extract_docx_text_from_bytes(&bytes).unwrap();
        assert_eq!(text, "R&D <2026> — café 日本語 🚀");
    }

    #[test]
    fn test_empty_document() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
          <w:body><w:p/></w:body>
        </w:document>"#;

        let bytes = build_test_docx(xml);
        let text = extract_docx_text_from_bytes(&bytes).unwrap();
        assert_eq!(text, "");
    }

    #[test]
    fn test_corrupted_and_encrypted_documents() {
        let err_zip = extract_docx_text_from_bytes(b"not a zip file").unwrap_err();
        assert!(err_zip.contains("Invalid or corrupted DOCX archive"));

        let mut ole2 = vec![0u8; 16];
        ole2[..8].copy_from_slice(&OLE2_MAGIC);
        let err_enc = extract_docx_text_from_bytes(&ole2).unwrap_err();
        assert!(err_enc.contains("encrypted or password-protected"));
    }

    #[test]
    fn test_missing_document_xml() {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut zip = ZipWriter::new(&mut buf);
            zip.start_file("[Content_Types].xml", SimpleFileOptions::default())
                .unwrap();
            zip.write_all(b"<Types/>").unwrap();
            zip.finish().unwrap();
        }
        let err = extract_docx_text_from_bytes(&buf.into_inner()).unwrap_err();
        assert!(err.contains("missing 'word/document.xml'"));
    }
}
