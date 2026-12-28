-- erd-js ddl: mssql

-- erd-js: column a.v — auto-increment needs an integer type, not varchar(20); auto-increment omitted
CREATE TABLE a (
  id int NOT NULL,
  v varchar(20),
  PRIMARY KEY (id)
);

-- erd-js: column b.id — auto-increment needs an integer type, not nvarchar(max); auto-increment omitted
CREATE TABLE b (
  id nvarchar(max) NOT NULL,
  PRIMARY KEY (id)
);
