-- erd-js ddl: oracle

-- erd-js: column t.at — TIME is not supported by Oracle 19c; wrote DATE
CREATE TABLE t (
  id NUMBER(10) NOT NULL,
  at DATE,
  PRIMARY KEY (id)
);
