-- erd-js ddl: mysql

-- erd-js: column t.v — auto-increment needs an integer type, not VARCHAR(10); auto-increment omitted
-- erd-js: column t.b — only one auto-increment column per table; auto-increment omitted
CREATE TABLE t (
  v VARCHAR(10),
  a INT AUTO_INCREMENT NOT NULL,
  b INT NOT NULL,
  PRIMARY KEY (a)
);
