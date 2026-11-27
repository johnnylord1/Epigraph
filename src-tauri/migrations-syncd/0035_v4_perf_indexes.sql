-- Performance indexes for Sync V4 domain-filtered and sequence-bounded queries.

CREATE INDEX IF NOT EXISTS idx_v4_records_profile_domain_seq
    ON v4_records (profile_id, domain, server_seq);

CREATE INDEX IF NOT EXISTS idx_v4_change_log_profile_domain_seq
    ON v4_change_log (profile_id, domain, server_seq);
