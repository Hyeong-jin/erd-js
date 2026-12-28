-- erd-js ddl: sqlite

CREATE TABLE member (
  member_id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  email TEXT NOT NULL,
  nickname TEXT NOT NULL,
  display_name TEXT NOT NULL,
  joined_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL,
  active INTEGER NOT NULL,
  profile TEXT,
  UNIQUE (email)
);

-- erd-js: table member — comments are not supported by SQLite; omitted
-- erd-js: column member.email — comments are not supported by SQLite; omitted
CREATE TABLE "order" (
  order_id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  member_id INTEGER NOT NULL,
  ordered_on TEXT NOT NULL,
  total NUMERIC DEFAULT 0 NOT NULL,
  status TEXT DEFAULT 'N' NOT NULL,
  FOREIGN KEY (member_id) REFERENCES member (member_id) ON DELETE CASCADE
);

CREATE INDEX ix_order_member ON "order" (member_id);

-- erd-js: column order.total — comments are not supported by SQLite; omitted
CREATE TABLE order_item (
  order_id INTEGER NOT NULL,
  line_no INTEGER NOT NULL,
  product_code TEXT,
  quantity INTEGER DEFAULT 1 NOT NULL,
  unit_price REAL,
  memo TEXT,
  delivered_at TEXT,
  PRIMARY KEY (order_id, line_no),
  FOREIGN KEY (order_id) REFERENCES "order" (order_id) ON DELETE CASCADE,
  FOREIGN KEY (product_code) REFERENCES "상품" (product_code) ON DELETE SET NULL
);

CREATE TABLE "상품" (
  product_code TEXT NOT NULL,
  product_uuid TEXT NOT NULL,
  image BLOB,
  legacy_flag TINYINT,
  PRIMARY KEY (product_code),
  UNIQUE (product_uuid)
);

CREATE UNIQUE INDEX "ux_상품_uuid" ON "상품" (product_uuid);
