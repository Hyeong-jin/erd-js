-- erd-js ddl: mysql

CREATE TABLE t (
  id INT NOT NULL,
  a INT,
  PRIMARY KEY (id)
);

-- erd-js: index t.ix_empty — index has no columns; CREATE INDEX omitted
CREATE INDEX ix_a ON t (a);
