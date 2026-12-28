-- erd-js ddl: mssql

CREATE TABLE t (
  id int NOT NULL,
  a int,
  PRIMARY KEY (id)
);

-- erd-js: index t.ix_empty — index has no columns; CREATE INDEX omitted
CREATE INDEX ix_a ON t (a);
