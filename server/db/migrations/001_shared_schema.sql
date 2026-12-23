CREATE TABLE users (
  id text PRIMARY KEY,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  email text NOT NULL CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email)
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE products (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200)
);
CREATE UNIQUE INDEX products_name ON products(lower(btrim(name)));
CREATE TABLE product_aliases (
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  alias text NOT NULL CHECK (length(btrim(alias)) BETWEEN 1 AND 200),
  PRIMARY KEY (product_id, alias)
);
CREATE UNIQUE INDEX product_aliases_name ON product_aliases(lower(btrim(alias)));
CREATE TABLE recipes (
  id text PRIMARY KEY,
  author_id text NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  category text NOT NULL CHECK (length(btrim(category)) BETWEEN 1 AND 100),
  description text CHECK (length(description) <= 10000),
  prep_time_minutes integer NOT NULL CHECK (prep_time_minutes BETWEEN 0 AND 1000000),
  cook_time_minutes integer NOT NULL CHECK (cook_time_minutes BETWEEN 0 AND 1000000),
  base_servings integer NOT NULL CHECK (base_servings BETWEEN 1 AND 10000),
  image_url text,
  image_alt text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CHECK (prep_time_minutes + cook_time_minutes > 0),
  CHECK ((image_url IS NULL AND image_alt IS NULL) OR
    (image_url IS NOT NULL AND image_alt IS NOT NULL AND length(btrim(image_alt)) BETWEEN 1 AND 1000))
);
CREATE INDEX recipes_public_created ON recipes(created_at DESC, id) WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX recipes_public_time ON recipes((prep_time_minutes + cook_time_minutes), id) WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX recipes_author ON recipes(author_id, created_at DESC);
CREATE TABLE recipe_ingredients (
  id text PRIMARY KEY,
  recipe_id text NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  amount numeric CHECK (amount > 0 AND amount <= 1000000000),
  unit text NOT NULL DEFAULT '',
  note text CHECK (length(note) <= 1000),
  position integer NOT NULL CHECK (position >= 0),
  UNIQUE (recipe_id, position),
  CHECK (amount IS NULL OR length(btrim(unit)) BETWEEN 1 AND 50)
);
CREATE INDEX ingredients_product_recipe ON recipe_ingredients(product_id, recipe_id);
CREATE TABLE recipe_steps (
  id text PRIMARY KEY,
  recipe_id text NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  text text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 10000),
  position integer NOT NULL CHECK (position >= 0),
  UNIQUE (recipe_id, position)
);
CREATE TABLE favorites (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipe_id text NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, recipe_id)
);
CREATE INDEX favorites_recipe ON favorites(recipe_id);
