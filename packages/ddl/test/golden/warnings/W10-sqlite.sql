-- erd-js ddl: sqlite

-- erd-js: column a.v — auto-increment needs an integer type, not TEXT; auto-increment omitted
CREATE TABLE a (
  id INTEGER NOT NULL,
  v TEXT,
  PRIMARY KEY (id)
);

CREATE TABLE b (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL
);
