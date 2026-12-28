# Mermaid 펜스 넷

스모크 시험(SPEC-MERMAID-001 AC-MMD-019)과 수동 점검 P-1이 여는 문서다. erDiagram 펜스 둘은 erd-js 블록이 되고,
flowchart와 sequenceDiagram 펜스는 내장 Mermaid가 그린다.

속성이 있는 erDiagram:

```mermaid
erDiagram
    MEMBER ||--o{ PURCHASE : places
    MEMBER {
        int member_id PK
        string email
    }
    PURCHASE {
        int purchase_id PK
        int member_id FK
    }
```

속성이 없는 erDiagram(지은 `id`·FK 컬럼이 보인다):

```mermaid
erDiagram
    AUTHOR ||--|{ BOOK : writes
```

flowchart:

```mermaid
flowchart LR
    START_NODE --> END_NODE
```

sequenceDiagram:

```mermaid
sequenceDiagram
    ALICE_ACTOR->>BOB_ACTOR: hello
```
