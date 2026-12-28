-- erd-js ddl: mssql

-- erd-js: column t.v — length 20000000 exceeds the SQL Server limit 8000
-- erd-js: column t.d — precision 1001 exceeds the SQL Server limit 38
-- erd-js: column t.s — scale without precision; wrote decimal
-- erd-js: column t.ts — fractional seconds 10 exceeds the SQL Server limit 7
-- erd-js: column t.f — length 1.5 is not a non-negative integer
CREATE TABLE t (
  id int NOT NULL,
  v varchar(20000000),
  d decimal(1001,2),
  s decimal,
  ts datetime2(10),
  f char(1.5),
  PRIMARY KEY (id)
);
