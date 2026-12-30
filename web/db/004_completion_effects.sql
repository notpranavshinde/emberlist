-- Private provenance for undoing a completion. Never trust linkage sent by a
-- client or infer it from a task's title, date or recurrence rule.
ALTER TABLE workspace_entities ADD COLUMN IF NOT EXISTS completion_effects JSON;
