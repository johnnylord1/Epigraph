CREATE TABLE v4_comic_extensions_projection (
    profile_id TEXT PRIMARY KEY,
    target_seq INTEGER NOT NULL CHECK(target_seq > 0),
    applied_seq INTEGER NOT NULL DEFAULT 0 CHECK(applied_seq >= 0),
    next_attempt_ms INTEGER NOT NULL DEFAULT 0
);

INSERT INTO v4_comic_extensions_projection (profile_id, target_seq, next_attempt_ms)
SELECT profile_id, MAX(server_seq), 0
FROM v4_records
WHERE domain IN ('extensions', 'preferences') AND entity_key LIKE 'comic:%'
GROUP BY profile_id;

-- Tracks packages confirmed installed on this desktop so an unavailable package another device
-- declared is not mistaken for a local uninstall during reconciliation.
CREATE TABLE v4_comic_installed_presence (
    profile_id TEXT NOT NULL,
    package_id TEXT NOT NULL,
    PRIMARY KEY (profile_id, package_id)
);
