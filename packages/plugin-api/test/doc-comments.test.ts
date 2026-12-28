// AC-PLG-004(REQ-PLG-004): 타입 패키지. 내보낸 타입과 멤버마다 문서 주석, API 버전 0.1.0, 결과물 JS는 빈 모듈.
// 아래 타입 단언은 tsc(typecheck)가 본다: core 런타임 타입과 작성자 타입이 서로 맞는지 지킨다.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type {
  DataScope as CoreDataScope,
  FoundElement as CoreFoundElement,
  PluginClipboardHooks as CoreClipboardHooks,
  SchemaSnapshot as CoreSchemaSnapshot,
  ManifestCheck,
  PluginDataCommandsResult as CoreDataCommandsResult,
  PluginFailureReason as CoreFailureReason,
  PluginManifest as CoreManifest,
  PluginReasonCode as CoreReasonCode,
  PluginSlot as CoreSlot,
  PluginViolation as CoreViolation,
} from '@erd-js/core/plugins';
import type {
  DataScope,
  FoundElement,
  PluginClipboardHooks,
  SchemaSnapshot,
  PluginApiVersion,
  PluginDataCommandsResult,
  PluginFailureReason,
  PluginManifest,
  PluginReasonCode,
  PluginSlot,
  PluginViolation,
} from '../src/index.js';

/** 두 타입이 서로 대입 가능할 때만 `true` */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const typeChecks: [
  Same<PluginApiVersion, '0.1.0'>,
  Same<PluginReasonCode, CoreReasonCode>,
  Same<PluginSlot, CoreSlot>,
  Same<PluginViolation, CoreViolation>,
  Same<PluginManifest, CoreManifest>,
  Same<Extract<ManifestCheck, { ok: true }>['manifest'], PluginManifest>,
  Same<DataScope, CoreDataScope>,
  Same<PluginFailureReason, CoreFailureReason>,
  Same<PluginDataCommandsResult, CoreDataCommandsResult>,
  Same<SchemaSnapshot, CoreSchemaSnapshot>,
  Same<FoundElement, CoreFoundElement>,
  Same<PluginClipboardHooks, CoreClipboardHooks>,
] = [true, true, true, true, true, true, true, true, true, true, true, true];

const source = readFileSync(fileURLToPath(new URL('../src/index.ts', import.meta.url)), 'utf8');
const lines = source.split('\n');

/** 줄 i 바로 앞(빈 줄 없이)이 문서 주석으로 끝나는가 */
function hasDocBefore(i: number): boolean {
  const prev = lines[i - 1]?.trim() ?? '';
  if (!prev.endsWith('*/')) return false;
  for (let j = i - 1; j >= 0; j--) {
    const line = lines[j]?.trim() ?? '';
    if (line.startsWith('/**')) return true;
    if (!line.startsWith('*') && !line.endsWith('*/')) return false;
  }
  return false;
}

describe('@erd-js/plugin-api 문서 주석 — AC-PLG-004', () => {
  it('타입 단언이 모두 참이다(core 런타임 타입과 같은 모양)', () => {
    expect(typeChecks.every(Boolean)).toBe(true);
  });

  it('export interface·export type 선언마다 바로 앞에 /** 주석이 있다', () => {
    const declarations = lines
      .map((line, i) => ({ line, i }))
      .filter(({ line }) => /^export (interface|type) /.test(line));
    // 검사가 헛돌지 않게 하한을 둔다(M1 기준 28개)
    expect(declarations.length).toBeGreaterThanOrEqual(28);
    const missing = declarations.filter(({ i }) => !hasDocBefore(i)).map(({ line }) => line);
    expect(missing).toEqual([]);
  });

  it('멤버(readonly 필드)마다 바로 앞에 /** 주석이 있다', () => {
    const members = lines
      .map((line, i) => ({ line, i }))
      .filter(({ line }) => /^\s+readonly [A-Za-z]\w*\??:/.test(line));
    expect(members.length).toBeGreaterThanOrEqual(60);
    const missing = members.filter(({ i }) => !hasDocBefore(i)).map(({ line }) => line.trim());
    expect(missing).toEqual([]);
  });

  it("PluginApiVersion은 '0.1.0'이고 문서 주석에 그 버전이 적혀 있다", () => {
    const i = lines.findIndex((line) => line.startsWith('export type PluginApiVersion'));
    expect(lines[i]).toBe("export type PluginApiVersion = '0.1.0';");
    expect(lines[i - 1]).toMatch(/^\/\*\*.*0\.1\.0.*\*\/$/);
  });

  it('src는 타입만 내보낸다(실행 코드 내보내기 없음)', () => {
    expect(source).not.toMatch(/^export (const|let|var|function|class|default|\{)/m);
    expect(source).not.toMatch(/^import (?!type )/m);
  });

  it('빌드했다면 dist/index.js는 빈 모듈이다', () => {
    const dist = fileURLToPath(new URL('../dist/index.js', import.meta.url));
    if (!existsSync(dist)) return;
    const body = readFileSync(dist, 'utf8')
      .replace(/\/\/# sourceMappingURL=.*$/m, '')
      .trim();
    expect(['', 'export {};']).toContain(body);
  });
});
