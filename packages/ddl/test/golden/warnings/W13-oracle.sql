-- erd-js ddl: oracle

CREATE TABLE t (
  id NUMBER(10) NOT NULL,
  a NUMBER(10),
  PRIMARY KEY (id)
);

-- erd-js: index t.ix_empty — index has no columns; CREATE INDEX omitted
CREATE INDEX ix_a ON t (a);
