-- erd-js ddl: sqlite

CREATE TABLE t (
  id INTEGER NOT NULL,
  a INTEGER,
  PRIMARY KEY (id)
);

-- erd-js: index t.ix_empty — index has no columns; CREATE INDEX omitted
CREATE INDEX ix_a ON t (a);
