// 시험 블록 원문(SPEC-UI-001 M2). site.ts가 Node용으로 묶어 부른다. 원문은 core serializeErd의 표준 모양이라
// 편집 결과(onChange 텍스트)와 줄 단위로 비교할 수 있다(AC-UI-014 "원문은 표준 모양이다", AC-UI-025 "표준 모양 원문 기준").
import { serializeErd, type Schema } from '@erd-js/core';

function table(id: string, logicalName: string, x: number, y: number, extra: string[] = []) {
  return {
    id,
    physicalName: id,
    logicalName,
    position: { x, y },
    columns: [
      { id: `${id}.id`, physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
      {
        id: `${id}.name`,
        physicalName: 'name',
        dataType: 'VARCHAR',
        nullable: true,
        primaryKey: false,
      },
      ...extra.map((name) => ({
        id: `${id}.${name}`,
        physicalName: name,
        dataType: 'TEXT',
        nullable: true,
        primaryKey: false,
      })),
    ],
  };
}

/** 블록 이름이 논리명에 들어간 테이블 둘(블록마다 그림이 달라 정지 이미지를 구별할 수 있다) */
export function blockText(name: string): string {
  const schema: Schema = {
    version: 1,
    tables: [
      table('member', `${name} member`, 0, 0, ['email']),
      table('orders', `${name} orders`, 320, 40),
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
  return serializeErd(schema);
}

/** 실시간 미리보기용: 서로 떨어진 테이블 A, B, C */
export function previewText(): string {
  const schema: Schema = {
    version: 1,
    tables: [table('ta', 'A', 0, 0), table('tb', 'B', 320, 0), table('tc', 'C', 160, 220)],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
  return serializeErd(schema);
}
