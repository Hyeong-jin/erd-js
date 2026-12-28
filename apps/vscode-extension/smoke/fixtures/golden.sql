-- erd-js VS Code 확장 스모크 시험용 PostgreSQL DDL (CREATE TABLE 셋과 CREATE VIEW 하나)
CREATE TABLE member (
  member_id BIGINT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE
);
CREATE TABLE product (
  product_code CHAR(10) PRIMARY KEY,
  name VARCHAR(100) NOT NULL
);
CREATE TABLE orders (
  order_id INTEGER PRIMARY KEY,
  member_id BIGINT NOT NULL REFERENCES member (member_id)
);
CREATE VIEW member_emails AS SELECT email FROM member;
