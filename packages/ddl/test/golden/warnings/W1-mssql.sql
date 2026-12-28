-- erd-js ddl: mssql

-- erd-js: column t.v — length missing; wrote varchar(max)
-- erd-js: column t.n — length missing; wrote nvarchar(max)
CREATE TABLE t (
  id int NOT NULL,
  v varchar(max),
  n nvarchar(max),
  PRIMARY KEY (id)
);
