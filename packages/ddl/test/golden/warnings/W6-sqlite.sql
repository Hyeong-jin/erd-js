-- erd-js ddl: sqlite

-- erd-js: column a.x — AUTOINCREMENT needs a single INTEGER PRIMARY KEY; auto-increment omitted
CREATE TABLE a (
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  PRIMARY KEY (x, y)
);

-- erd-js: column b.n — AUTOINCREMENT needs a single INTEGER PRIMARY KEY; auto-increment omitted
CREATE TABLE b (
  id INTEGER NOT NULL,
  n INTEGER,
  PRIMARY KEY (id)
);
