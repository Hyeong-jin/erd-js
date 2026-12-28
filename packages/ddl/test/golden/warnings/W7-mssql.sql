-- erd-js ddl: mssql

-- erd-js: column t.v — auto-increment needs an integer type, not varchar(10); auto-increment omitted
-- erd-js: column t.b — only one auto-increment column per table; auto-increment omitted
CREATE TABLE t (
  v varchar(10),
  a int IDENTITY(1,1) NOT NULL,
  b int NOT NULL,
  PRIMARY KEY (a)
);
