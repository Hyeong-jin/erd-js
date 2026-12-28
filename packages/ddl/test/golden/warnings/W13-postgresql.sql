-- erd-js ddl: postgresql

CREATE TABLE t (
  id integer NOT NULL,
  a integer,
  PRIMARY KEY (id)
);

-- erd-js: index t.ix_empty — index has no columns; CREATE INDEX omitted
CREATE INDEX ix_a ON t (a);
