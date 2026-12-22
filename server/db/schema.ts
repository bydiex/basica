/** Migrações em ordem. Nunca edite uma que já foi publicada: acrescente outra no fim. */
export const migrations: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: 'inicio',
    sql: /* sql */ `
CREATE TABLE users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT, google_sub TEXT UNIQUE, avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, last_login_at TEXT
) STRICT;
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'web' CHECK (kind IN ('web','desktop')), user_agent TEXT,
  created_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, expires_at TEXT NOT NULL
) STRICT;
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE invites (
  id INTEGER PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  created_by INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  used_at TEXT, used_by INTEGER REFERENCES users(id), revoked_at TEXT
) STRICT;
-- Quem esqueceu a senha recebe um link de alguém responsável. Um por pessoa; usar apaga.
CREATE TABLE password_links (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE,
  created_by INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, expires_at TEXT NOT NULL
) STRICT;
CREATE TABLE desktop_logins (
  id INTEGER PRIMARY KEY, ticket_hash TEXT NOT NULL UNIQUE, challenge TEXT NOT NULL, code TEXT NOT NULL,
  ip TEXT NOT NULL DEFAULT '', wrong_codes INTEGER NOT NULL DEFAULT 0,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, approved_at TEXT, claimed_at TEXT,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
) STRICT;
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

CREATE TABLE photos (id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL, created_at TEXT NOT NULL) STRICT;
CREATE TABLE products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, brand TEXT, category TEXT, code TEXT,
  photo_id TEXT REFERENCES photos(id),
  cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock INTEGER NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  archived_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX products_active ON products(archived_at, name);
CREATE TABLE stock_moves (
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
  kind TEXT NOT NULL CHECK (kind IN ('inicial','entrada','ajuste','perda','entrega','devolucao','venda','cancelamento')),
  qty INTEGER NOT NULL CHECK (qty <> 0), note TEXT,
  ref_type TEXT CHECK (ref_type IN ('delivery','settlement','direct_sale')), ref_id INTEGER,
  user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE INDEX stock_moves_product ON stock_moves(product_id, id DESC);

CREATE TABLE people (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, city TEXT, note TEXT,
  commission_bp INTEGER NOT NULL DEFAULT 0 CHECK (commission_bp BETWEEN 0 AND 10000),
  archived_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE deliveries (
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id),
  delivered_on TEXT NOT NULL, due_on TEXT, note TEXT, canceled_at TEXT,
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE INDEX deliveries_person ON deliveries(person_id, delivered_on);
CREATE TABLE delivery_items (
  id INTEGER PRIMARY KEY, delivery_id INTEGER NOT NULL REFERENCES deliveries(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty INTEGER NOT NULL CHECK (qty > 0), price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  cost_cents INTEGER NOT NULL CHECK (cost_cents >= 0),
  commission_bp INTEGER NOT NULL CHECK (commission_bp BETWEEN 0 AND 10000),
  sold INTEGER NOT NULL DEFAULT 0 CHECK (sold >= 0), returned INTEGER NOT NULL DEFAULT 0 CHECK (returned >= 0),
  CHECK (sold + returned <= qty)
) STRICT;
CREATE INDEX delivery_items_delivery ON delivery_items(delivery_id);
CREATE INDEX delivery_items_product ON delivery_items(product_id);
CREATE TABLE settlements (
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id),
  settled_on TEXT NOT NULL, note TEXT, canceled_at TEXT,
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE INDEX settlements_person ON settlements(person_id, settled_on);
CREATE TABLE settlement_lines (
  id INTEGER PRIMARY KEY, settlement_id INTEGER NOT NULL REFERENCES settlements(id),
  delivery_item_id INTEGER NOT NULL REFERENCES delivery_items(id), product_id INTEGER NOT NULL REFERENCES products(id),
  sold INTEGER NOT NULL CHECK (sold >= 0), returned INTEGER NOT NULL CHECK (returned >= 0), CHECK (sold + returned > 0)
) STRICT;
CREATE INDEX settlement_lines_settlement ON settlement_lines(settlement_id);
CREATE INDEX settlement_lines_item ON settlement_lines(delivery_item_id);
-- Data combinada que o acerto trocou, para voltar se ele for desfeito.
CREATE TABLE settlement_due_changes (
  settlement_id INTEGER NOT NULL REFERENCES settlements(id), delivery_id INTEGER NOT NULL REFERENCES deliveries(id),
  previous_due_on TEXT, next_due_on TEXT NOT NULL, PRIMARY KEY (settlement_id, delivery_id)
) STRICT;
CREATE TABLE direct_sales (
  id INTEGER PRIMARY KEY, sold_on TEXT NOT NULL, customer_name TEXT, method TEXT, note TEXT, canceled_at TEXT,
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
-- Toda venda, de acerto ou direta, vira linha aqui. Relatórios leem só esta tabela.
CREATE TABLE sale_lines (
  id INTEGER PRIMARY KEY, source TEXT NOT NULL CHECK (source IN ('acerto','direta')),
  settlement_id INTEGER REFERENCES settlements(id), direct_sale_id INTEGER REFERENCES direct_sales(id),
  delivery_item_id INTEGER REFERENCES delivery_items(id),
  person_id INTEGER REFERENCES people(id), product_id INTEGER NOT NULL REFERENCES products(id),
  sold_on TEXT NOT NULL, qty INTEGER NOT NULL CHECK (qty > 0),
  price_cents INTEGER NOT NULL, cost_cents INTEGER NOT NULL, commission_cents INTEGER NOT NULL DEFAULT 0,
  canceled_at TEXT, created_at TEXT NOT NULL,
  CHECK ((source = 'acerto' AND settlement_id IS NOT NULL AND person_id IS NOT NULL)
      OR (source = 'direta' AND direct_sale_id IS NOT NULL AND person_id IS NULL))
) STRICT;
CREATE INDEX sale_lines_day ON sale_lines(sold_on) WHERE canceled_at IS NULL;
CREATE INDEX sale_lines_person ON sale_lines(person_id);
CREATE INDEX sale_lines_product ON sale_lines(product_id);
CREATE INDEX sale_lines_settlement ON sale_lines(settlement_id);
CREATE INDEX sale_lines_direct ON sale_lines(direct_sale_id);
CREATE TABLE payments (
  id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES people(id),
  settlement_id INTEGER REFERENCES settlements(id), paid_on TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  method TEXT NOT NULL CHECK (method IN ('pix','dinheiro','cartao','outro')), note TEXT, canceled_at TEXT,
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE INDEX payments_person ON payments(person_id, paid_on);
CREATE INDEX payments_settlement ON payments(settlement_id);
CREATE TABLE activity (
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), kind TEXT NOT NULL, summary TEXT NOT NULL,
  ref_type TEXT, ref_id INTEGER, created_at TEXT NOT NULL
) STRICT;
-- Clique duplo não grava duas vezes: a segunda chamada recebe a resposta da primeira.
CREATE TABLE request_keys (
  key TEXT PRIMARY KEY, user_id INTEGER NOT NULL, route TEXT NOT NULL,
  body_hash TEXT NOT NULL DEFAULT '', response TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;
`,
  },
]
