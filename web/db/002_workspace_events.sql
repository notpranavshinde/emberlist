-- PostgreSQL delivers the wake-up only if the write commits. Clients always
-- fetch changes over the authenticated workspace API, including after a gap.
CREATE OR REPLACE FUNCTION notify_workspace_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('emberlist_workspace', NEW.revision::text);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS workspace_change ON workspaces;
CREATE TRIGGER workspace_change AFTER UPDATE OF revision ON workspaces
FOR EACH ROW WHEN (OLD.revision IS DISTINCT FROM NEW.revision)
EXECUTE FUNCTION notify_workspace_change();
