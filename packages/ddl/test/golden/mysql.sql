-- erd-js ddl: mysql

CREATE TABLE member (
  member_id BIGINT AUTO_INCREMENT NOT NULL COMMENT '회원번호',
  email VARCHAR(255) NOT NULL COMMENT '이메일: 로그인 이메일',
  nickname NVARCHAR(50) NOT NULL COMMENT '별명',
  display_name VARCHAR(100) NOT NULL COMMENT '표시 이름',
  joined_at DATETIME DEFAULT CURRENT_TIMESTAMP NOT NULL COMMENT '가입 시각',
  active TINYINT(1) NOT NULL COMMENT '활성',
  profile JSON COMMENT '프로필',
  PRIMARY KEY (member_id),
  UNIQUE (email)
) COMMENT='회원: 회원 정보';

CREATE TABLE `order` (
  order_id INT AUTO_INCREMENT NOT NULL COMMENT '주문번호',
  member_id BIGINT NOT NULL COMMENT '회원번호',
  ordered_on DATE NOT NULL COMMENT '주문일',
  total DECIMAL(12,2) DEFAULT 0 NOT NULL COMMENT '합계: 원 단위',
  status CHAR(1) DEFAULT 'N' NOT NULL COMMENT '상태',
  PRIMARY KEY (order_id)
) COMMENT='주문';

CREATE INDEX ix_order_member ON `order` (member_id);

CREATE TABLE order_item (
  order_id INT NOT NULL COMMENT '주문번호',
  line_no SMALLINT NOT NULL COMMENT '줄 번호',
  product_code NCHAR(10) COMMENT '상품 코드',
  quantity INT DEFAULT 1 NOT NULL COMMENT '수량',
  unit_price DOUBLE COMMENT '단가',
  memo LONGTEXT COMMENT '메모',
  delivered_at TIME COMMENT '배송 시각',
  PRIMARY KEY (order_id, line_no)
) COMMENT='주문 항목';

CREATE TABLE `상품` (
  product_code NCHAR(10) NOT NULL COMMENT '상품 코드',
  product_uuid CHAR(36) NOT NULL COMMENT '상품 UUID',
  image VARBINARY(1024) COMMENT '이미지',
  legacy_flag TINYINT COMMENT '예전 표시',
  PRIMARY KEY (product_code),
  UNIQUE (product_uuid)
);

CREATE UNIQUE INDEX `ux_상품_uuid` ON `상품` (product_uuid);

ALTER TABLE `order` ADD FOREIGN KEY (member_id) REFERENCES member (member_id) ON DELETE CASCADE;

ALTER TABLE order_item ADD FOREIGN KEY (order_id) REFERENCES `order` (order_id) ON DELETE CASCADE;

ALTER TABLE order_item ADD FOREIGN KEY (product_code) REFERENCES `상품` (product_code) ON DELETE SET NULL;
