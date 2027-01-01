// DB 타입과 DDL 페이지의 데모 (SPEC-SITE-001 REQ-SITE-008, AC-SITE-008a·008b): 대상 DB, 컬럼 타입 재정의,
// DDL 내보내기와 경고, DDL 가져오기. 편집기 하나에 @erd-js/ddl 어댑터 다섯 개를 등록하고 공개 API만 부른다.
// 각 데모의 run과 snippet은 같은 호출을 한다(test/snippets.test.ts). 페이지(pages/db-ddl.ts)는 run만 부른다.
import { createErd } from '@erd-js/core';
import type { CommandResult, ErdEditor } from '@erd-js/core';
import { DATABASES, erdAdapter, loadSchema } from '@erd-js/core/model';
import type { DatabaseId, FormatAdapter } from '@erd-js/core/model';
import { DATABASE_NAMES } from '@erd-js/core/dialects';
import { mssqlDdl, mysqlDdl, oracleDdl, postgresqlDdl, sqliteDdl } from '@erd-js/ddl';
import type { Lang } from '../i18n/i18n';
import type { Demo } from './demo';
import { ddlSampleErd, startViewport } from './sample-schema';

/** 대상 DB 다섯 개(라이브러리 순서: Oracle, SQL Server, PostgreSQL, MySQL, SQLite) */
export const DDL_TARGETS: readonly DatabaseId[] = DATABASES;

/** 편집기에 등록하는 DDL 형식 어댑터(DDL_TARGETS 순서) */
export const DDL_FORMATS: readonly FormatAdapter[] = [
  oracleDdl,
  mssqlDdl,
  postgresqlDdl,
  mysqlDdl,
  sqliteDdl,
];

/** 예제 스키마의 처음 대상 DB(ddlSampleErd의 `@target` 줄과 같다) */
export const INITIAL_TARGET: DatabaseId = 'postgresql';

/** DB의 DDL 형식 이름(어댑터 이름 `<db>.sql`) */
export const ddlFormat = (db: DatabaseId): string => `${db}.sql`;

/** DB 표시 이름(영어 고유명사) */
export const targetName = (db: DatabaseId): string => DATABASE_NAMES[db];

/** 재정의 데모가 customer.email에 주는 DB별 물리 타입 */
export const EMAIL_TYPES: Readonly<Record<DatabaseId, string>> = {
  oracle: 'VARCHAR2(320 CHAR)',
  mssql: 'nvarchar(320)',
  postgresql: 'varchar(320)',
  mysql: 'VARCHAR(320)',
  sqlite: 'TEXT COLLATE NOCASE',
};

/** 가져오기 칸에 미리 넣어 두는 SQL. 다섯 DB 어댑터가 모두 읽는 문법만 쓰고, 건너뛰는 문(GRANT)을 하나 둔다 */
export const SAMPLE_IMPORT_SQL = `CREATE TABLE author (
  id INTEGER NOT NULL,
  name VARCHAR(100) NOT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE book (
  id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  title VARCHAR(200) NOT NULL,
  published_on DATE,
  PRIMARY KEY (id),
  FOREIGN KEY (author_id) REFERENCES author (id)
);

CREATE INDEX ix_book_title ON book (title);

GRANT SELECT ON book TO reporting;
`;

export interface DdlWarning {
  /** 요소(예: `column orders.memo`, `table customer`) */
  readonly element: string;
  /** 라이브러리가 쓴 이유(영어) */
  readonly reason: string;
}

const WARNING_PREFIX = '-- erd-js: ';
const WARNING_SEPARATOR = ' — ';

/**
 * DDL 텍스트의 경고 주석 줄(`-- erd-js: <요소> — <이유>`)을 데이터로 꺼낸다. 머리 줄(`-- erd-js ddl: <db>`)은 경고가 아니다.
 * 라이브러리는 경고를 이 주석으로만 알린다(W 번호는 출력에 없다)
 */
export function ddlWarnings(ddl: string): DdlWarning[] {
  return ddl
    .split('\n')
    .filter((line) => line.startsWith(WARNING_PREFIX))
    .map((line) => {
      const body = line.slice(WARNING_PREFIX.length);
      const at = body.indexOf(WARNING_SEPARATOR);
      return at < 0
        ? { element: '', reason: body }
        : { element: body.slice(0, at), reason: body.slice(at + WARNING_SEPARATOR.length) };
    });
}

const create = {
  keyCalls: [
    'createErd(host, {',
    'formats: ',
    'editor.getContentBounds()',
    'editor.getViewInsets()',
    'editor.setViewport(',
    "editor.setView({ names: 'physical' })",
  ],
  snippet: `import { createErd } from '@erd-js/core';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import {
  mssqlDdl,
  mysqlDdl,
  oracleDdl,
  postgresqlDdl,
  sqliteDdl,
} from '@erd-js/ddl';

// The erd text has the line "@target postgresql"
const { schema } = loadSchema(erdText, erdAdapter);
const editor = createErd(host, {
  schema,
  // Register only the databases you use
  formats: [
    oracleDdl,
    mssqlDdl,
    postgresqlDdl,
    mysqlDdl,
    sqliteDdl,
  ],
  fonts: { webFonts: [] },
});
// Start at 100%: the content's top-left 24 px
// inside the canvas
const bounds = editor.getContentBounds();
if (bounds) {
  editor.setViewport({
    x: bounds.x - editor.getViewInsets().left - 24,
    y: bounds.y - editor.getViewInsets().top - 24,
    zoom: 1,
  });
}

// Type cells follow the target database
// in the physical name view
editor.setView({ names: 'physical' });`,
  run(host: HTMLElement, lang: Lang): ErdEditor {
    const editor = createErd(host, {
      schema: loadSchema(ddlSampleErd(lang), erdAdapter).schema,
      formats: DDL_FORMATS,
      fonts: { webFonts: [] },
    });
    const start = startViewport(
      editor.getContentBounds(),
      editor.getViewInsets(),
      host.clientWidth,
    );
    if (start) editor.setViewport(start);
    editor.setView({ names: 'physical' });
    return editor;
  },
} satisfies Demo;

const target = {
  keyCalls: ['editor.execute({', "type: 'updateSchema'", 'set: { target: '],
  snippet: `// Schema.target picks the database the type
// cells show. One undoable command
editor.execute({
  type: 'updateSchema',
  set: { target: 'oracle' },
});`,
  run(editor: ErdEditor, db: DatabaseId): CommandResult {
    return editor.execute({ type: 'updateSchema', set: { target: db } });
  },
} satisfies Demo;

const override = {
  keyCalls: [
    'editor.execute({',
    "type: 'updateColumn'",
    "columnId: 'customer.email'",
    'physicalTypes: ',
  ],
  snippet: `// One type per database; a database left out
// keeps the default mapping.
// physicalTypes: undefined removes them all
editor.execute({
  type: 'updateColumn',
  tableId: 'customer',
  columnId: 'customer.email',
  set: {
    physicalTypes: {
${DATABASES.map((db) => `      ${db}: '${EMAIL_TYPES[db]}',`).join('\n')}
    },
  },
});`,
  run(editor: ErdEditor, on: boolean): CommandResult {
    return editor.execute({
      type: 'updateColumn',
      tableId: 'customer',
      columnId: 'customer.email',
      set: { physicalTypes: on ? EMAIL_TYPES : undefined },
    });
  },
} satisfies Demo;

const exportDdl = {
  keyCalls: ['editor.serialize('],
  snippet: `// The format name is the adapter name '<db>.sql'
const ddl = editor.serialize('postgresql.sql');

// What the database cannot express becomes a
// "-- erd-js: <element> — <reason>" comment
// before the statement, never invented SQL
const warnings = ddl
  .split('\\n')
  .filter((line) => line.startsWith('-- erd-js: '));`,
  run(editor: ErdEditor, db: DatabaseId): string {
    return editor.serialize(ddlFormat(db));
  },
} satisfies Demo;

const importDdl = {
  keyCalls: ['editor.load({ format: '],
  snippet: `// Reads the SQL with the adapter registered at
// creation and replaces the diagram. Unknown
// statements are skipped and listed in errors;
// with no CREATE TABLE at all, nothing changes
const result = editor.load({
  format: 'postgresql.sql',
  text: sql,
});
if (result.ok) {
  for (const e of result.errors) {
    console.warn(\`\${e.line}:\${e.column} \${e.message}\`);
  }
} else {
  console.warn(result.reason.code);
}`,
  run(editor: ErdEditor, db: DatabaseId, sql: string): ReturnType<ErdEditor['load']> {
    return editor.load({ format: ddlFormat(db), text: sql });
  },
} satisfies Demo;

export const DDL_DEMOS = { create, target, override, export: exportDdl, import: importDdl };
