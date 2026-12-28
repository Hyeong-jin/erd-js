-- erd-js ddl: mysql

-- erd-js: column t.v — length missing; wrote VARCHAR(255)
-- erd-js: column t.n — length missing; wrote NVARCHAR(255)
CREATE TABLE t (
  id INT NOT NULL,
  v VARCHAR(255),
  n NVARCHAR(255),
  PRIMARY KEY (id)
);
