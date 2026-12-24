//! Novel and book edits this desktop still owes to its Core.
//!
//! Every edit is written here before it is sent and removed once the Core took it, so one made
//! while sync is paused, the other computer is off or the app is closing is not lost. Rows keep the
//! time of the edit: the Core resolves by it, which makes a repeated send harmless and lets a newer
//! change from another device win.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{params, Connection, TransactionBehavior};

use crate::syncd::v4::db::V4IncomingItem;
use crate::syncd_desktop::desktop_state_dir;

const SCHEMA: &str = "
    CREATE TABLE IF NOT EXISTS pending_edits (
        id INTEGER PRIMARY KEY,
        profile_id TEXT NOT NULL,
        domain TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_key TEXT NOT NULL,
        hlc_ts_ms INTEGER NOT NULL,
        hlc_counter INTEGER NOT NULL,
        item_json TEXT NOT NULL,
        UNIQUE(profile_id, domain, entity_type, entity_key)
    );
";

fn database_path() -> PathBuf {
    desktop_state_dir().join("sync-v4-desktop-outbox.sqlite3")
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn open(path: &Path) -> Result<Connection, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(message)?;
    }
    let database = Connection::open(path).map_err(message)?;
    database
        .busy_timeout(Duration::from_secs(5))
        .map_err(message)?;
    database
        .execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")
        .map_err(message)?;
    database.execute_batch(SCHEMA).map_err(message)?;
    Ok(database)
}

/// Keeps the latest edit of each record. A reset still waiting stays on the edit that replaces it,
/// or the Core would bring back the reading the user reset.
pub(crate) fn add(profile_id: &str, items: &[V4IncomingItem]) -> Result<(), String> {
    let mut database = open(&database_path())?;
    let transaction = database
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(message)?;
    {
        let mut statement = transaction
            .prepare(
                "INSERT INTO pending_edits
                    (profile_id, domain, entity_type, entity_key, hlc_ts_ms, hlc_counter, item_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(profile_id, domain, entity_type, entity_key) DO UPDATE SET
                    hlc_ts_ms = excluded.hlc_ts_ms,
                    hlc_counter = excluded.hlc_counter,
                    item_json = CASE
                        WHEN json_extract(item_json, '$.payload.explicitResetHlc') IS NOT NULL
                            AND json_extract(excluded.item_json, '$.payload.explicitResetHlc') IS NULL
                        THEN json_set(
                            excluded.item_json,
                            '$.payload.explicitResetHlc',
                            json(json_extract(item_json, '$.payload.explicitResetHlc'))
                        )
                        ELSE excluded.item_json
                    END
                 WHERE (excluded.hlc_ts_ms, excluded.hlc_counter) > (hlc_ts_ms, hlc_counter)",
            )
            .map_err(message)?;
        for item in items {
            statement
                .execute(params![
                    profile_id,
                    item.domain,
                    item.entity_type,
                    item.entity_key,
                    item.hlc.ts_ms,
                    item.hlc.counter,
                    serde_json::to_string(item).map_err(message)?,
                ])
                .map_err(message)?;
        }
    }
    transaction.commit().map_err(message)
}

pub(crate) fn domains(profile_id: &str) -> Result<Vec<String>, String> {
    let path = database_path();
    if !path.exists() {
        return Ok(Vec::new());
    }
    let database = open(&path)?;
    let mut statement = database
        .prepare("SELECT domain FROM pending_edits WHERE profile_id = ?1 GROUP BY domain ORDER BY MIN(id)")
        .map_err(message)?;
    let rows = statement
        .query_map([profile_id], |row| row.get(0))
        .map_err(message)?;
    rows.collect::<Result<_, _>>().map_err(message)
}

/// The oldest edits of one domain, in the order they were first made.
pub(crate) fn batch(
    profile_id: &str,
    domain: &str,
    limit: usize,
) -> Result<Vec<V4IncomingItem>, String> {
    let database = open(&database_path())?;
    let mut statement = database
        .prepare(
            "SELECT item_json FROM pending_edits
             WHERE profile_id = ?1 AND domain = ?2 ORDER BY id LIMIT ?3",
        )
        .map_err(message)?;
    let rows = statement
        .query_map(params![profile_id, domain, limit as i64], |row| {
            row.get::<_, String>(0)
        })
        .map_err(message)?;
    rows.map(|row| serde_json::from_str(&row.map_err(message)?).map_err(message))
        .collect()
}

/// Removes what was sent. A record edited again in the meantime stays for the next send.
pub(crate) fn remove(profile_id: &str, sent: &[V4IncomingItem]) -> Result<(), String> {
    let mut database = open(&database_path())?;
    let transaction = database
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(message)?;
    {
        let mut statement = transaction
            .prepare(
                "DELETE FROM pending_edits
                 WHERE profile_id = ?1 AND domain = ?2 AND entity_type = ?3 AND entity_key = ?4
                    AND hlc_ts_ms = ?5 AND hlc_counter = ?6",
            )
            .map_err(message)?;
        for item in sent {
            statement
                .execute(params![
                    profile_id,
                    item.domain,
                    item.entity_type,
                    item.entity_key,
                    item.hlc.ts_ms,
                    item.hlc.counter,
                ])
                .map_err(message)?;
        }
    }
    transaction.commit().map_err(message)
}

/// Drops a profile's edits when it leaves the Core they were meant for. The next Core starts from a
/// merge of the whole library, which must not be told about removals made under the old one.
pub(crate) fn clear(profile_id: &str) -> Result<(), String> {
    let path = database_path();
    if !path.exists() {
        return Ok(());
    }
    open(&path)?
        .execute(
            "DELETE FROM pending_edits WHERE profile_id = ?1",
            [profile_id],
        )
        .map(|_| ())
        .map_err(message)
}

/// The time of each record's waiting edit, keyed by domain, type and key.
pub(crate) fn pending_times(
    profile_id: &str,
) -> Result<HashMap<(String, String, String), (i64, i64)>, String> {
    let path = database_path();
    if !path.exists() {
        return Ok(HashMap::new());
    }
    let database = open(&path)?;
    let mut statement = database
        .prepare(
            "SELECT domain, entity_type, entity_key, hlc_ts_ms, hlc_counter
             FROM pending_edits WHERE profile_id = ?1",
        )
        .map_err(message)?;
    let rows = statement
        .query_map([profile_id], |row| {
            Ok((
                (row.get(0)?, row.get(1)?, row.get(2)?),
                (row.get(3)?, row.get(4)?),
            ))
        })
        .map_err(message)?;
    rows.collect::<Result<_, _>>().map_err(message)
}
