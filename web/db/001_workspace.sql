-- One row per account. Writers lock this row, so revisions are assigned serially.
CREATE TABLE IF NOT EXISTS workspaces (
    account_id TEXT PRIMARY KEY CHECK (account_id <> ''),
    revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0),
    -- Removals at or below this revision have been pruned. Older readers need a full reset.
    history_floor BIGINT NOT NULL DEFAULT 0 CHECK (history_floor >= 0 AND history_floor <= revision),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- data is JSON, not JSONB: JSONB rejects some strings that are valid in client JSON (such as \u0000).
CREATE TABLE IF NOT EXISTS workspace_entities (
    account_id TEXT NOT NULL REFERENCES workspaces(account_id) ON DELETE CASCADE,
    collection TEXT NOT NULL
        CHECK (collection IN ('projects', 'sections', 'tasks', 'reminders', 'locations')),
    entity_id TEXT NOT NULL CHECK (entity_id <> ''),
    revision BIGINT NOT NULL CHECK (revision > 0),
    data JSON NOT NULL,
    PRIMARY KEY (account_id, collection, entity_id)
);

CREATE INDEX IF NOT EXISTS workspace_entities_revision_idx
    ON workspace_entities (account_id, revision);

-- Hard deletions. Each ID has a row here or in workspace_entities, never both.
CREATE TABLE IF NOT EXISTS workspace_removals (
    account_id TEXT NOT NULL REFERENCES workspaces(account_id) ON DELETE CASCADE,
    collection TEXT NOT NULL
        CHECK (collection IN ('projects', 'sections', 'tasks', 'reminders', 'locations')),
    entity_id TEXT NOT NULL CHECK (entity_id <> ''),
    revision BIGINT NOT NULL CHECK (revision > 0),
    removed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (account_id, collection, entity_id)
);

CREATE INDEX IF NOT EXISTS workspace_removals_revision_idx
    ON workspace_removals (account_id, revision);

-- Idempotency receipts, committed with the mutation they describe.
CREATE TABLE IF NOT EXISTS workspace_mutations (
    account_id TEXT NOT NULL REFERENCES workspaces(account_id) ON DELETE CASCADE,
    mutation_id UUID NOT NULL,
    request_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (account_id, mutation_id)
);

CREATE INDEX IF NOT EXISTS workspace_mutations_created_idx
    ON workspace_mutations (account_id, created_at);
