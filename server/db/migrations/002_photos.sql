CREATE TABLE recipe_photos (
  url text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipe_id text REFERENCES recipes(id) ON DELETE CASCADE,
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX photos_recipe ON recipe_photos(recipe_id);
CREATE INDEX photos_pending ON recipe_photos(created_at) WHERE recipe_id IS NULL;
