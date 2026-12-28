-- erd-js ddl: mysql

-- erd-js: column a.v — auto-increment needs an integer type, not VARCHAR(20); auto-increment omitted
CREATE TABLE a (
  id INT NOT NULL,
  v VARCHAR(20),
  PRIMARY KEY (id)
);

CREATE TABLE b (
  id BIGINT AUTO_INCREMENT NOT NULL,
  PRIMARY KEY (id)
);
