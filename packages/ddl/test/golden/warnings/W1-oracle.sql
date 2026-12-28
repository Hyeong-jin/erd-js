-- erd-js ddl: oracle

-- erd-js: column t.v — length missing; wrote VARCHAR2(4000)
-- erd-js: column t.n — length missing; wrote NVARCHAR2(2000)
CREATE TABLE t (
  id NUMBER(10) NOT NULL,
  v VARCHAR2(4000),
  n NVARCHAR2(2000),
  PRIMARY KEY (id)
);
