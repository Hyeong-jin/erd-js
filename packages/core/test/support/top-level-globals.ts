// AC-CORE-024 정적 검사 도구: 모듈 최상위(import할 때 바로 실행되는 코드)에서 브라우저 전역을 참조하는 곳을 찾는다.
// TypeScript 컴파일러 API로 구문 트리를 훑는다. 문자열 검색과 달리 주석, 문자열, 속성 이름, 타입 위치를 세지 않는다.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';

/** REQ-CORE-024가 import 시점에 접근하지 말라고 정한 이름 */
export const DOM_GLOBALS: readonly string[] = ['window', 'document', 'navigator'];

/** REQ-ENG-024가 엔진 진입점 import 시점에 접근하지 말라고 정한 이름(SPEC-ENGINE-001 M7b T-063) */
export const ENGINE_DOM_GLOBALS: readonly string[] = [
  ...DOM_GLOBALS,
  'Worker',
  'FontFace',
  'matchMedia',
];

export interface TopLevelReference {
  readonly name: string;
  /** 1부터 세는 줄 번호 */
  readonly line: number;
}

function parse(fileName: string, text: string): ts.SourceFile {
  return ts.createSourceFile(fileName, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === kind);
}

/** 식별자가 그 이름의 전역 값을 읽는 자리인지. 선언 이름, 다른 객체의 속성 이름은 참조가 아니다 */
function isReference(id: ts.Identifier): boolean {
  const parent = id.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === id) {
    // globalThis.window 처럼 전역 객체를 거쳐 읽는 것은 참조로 센다.
    return ts.isIdentifier(parent.expression) && parent.expression.text === 'globalThis';
  }
  if (ts.isPropertyAssignment(parent) && parent.name === id) return false;
  if (ts.isBindingElement(parent) && parent.propertyName === id) return false;
  if (
    (ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isBindingElement(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isEnumMember(parent)) &&
    parent.name === id
  ) {
    return false;
  }
  return !(
    ts.isImportSpecifier(parent) ||
    ts.isExportSpecifier(parent) ||
    ts.isImportClause(parent) ||
    ts.isNamespaceImport(parent) ||
    ts.isLabeledStatement(parent) ||
    ts.isBreakOrContinueStatement(parent)
  );
}

function stripParens(node: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(node) ? stripParens(node.expression) : node;
}

// @MX:NOTE: [AUTO] "모듈 최상위"의 기준 — 함수·화살표·메서드·접근자·생성자 몸체와 인스턴스 필드 초기값은 호출 시점(지연), 정적 필드·정적 블록·계산된 이름·즉시 호출 함수는 import 시점이다.
/**
 * 소스 하나에서 `names`를 모듈 최상위에서 참조하는 곳을 찾는다.
 * `text`를 주지 않으면 `fileName`을 읽는다.
 */
export function scanTopLevelReferences(
  fileName: string,
  text: string | undefined,
  names: readonly string[],
): TopLevelReference[] {
  const source = parse(fileName, text ?? readFileSync(fileName, 'utf8'));
  const targets = new Set(names);
  const found: TopLevelReference[] = [];

  const visit = (node: ts.Node, deferred: boolean): void => {
    // 타입과 ambient 선언은 실행되지 않는다.
    if (
      ts.isTypeNode(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      hasModifier(node, ts.SyntaxKind.DeclareKeyword)
    ) {
      return;
    }
    if (ts.isIdentifier(node)) {
      if (!deferred && targets.has(node.text) && isReference(node)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        found.push({ name: node.text, line: line + 1 });
      }
      return;
    }
    // 바로 호출하는 함수 식은 import 시점에 몸체까지 실행된다.
    if (ts.isCallExpression(node)) {
      const callee = stripParens(node.expression);
      if (ts.isFunctionExpression(callee) || ts.isArrowFunction(callee)) {
        ts.forEachChild(callee, (child) => visit(child, deferred));
        node.arguments.forEach((arg) => visit(arg, deferred));
        return;
      }
    }
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node)
    ) {
      ts.forEachChild(node, (child) => visit(child, true));
      return;
    }
    if (
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isConstructorDeclaration(node)
    ) {
      // 계산된 이름은 클래스를 정의할 때 계산된다. 나머지는 호출할 때 실행된다.
      ts.forEachChild(node, (child) => visit(child, child === node.name ? deferred : true));
      return;
    }
    if (ts.isPropertyDeclaration(node) && !hasModifier(node, ts.SyntaxKind.StaticKeyword)) {
      ts.forEachChild(node, (child) => visit(child, child === node.name ? deferred : true));
      return;
    }
    ts.forEachChild(node, (child) => visit(child, deferred));
  };

  visit(source, false);
  return found;
}

function moduleSpecifiers(source: ts.SourceFile): string[] {
  const specifiers: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      specifiers.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return specifiers;
}

function resolveRelative(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier);
  const candidates = [base.replace(/\.js$/, '.ts'), `${base}.ts`, resolve(base, 'index.ts')];
  const found = candidates.find((path) => existsSync(path) && path.endsWith('.ts'));
  if (found === undefined) throw new Error(`cannot resolve "${specifier}" from ${from}`);
  return found;
}

/**
 * 진입점 파일에서 상대 경로 import·export·동적 import를 따라 닿는 소스 파일 전부(진입점 포함).
 * 패키지 import(js-yaml 등)는 따라가지 않는다. 타입 전용 import도 포함한다(검사 범위를 넓게 잡는다).
 */
export function collectModuleGraph(entryFiles: readonly string[]): string[] {
  const seen = new Set<string>();
  const queue = [...entryFiles];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = parse(file, readFileSync(file, 'utf8'));
    for (const specifier of moduleSpecifiers(source)) {
      if (specifier.startsWith('.')) queue.push(resolveRelative(file, specifier));
    }
  }
  return [...seen].sort();
}
