-- erd-js ddl: postgresql

-- erd-js: column t.v — length 20000000 exceeds the PostgreSQL limit 10485760
-- erd-js: column t.d — precision 1001 exceeds the PostgreSQL limit 1000
-- erd-js: column t.s — scale without precision; wrote numeric
-- erd-js: column t.ts — fractional seconds 10 exceeds the PostgreSQL limit 6
-- erd-js: column t.f — length 1.5 is not a non-negative integer
CREATE TABLE t (
  id integer NOT NULL,
  v varchar(20000000),
  d numeric(1001,2),
  s numeric,
  ts timestamp(10),
  f char(1.5),
  PRIMARY KEY (id)
);
