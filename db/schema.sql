-- Proposed production schema; not wired to the local server.
CREATE TABLE workspaces(id uuid PRIMARY KEY, name text NOT NULL);
CREATE TABLE workspace_members(workspace_id uuid REFERENCES workspaces ON DELETE CASCADE, user_id text NOT NULL, role text NOT NULL CHECK(role IN ('owner','editor','viewer')), PRIMARY KEY(workspace_id,user_id));
CREATE TABLE channels(workspace_id uuid REFERENCES workspaces ON DELETE CASCADE, channel_id text NOT NULL, title text NOT NULL, encrypted_grant bytea NOT NULL, PRIMARY KEY(workspace_id,channel_id));
CREATE TABLE upload_jobs(id uuid PRIMARY KEY, workspace_id uuid NOT NULL, channel_id text NOT NULL, media_sha256 text NOT NULL, status text NOT NULL, visibility text NOT NULL CHECK(visibility IN ('private','unlisted','public')), approved_by text, approved_at timestamptz, due_at timestamptz, video_id text, encrypted_session bytea, FOREIGN KEY(workspace_id,channel_id) REFERENCES channels ON DELETE CASCADE, UNIQUE(workspace_id,media_sha256), CHECK((approved_by IS NULL)=(approved_at IS NULL)));
CREATE TABLE experiments(id uuid PRIMARY KEY, workspace_id uuid REFERENCES workspaces ON DELETE CASCADE, name text NOT NULL, hypothesis text NOT NULL, variant_a text, variant_b text, metric text, observations text);
-- Tenant enforcement must be implemented and tested before connecting this schema to a hosted app.
