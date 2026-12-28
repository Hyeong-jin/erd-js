-- erd-js ddl: mssql

CREATE TABLE member (
  member_id bigint IDENTITY(1,1) NOT NULL,
  email varchar(255) NOT NULL,
  nickname nvarchar(50) NOT NULL,
  display_name varchar(100) NOT NULL,
  joined_at datetime2 DEFAULT CURRENT_TIMESTAMP NOT NULL,
  active bit NOT NULL,
  profile nvarchar(max),
  PRIMARY KEY (member_id),
  UNIQUE (email)
);

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'회원: 회원 정보', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'member';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'회원번호', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'member', @level2type = N'COLUMN', @level2name = N'member_id';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'이메일: 로그인 이메일', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'member', @level2type = N'COLUMN', @level2name = N'email';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'별명', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'member', @level2type = N'COLUMN', @level2name = N'nickname';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'표시 이름', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'member', @level2type = N'COLUMN', @level2name = N'display_name';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'가입 시각', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'member', @level2type = N'COLUMN', @level2name = N'joined_at';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'활성', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'member', @level2type = N'COLUMN', @level2name = N'active';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'프로필', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'member', @level2type = N'COLUMN', @level2name = N'profile';

CREATE TABLE [order] (
  order_id int IDENTITY(1,1) NOT NULL,
  member_id bigint NOT NULL,
  ordered_on date NOT NULL,
  total decimal(12,2) DEFAULT 0 NOT NULL,
  status char(1) DEFAULT 'N' NOT NULL,
  PRIMARY KEY (order_id)
);

CREATE INDEX ix_order_member ON [order] (member_id);

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'주문', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'주문번호', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order', @level2type = N'COLUMN', @level2name = N'order_id';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'회원번호', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order', @level2type = N'COLUMN', @level2name = N'member_id';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'주문일', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order', @level2type = N'COLUMN', @level2name = N'ordered_on';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'합계: 원 단위', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order', @level2type = N'COLUMN', @level2name = N'total';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'상태', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order', @level2type = N'COLUMN', @level2name = N'status';

CREATE TABLE order_item (
  order_id int NOT NULL,
  line_no smallint NOT NULL,
  product_code nchar(10),
  quantity int DEFAULT 1 NOT NULL,
  unit_price float,
  memo varchar(max),
  delivered_at time,
  PRIMARY KEY (order_id, line_no)
);

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'주문 항목', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order_item';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'주문번호', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order_item', @level2type = N'COLUMN', @level2name = N'order_id';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'줄 번호', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order_item', @level2type = N'COLUMN', @level2name = N'line_no';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'상품 코드', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order_item', @level2type = N'COLUMN', @level2name = N'product_code';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'수량', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order_item', @level2type = N'COLUMN', @level2name = N'quantity';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'단가', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order_item', @level2type = N'COLUMN', @level2name = N'unit_price';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'메모', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order_item', @level2type = N'COLUMN', @level2name = N'memo';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'배송 시각', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'order_item', @level2type = N'COLUMN', @level2name = N'delivered_at';

CREATE TABLE [상품] (
  product_code nchar(10) NOT NULL,
  product_uuid uniqueidentifier NOT NULL,
  image varbinary(1024),
  legacy_flag TINYINT,
  PRIMARY KEY (product_code),
  UNIQUE (product_uuid)
);

CREATE UNIQUE INDEX [ux_상품_uuid] ON [상품] (product_uuid);

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'상품 코드', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'상품', @level2type = N'COLUMN', @level2name = N'product_code';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'상품 UUID', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'상품', @level2type = N'COLUMN', @level2name = N'product_uuid';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'이미지', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'상품', @level2type = N'COLUMN', @level2name = N'image';

EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'예전 표시', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N'상품', @level2type = N'COLUMN', @level2name = N'legacy_flag';

ALTER TABLE [order] ADD FOREIGN KEY (member_id) REFERENCES member (member_id) ON DELETE CASCADE;

ALTER TABLE order_item ADD FOREIGN KEY (order_id) REFERENCES [order] (order_id) ON DELETE CASCADE;

ALTER TABLE order_item ADD FOREIGN KEY (product_code) REFERENCES [상품] (product_code) ON DELETE SET NULL;
