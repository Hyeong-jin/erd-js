-- erd-js ddl: oracle

-- erd-js: column t.v — length 20000000 exceeds the Oracle limit 4000
-- erd-js: column t.d — precision 1001 exceeds the Oracle limit 38
-- erd-js: column t.s — scale without precision; wrote NUMBER
-- erd-js: column t.ts — fractional seconds 10 exceeds the Oracle limit 9
-- erd-js: column t.f — length 1.5 is not a non-negative integer
CREATE TABLE t (
  id NUMBER(10) NOT NULL,
  v VARCHAR2(20000000),
  d NUMBER(1001,2),
  s NUMBER,
  ts TIMESTAMP(10),
  f CHAR(1.5),
  PRIMARY KEY (id)
);
