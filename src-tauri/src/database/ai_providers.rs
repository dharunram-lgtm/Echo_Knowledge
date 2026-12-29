use chrono::Utc;
use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AiProviderConfigRow {
    pub provider_id: String,
    pub enabled: bool,
    pub base_endpoint: String,
    pub selected_model: String,
    pub timeout_seconds: u64,
    pub preferences_json: String,
    pub updated_at: String,
}

pub fn list_ai_provider_configs(conn: &Connection) -> Result<Vec<AiProviderConfigRow>> {
    let mut stmt = conn.prepare(
        "SELECT provider_id, enabled, base_endpoint, selected_model, timeout_seconds, preferences_json, updated_at
         FROM ai_provider_configs
         ORDER BY provider_id ASC;",
    )?;

    let rows = stmt.query_map([], |row| {
        let enabled_int: i64 = row.get(1)?;
        let timeout_int: i64 = row.get(4)?;
        Ok(AiProviderConfigRow {
            provider_id: row.get(0)?,
            enabled: enabled_int != 0,
            base_endpoint: row.get(2)?,
            selected_model: row.get(3)?,
            timeout_seconds: timeout_int.clamp(5, 300) as u64,
            preferences_json: row.get(5)?,
            updated_at: row.get(6)?,
        })
    })?;

    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn get_ai_provider_config(
    conn: &Connection,
    provider_id: &str,
) -> Result<Option<AiProviderConfigRow>> {
    let mut stmt = conn.prepare(
        "SELECT provider_id, enabled, base_endpoint, selected_model, timeout_seconds, preferences_json, updated_at
         FROM ai_provider_configs
         WHERE provider_id = ?1;",
    )?;

    let mut rows = stmt.query([provider_id])?;
    if let Some(row) = rows.next()? {
        let enabled_int: i64 = row.get(1)?;
        let timeout_int: i64 = row.get(4)?;
        Ok(Some(AiProviderConfigRow {
            provider_id: row.get(0)?,
            enabled: enabled_int != 0,
            base_endpoint: row.get(2)?,
            selected_model: row.get(3)?,
            timeout_seconds: timeout_int.clamp(5, 300) as u64,
            preferences_json: row.get(5)?,
            updated_at: row.get(6)?,
        }))
    } else {
        Ok(None)
    }
}

pub fn upsert_ai_provider_config(
    conn: &Connection,
    provider_id: &str,
    enabled: bool,
    base_endpoint: &str,
    selected_model: &str,
    timeout_seconds: u64,
    preferences_json: &str,
) -> Result<()> {
    let now = Utc::now().to_rfc3339();
    let enabled_int = if enabled { 1i64 } else { 0i64 };
    let timeout_int = timeout_seconds.clamp(5, 300) as i64;
    conn.execute(
        "INSERT INTO ai_provider_configs
            (provider_id, enabled, base_endpoint, selected_model, timeout_seconds, preferences_json, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(provider_id) DO UPDATE SET
            enabled = excluded.enabled,
            base_endpoint = excluded.base_endpoint,
            selected_model = excluded.selected_model,
            timeout_seconds = excluded.timeout_seconds,
            preferences_json = excluded.preferences_json,
            updated_at = excluded.updated_at;",
        params![
            provider_id,
            enabled_int,
            base_endpoint,
            selected_model,
            timeout_int,
            preferences_json,
            now
        ],
    )?;
    Ok(())
}
