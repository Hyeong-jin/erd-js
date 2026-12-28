// 시험용 스키마: 테이블 둘, 컬럼 하나만 다른 두 값(AC-UI-013 "schema 속성을 컬럼 하나만 다른 값으로 바꾸고")
import type { Schema } from '@erd-js/core';

export function makeSchema(memberNameType = 'VARCHAR'): Schema {
  return {
    version: 1,
    tables: [
      {
        id: 'member',
        physicalName: 'member',
        logicalName: 'Member',
        position: { x: 0, y: 0 },
        columns: [
          {
            id: 'member.id',
            physicalName: 'id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
          {
            id: 'member.name',
            physicalName: 'name',
            dataType: memberNameType,
            nullable: true,
            primaryKey: false,
          },
        ],
      },
      {
        id: 'order',
        physicalName: 'order',
        logicalName: 'Order',
        position: { x: 320, y: 0 },
        columns: [
          {
            id: 'order.id',
            physicalName: 'id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

/** 모델의 member.name 컬럼 타입(JSON 직렬화에서 읽는다) */
export function memberNameType(json: string): string | undefined {
  const schema = JSON.parse(json) as Schema;
  return schema.tables.find((t) => t.id === 'member')?.columns.find((c) => c.id === 'member.name')
    ?.dataType;
}
