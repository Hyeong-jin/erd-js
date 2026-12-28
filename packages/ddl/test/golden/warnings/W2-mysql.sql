-- erd-js ddl: mysql

-- erd-js: column t.d — precision 1001 exceeds the MySQL limit 65
-- erd-js: column t.s — scale without precision; wrote DECIMAL
-- erd-js: column t.ts — fractional seconds 10 exceeds the MySQL limit 6
-- erd-js: column t.f — length 1.5 is not a non-negative integer
CREATE TABLE t (
  id INT NOT NULL,
  v VARCHAR(20000000),
  d DECIMAL(1001,2),
  s DECIMAL,
  ts DATETIME(10),
  f CHAR(1.5),
  PRIMARY KEY (id)
);
