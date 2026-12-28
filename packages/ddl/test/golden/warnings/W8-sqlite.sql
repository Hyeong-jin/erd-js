-- erd-js ddl: sqlite

CREATE TABLE t (
  id INTEGER NOT NULL,
  v TEXT,
  PRIMARY KEY (id)
);

-- erd-js: table t — comments are not supported by SQLite; omitted
-- erd-js: column t.id — comments are not supported by SQLite; omitted
-- erd-js: column t.v — comments are not supported by SQLite; omitted
CREATE TABLE u (
  id INTEGER NOT NULL,
  PRIMARY KEY (id)
);
