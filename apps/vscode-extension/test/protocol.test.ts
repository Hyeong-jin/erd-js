// 메시지 모양 검사 시험 (SPEC-VSCODE-001 design.md §2.1, plan.md §D "들어온 웹뷰 메시지는 모양 검사 뒤에만 쓴다").
// 웹뷰는 신뢰할 수 없는 입력원이다: 모르는 종류·잘못된 필드는 버리고(null), 알려진 필드만 담은 새 객체를 돌려준다.
import { describe, expect, it } from 'vitest';
import {
  DIALECTS,
  EXPORT_FORMATS,
  parseExportArgs,
  parseHostMessage,
  parseImageArgs,
  parseImportArgs,
  parseNewDiagramArgs,
  parseWebviewMessage,
} from '../src/logic/protocol.ts';

describe('parseWebviewMessage (webview → extension host)', () => {
  it('accepts every known message shape and keeps only the known fields', () => {
    expect(parseWebviewMessage({ type: 'ready', extra: 1 })).toEqual({ type: 'ready' });
    expect(parseWebviewMessage({ type: 'edit', text: 'T', baseVersion: 3, x: true })).toEqual({
      type: 'edit',
      text: 'T',
      baseVersion: 3,
    });
    expect(parseWebviewMessage({ type: 'undo' })).toEqual({ type: 'undo' });
    expect(parseWebviewMessage({ type: 'redo' })).toEqual({ type: 'redo' });
    expect(parseWebviewMessage({ type: 'clipboardWrite', text: 'c' })).toEqual({
      type: 'clipboardWrite',
      text: 'c',
    });
    expect(parseWebviewMessage({ type: 'clipboardRead' })).toEqual({ type: 'clipboardRead' });
    for (const command of ['erdJs.import', 'erdJs.export', 'erdJs.reopenAsText']) {
      expect(parseWebviewMessage({ type: 'runCommand', command })).toEqual({
        type: 'runCommand',
        command,
      });
    }
    expect(parseWebviewMessage({ type: 'log', text: 'hi' })).toEqual({ type: 'log', text: 'hi' });
    const data = new Uint8Array([1, 2]);
    expect(parseWebviewMessage({ type: 'image', id: 1, data, reduced: false, x: 1 })).toEqual({
      type: 'image',
      id: 1,
      data,
      reduced: false,
    });
    expect(parseWebviewMessage({ type: 'imageFailed', id: 1, reason: 'r' })).toEqual({
      type: 'imageFailed',
      id: 1,
      reason: 'r',
    });
    const spike = {
      webgl2: true,
      worker: 'module',
      mainThreadWarning: false,
      rendered: true,
      loadErrors: 0,
    };
    expect(parseWebviewMessage({ type: 'spike', ...spike, junk: 1 })).toEqual({
      type: 'spike',
      ...spike,
    });
    expect(parseWebviewMessage({ type: 'spike', ...spike, loadErrors: null })).toMatchObject({
      loadErrors: null,
    });
  });

  it('rejects non-objects, unknown types and wrong field types', () => {
    const rejected: unknown[] = [
      null,
      undefined,
      'ready',
      42,
      [],
      { type: 'save' },
      { type: 7 },
      { text: 'no type' },
      { type: 'edit', text: 'T' },
      { type: 'edit', text: 1, baseVersion: 1 },
      { type: 'edit', text: 'T', baseVersion: -1 },
      { type: 'edit', text: 'T', baseVersion: 1.5 },
      { type: 'edit', text: 'T', baseVersion: '1' },
      { type: 'edit', text: 'T', baseVersion: Number.NaN },
      { type: 'clipboardWrite' },
      { type: 'runCommand', command: 'workbench.action.files.save' },
      { type: 'runCommand' },
      { type: 'log', text: {} },
      { type: 'image', id: 1, data: 'x', reduced: false },
      { type: 'image', id: 1, data: new Uint8Array(1) },
      { type: 'image', id: 'a', data: new Uint8Array(1), reduced: false },
      { type: 'imageFailed', id: 1 },
      { type: 'spike', webgl2: 'yes' },
      {
        type: 'spike',
        webgl2: true,
        worker: 'shared',
        mainThreadWarning: false,
        rendered: true,
        loadErrors: 0,
      },
      {
        type: 'spike',
        webgl2: true,
        worker: 'module',
        mainThreadWarning: false,
        rendered: true,
        loadErrors: '0',
      },
    ];
    for (const value of rejected) expect(parseWebviewMessage(value)).toBe(null);
  });
});

describe('parseHostMessage (extension host → webview)', () => {
  it('accepts every known message shape', () => {
    const init = {
      type: 'init',
      text: 'T',
      version: 1,
      format: 'erd',
      themeKind: 2,
      diagnostics: false,
    };
    expect(parseHostMessage({ ...init, junk: 1 })).toEqual(init);
    expect(parseHostMessage({ ...init, format: null })).toEqual({ ...init, format: null });
    expect(parseHostMessage({ ...init, diagnostics: undefined })).toEqual(init);
    expect(parseHostMessage({ type: 'update', text: 'U', version: 2 })).toEqual({
      type: 'update',
      text: 'U',
      version: 2,
    });
    expect(parseHostMessage({ type: 'ack', version: 3 })).toEqual({ type: 'ack', version: 3 });
    expect(parseHostMessage({ type: 'history', undo: true, redo: false })).toEqual({
      type: 'history',
      undo: true,
      redo: false,
    });
    expect(parseHostMessage({ type: 'theme', themeKind: 4 })).toEqual({
      type: 'theme',
      themeKind: 4,
    });
    for (const subjectAreaId of ['a1', null]) {
      expect(parseHostMessage({ type: 'captureImage', id: 2, subjectAreaId, x: 1 })).toEqual({
        type: 'captureImage',
        id: 2,
        subjectAreaId,
      });
    }
    expect(parseHostMessage({ type: 'clipboardText', text: '' })).toEqual({
      type: 'clipboardText',
      text: '',
    });
  });

  it('rejects unknown types and wrong field types', () => {
    const rejected: unknown[] = [
      null,
      { type: 'init', text: 'T', version: 1, format: 'sql', themeKind: 2 },
      { type: 'init', text: 'T', version: 1, format: 'erd' },
      { type: 'init', text: 'T', version: 1, format: 'erd', themeKind: 2, diagnostics: 'yes' },
      { type: 'update', text: 'U' },
      { type: 'update', text: 'U', version: -2 },
      { type: 'ack' },
      { type: 'theme', themeKind: 'dark' },
      { type: 'history', undo: 1, redo: false },
      { type: 'history', undo: true },
      { type: 'clipboardText' },
      { type: 'captureImage', id: 2 },
      { type: 'captureImage', subjectAreaId: null },
      { type: 'edit', text: 'T', baseVersion: 1 },
    ];
    for (const value of rejected) expect(parseHostMessage(value)).toBe(null);
  });
});

// 프로그램 호출 인자(design.md §5.3). URI 판정은 접착 모듈이 주입한다: 여기서는 'uri:'로 시작하는 문자열만 URI로 본다
describe('programmatic command arguments (design.md §5.3)', () => {
  const toUri = (value: unknown): string | null =>
    typeof value === 'string' && value.startsWith('uri:') ? value : null;

  it('accepts export { format, target } for every export format and keeps only known fields', () => {
    for (const format of EXPORT_FORMATS) {
      expect(parseExportArgs({ format, target: 'uri:t', extra: 1 }, toUri)).toEqual({
        format,
        target: 'uri:t',
      });
    }
  });

  it('rejects export arguments with an unknown format or a target that is not a URI', () => {
    const rejected: unknown[] = [
      null,
      'uri:t',
      [],
      { format: 'csv', target: 'uri:t' },
      { format: 'postgres.sql', target: 'uri:t' },
      { format: 'json' },
      { format: 'json', target: '/plain/path' },
    ];
    for (const value of rejected) expect(parseExportArgs(value, toUri)).toBe(null);
  });

  it('accepts the PNG export { format: png, target, subjectAreaId? } and rejects other shapes', () => {
    expect(parseImageArgs({ format: 'png', target: 'uri:t' }, toUri)).toEqual({
      target: 'uri:t',
      subjectAreaId: null,
    });
    expect(parseImageArgs({ format: 'png', target: 'uri:t', subjectAreaId: 'a1' }, toUri)).toEqual({
      target: 'uri:t',
      subjectAreaId: 'a1',
    });
    for (const value of [
      null,
      { format: 'erd', target: 'uri:t' },
      { format: 'png', target: '/plain' },
      { format: 'png', target: 'uri:t', subjectAreaId: 1 },
    ])
      expect(parseImageArgs(value, toUri)).toBe(null);
  });

  it('accepts import { source } and { source, dialect } for the five dialects', () => {
    expect(parseImportArgs({ source: 'uri:s' }, toUri)).toEqual({ source: 'uri:s' });
    for (const dialect of DIALECTS) {
      expect(parseImportArgs({ source: 'uri:s', dialect, x: 0 }, toUri)).toEqual({
        source: 'uri:s',
        dialect,
      });
    }
  });

  it('rejects import arguments with an unknown dialect or a missing source', () => {
    const rejected: unknown[] = [
      undefined,
      { dialect: 'postgresql' },
      { source: 3 },
      { source: 'uri:s', dialect: 'postgres' },
      { source: 'uri:s', dialect: 1 },
    ];
    for (const value of rejected) expect(parseImportArgs(value, toUri)).toBe(null);
  });

  it('accepts newDiagram { target } only', () => {
    expect(parseNewDiagramArgs({ target: 'uri:n', y: 2 }, toUri)).toEqual({ target: 'uri:n' });
    for (const value of [null, {}, { target: 'n.erd' }, 'uri:n'] as unknown[]) {
      expect(parseNewDiagramArgs(value, toUri)).toBe(null);
    }
  });

  it('lists the five DDL dialects of @erd-js/ddl', () => {
    expect(DIALECTS).toEqual(['oracle', 'mssql', 'postgresql', 'mysql', 'sqlite']);
  });
});
