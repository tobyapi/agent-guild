-- Agent permissions are saved independently of roles.
ALTER TABLE agents ADD COLUMN permissions_json TEXT NOT NULL
  DEFAULT '{"webSearch":false,"webFetch":false,"readFiles":false,"readAnywhere":false,"writeFiles":false,"writeAnywhere":false,"runCommands":false,"skills":false}'
  CHECK (json_valid(permissions_json) AND json_type(permissions_json) = 'object');
ALTER TABLE agents ADD COLUMN explicit_permissions_json TEXT NOT NULL DEFAULT '[]'
  CHECK (json_valid(explicit_permissions_json) AND json_type(explicit_permissions_json) = 'array');
ALTER TABLE agents ADD COLUMN legacy_permissions INTEGER NOT NULL DEFAULT 0 CHECK (legacy_permissions IN (0, 1));
