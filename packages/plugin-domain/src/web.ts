// @erd-js/plugin-domain 부분 파일 web(SPEC-PLUGIN-002 REQ-PLG2-020·021, design.md §9). 빌드하면 dist/web.mjs 하나가 되고
// 아무것도 import하지 않는다(AC-PLG2-021). 이 파일은 타입만 import한다: 도메인 연산은 같은 플러그인 core의 공개 기능(context.exports)으로만
// 부르고 core 코드를 묶지 않는다(test/web-self-contained.test.ts). 모듈 최상위에서는 전역(document·window·setTimeout)을 읽지 않는다.
// 화면: 도메인 패널(목록·만들기·고치기·지우기), 컬럼 섹션 "도메인", 타입 불일치 배지, 지우기 확인 대화상자, 적용 토스트, 명령 "도메인 편집", 스타일
import type { SlotHandle, WebPluginContext } from '@erd-js/core/plugins';
import type { Domain, DomainInput } from './model.js';
import type { DomainOps, DomainResult } from './ops.js';

/** 화면 문구(ko·en). locale이 ko로 시작하면 한국어 */
const LABELS = {
  ko: {
    panel: '도메인',
    section: '도메인',
    none: '없음',
    name: '이름',
    physicalName: '물리명',
    logicalType: '논리 타입',
    length: '길이',
    precision: '정밀도',
    scale: '소수 자릿수',
    nullable: 'NULL 허용',
    create: '만들기',
    save: '저장',
    cancel: '취소',
    edit: '고치기',
    remove: '지우기',
    empty: '도메인이 없습니다',
    linked: (n: number) => `컬럼 ${n}개`,
    confirmTitle: '도메인 지우기',
    confirm: (name: string, n: number) => `도메인 ${name}을 지우면 컬럼 ${n}개의 연결이 끊깁니다`,
    applied: (name: string, n: number) => `도메인 ${name}을 컬럼 ${n}개에 적용`,
    mismatch: (name: string) => `도메인 ${name}과 타입이 다름`,
    command: '도메인 편집',
  },
  en: {
    panel: 'Domains',
    section: 'Domain',
    none: 'None',
    name: 'Name',
    physicalName: 'Physical name',
    logicalType: 'Logical type',
    length: 'Length',
    precision: 'Precision',
    scale: 'Scale',
    nullable: 'Nullable',
    create: 'Create',
    save: 'Save',
    cancel: 'Cancel',
    edit: 'Edit',
    remove: 'Delete',
    empty: 'No domains',
    linked: (n: number) => `${n} column${n === 1 ? '' : 's'}`,
    confirmTitle: 'Delete domain',
    confirm: (name: string, n: number) =>
      `Deleting domain ${name} unlinks ${n} column${n === 1 ? '' : 's'}`,
    applied: (name: string, n: number) =>
      `Applied domain ${name} to ${n} column${n === 1 ? '' : 's'}`,
    mismatch: (name: string) => `Type differs from domain ${name}`,
    command: 'Edit domains',
  },
};

type Labels = (typeof LABELS)['ko'];

/** 스타일(ui.style, @layer erd-plugin 안). 클래스는 모두 erd-p-domain- 접두어, 색은 내장 토큰 CSS 변수 */
export const STYLE = `
.erd-p-domain-list{list-style:none;margin:0 0 8px;padding:0}
.erd-p-domain-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:4px 0;border-bottom:1px solid var(--erd-border);color:var(--erd-text)}
.erd-p-domain-text{flex:1 1 100%}
.erd-p-domain-empty{margin:0 0 8px;color:var(--erd-text)}
.erd-p-domain-form{display:grid;gap:4px}
.erd-p-domain-field{display:grid;gap:2px;color:var(--erd-text)}
.erd-p-domain-check{display:flex;align-items:center;gap:4px;color:var(--erd-text)}
.erd-p-domain-actions{display:flex;gap:4px}
.erd-p-domain-error{margin:0;color:var(--erd-warn)}
`;

/** 컬럼과 도메인의 타입 칸이 같은가(core 점검 type-mismatch와 같은 여섯 칸 비교, dataType은 대소문자를 가리지 않음) */
function sameType(column: ColumnLike, domain: Domain): boolean {
  return (
    column.dataType.toUpperCase() === domain.logicalType.toUpperCase() &&
    column.length === domain.length &&
    column.precision === domain.precision &&
    column.scale === domain.scale &&
    column.nullable === domain.nullable &&
    column.defaultValue === domain.defaultValue
  );
}

interface ColumnLike {
  readonly id: string;
  readonly dataType: string;
  readonly length?: number;
  readonly precision?: number;
  readonly scale?: number;
  readonly nullable: boolean;
  readonly defaultValue?: string;
  readonly extra?: unknown;
}

interface SchemaLike {
  readonly tables: readonly { readonly columns: readonly ColumnLike[] }[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 컬럼이 가리키는 도메인 id(`extra.plugins[id].value.domainId`, core linkOf와 같은 경로). 없거나 모양이 틀리면 undefined */
export function linkOf(column: ColumnLike, pluginId: string): string | undefined {
  const space = isRecord(column.extra) ? column.extra['plugins'] : undefined;
  const entry = isRecord(space) ? space[pluginId] : undefined;
  const value = isRecord(entry) ? entry['value'] : undefined;
  const id = isRecord(value) ? value['domainId'] : undefined;
  return typeof id === 'string' ? id : undefined;
}

/**
 * 타입이 연결 도메인과 다른 컬럼(design.md §9: core 점검 type-mismatch 규칙을 다시 적은 것). 없는 도메인을 가리키는 컬럼은 넣지 않는다
 * (그것은 missing-domain). test/web.test.ts가 core 점검의 type-mismatch 대상과 같은지 본다
 */
export function mismatchedColumns(
  schema: SchemaLike,
  domains: readonly Domain[],
  pluginId: string,
): { readonly columnId: string; readonly domain: Domain }[] {
  const byId = new Map(domains.map((d) => [d.id, d]));
  const out: { columnId: string; domain: Domain }[] = [];
  for (const table of schema.tables) {
    for (const column of table.columns) {
      const id = linkOf(column, pluginId);
      const domain = id === undefined ? undefined : byId.get(id);
      if (domain !== undefined && !sameType(column, domain))
        out.push({ columnId: column.id, domain });
    }
  }
  return out;
}

/** 타입 칸 글: DECIMAL(10,2), VARCHAR(20) */
const typeText = (d: Domain): string => {
  const args = d.length !== undefined ? [d.length] : [d.precision, d.scale];
  const shown = args.filter((a) => a !== undefined);
  return shown.length > 0 ? `${d.logicalType}(${shown.join(',')})` : d.logicalType;
};

/** 다시 점검 쉼(점검 패널과 같은 300 ms, plan.md §I) */
const RECHECK_MS = 300;

// @MX:ANCHOR: [AUTO] 도메인 web 부분 입구 — 런타임 web 단계(createWebContext 뒤)가 편집기마다 한 번 부른다
// @MX:REASON: 선언 파일 contributes의 화면 자리 여섯(inspector·panel·dialog·command·decoration·theme)과 여기서 부르는 ui 함수가 맞아야 한다(아니면 undeclared-slot)
/** web 붙이기: 패널·섹션·명령·스타일을 등록하고 장식을 계산한다. 해제 함수는 다시 점검 타이머를 지운다 */
export function attach(context: WebPluginContext): () => void {
  const { pluginId, ui } = context;
  const L: Labels = context.locale.toLowerCase().startsWith('ko') ? LABELS.ko : LABELS.en;
  const ops = context.exports as Partial<DomainOps>;

  /** 문서의 도메인 목록(context.data.get — 이관을 거친다) */
  const domains = (): Domain[] => {
    const read = context.data.get('document');
    const value = read.ok ? read.value : undefined;
    const list = isRecord(value) ? value['domains'] : undefined;
    return Array.isArray(list)
      ? (list.filter((d) => isRecord(d) && typeof d['id'] === 'string') as unknown as Domain[])
      : [];
  };
  const columns = (): ColumnLike[] =>
    (context.schema() as unknown as SchemaLike).tables.flatMap((t) => [...t.columns]);
  const linkedCount = (id: string): number =>
    columns().filter((c) => linkOf(c, pluginId) === id).length;
  /** 연산 결과를 execute 한 번으로 실행한다. 실패면 이유 문장 */
  const run = (result: DomainResult | undefined): string | null => {
    if (result === undefined) return 'domain operations are unavailable';
    if (!result.ok) return result.reason.message;
    context.execute(result.command);
    return null;
  };

  // ── 패널 ──────────────────────────────────────────────────────────────────────────────
  const panels = new Set<() => void>();
  const refreshPanels = (): void => {
    for (const refresh of panels) refresh();
  };

  /** 지우기: 연결 컬럼이 있으면 모달 확인 뒤에만 지운다 */
  const remove = async (domain: Domain): Promise<void> => {
    const n = linkedCount(domain.id);
    if (n > 0) {
      const choice = await ui.dialog({
        title: L.confirmTitle,
        modal: true,
        body(el: HTMLElement) {
          const p = el.ownerDocument.createElement('p');
          p.textContent = L.confirm(domain.name, n);
          el.appendChild(p);
        },
        actions: [{ id: 'delete', label: L.remove }],
      });
      if (choice !== 'delete') return;
    }
    run(ops.deleteDomain?.(context.schema(), domain.id));
  };

  const panel = ui.panel({
    id: 'domains',
    title: L.panel,
    render(el: HTMLElement): SlotHandle {
      const doc = el.ownerDocument;
      const make = <K extends keyof HTMLElementTagNameMap>(
        tag: K,
        className: string,
        text?: string,
      ): HTMLElementTagNameMap[K] => {
        const node = doc.createElement(tag);
        if (className !== '') node.className = `erd-p-domain-${className}`;
        if (text !== undefined) node.textContent = text;
        return node;
      };
      const button = (text: string, onClick: () => void, label?: string): HTMLButtonElement => {
        const b = make('button', '', text);
        b.type = 'button';
        if (label !== undefined) b.setAttribute('aria-label', label);
        b.addEventListener('click', onClick);
        return b;
      };
      const list = make('ul', 'list');
      const empty = make('p', 'empty', L.empty);

      // 만들기·고치기 폼: 모든 입력칸에 label(design.md §10)
      const form = make('form', 'form');
      const fields = new Map<string, HTMLInputElement | HTMLSelectElement>();
      const field = (key: string, text: string, input: HTMLInputElement | HTMLSelectElement) => {
        const label = make('label', 'field');
        label.append(make('span', '', text), input);
        // 고르기 칸은 label 안에 있으면 접근 이름에 고른 값이 붙으므로 이름을 따로 준다
        input.setAttribute('aria-label', text);
        input.name = key;
        fields.set(key, input);
        form.appendChild(label);
      };
      const textInput = (key: string, text: string, numeric = false): void => {
        const input = doc.createElement('input');
        input.type = 'text';
        if (numeric) input.inputMode = 'numeric';
        field(key, text, input);
      };
      textInput('name', L.name);
      textInput('physicalName', L.physicalName);
      const typeSelect = doc.createElement('select');
      for (const t of context.logicalTypes) {
        const option = doc.createElement('option');
        option.value = t;
        option.textContent = t;
        typeSelect.appendChild(option);
      }
      field('logicalType', L.logicalType, typeSelect);
      textInput('length', L.length, true);
      textInput('precision', L.precision, true);
      textInput('scale', L.scale, true);
      const nullable = doc.createElement('input');
      nullable.type = 'checkbox';
      nullable.name = 'nullable';
      nullable.checked = true;
      const check = make('label', 'check');
      check.append(nullable, make('span', '', L.nullable));
      form.appendChild(check);
      const error = make('p', 'error');
      error.setAttribute('role', 'alert');
      error.hidden = true;
      const submit = make('button', '', L.create);
      submit.type = 'submit';
      const cancelEdit = button(L.cancel, () => reset());
      cancelEdit.hidden = true;
      const actions = make('div', 'actions');
      actions.append(submit, cancelEdit);
      form.append(error, actions);

      /** 고치는 도메인 id(null이면 만들기) */
      let editing: string | null = null;
      const value = (key: string): string => (fields.get(key)?.value ?? '').trim();
      const numberOf = (key: string): number | undefined | string => {
        const text = value(key);
        if (text === '') return undefined;
        const n = Number(text);
        return Number.isInteger(n) && n >= 0 ? n : text;
      };
      const showError = (message: string | null): void => {
        error.textContent = message ?? '';
        error.hidden = message === null;
      };
      const reset = (): void => {
        editing = null;
        form.reset();
        nullable.checked = true;
        submit.textContent = L.create;
        cancelEdit.hidden = true;
        showError(null);
      };
      const fill = (d: Domain): void => {
        editing = d.id;
        const set = (key: string, v: unknown): void => {
          const input = fields.get(key);
          if (input) input.value = v === undefined ? '' : String(v);
        };
        set('name', d.name);
        set('physicalName', d.physicalName);
        set('logicalType', d.logicalType);
        set('length', d.length);
        set('precision', d.precision);
        set('scale', d.scale);
        nullable.checked = d.nullable;
        submit.textContent = L.save;
        cancelEdit.hidden = false;
        showError(null);
        fields.get('name')?.focus();
      };
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const input: Record<string, unknown> = {
          name: value('name'),
          physicalName: value('physicalName'),
          logicalType: value('logicalType'),
          length: numberOf('length'),
          precision: numberOf('precision'),
          scale: numberOf('scale'),
          nullable: nullable.checked,
        };
        const schema = context.schema();
        const failed =
          editing === null
            ? run(ops.createDomain?.(schema, input as DomainInput))
            : run(ops.updateDomain?.(schema, editing, input as DomainInput));
        if (failed !== null) showError(failed);
        else reset();
      });

      const refresh = (): void => {
        const all = domains();
        list.replaceChildren();
        for (const d of all) {
          const row = make('li', 'row');
          row.dataset.domainId = d.id;
          row.append(
            make(
              'span',
              'text',
              `${d.name} · ${d.physicalName} · ${typeText(d)} · ${L.linked(linkedCount(d.id))}`,
            ),
            button(L.edit, () => fill(d), `${L.edit} ${d.name}`),
            button(L.remove, () => void remove(d), `${L.remove} ${d.name}`),
          );
          list.appendChild(row);
        }
        list.hidden = all.length === 0;
        empty.hidden = all.length > 0;
        if (editing !== null && !all.some((d) => d.id === editing)) reset();
      };
      el.append(list, empty, form);
      refresh();
      panels.add(refresh);
      return {
        update: refresh,
        destroy: () => void panels.delete(refresh),
      };
    },
  });

  // ── 컬럼 섹션 ──────────────────────────────────────────────────────────────────────────
  ui.section({
    id: 'domain',
    title: L.section,
    targets: ['column'],
    render(el: HTMLElement, target: { kind: string; id: string }): SlotHandle {
      const doc = el.ownerDocument;
      const label = doc.createElement('label');
      label.className = 'erd-p-domain-field';
      const caption = doc.createElement('span');
      caption.textContent = L.section;
      const select = doc.createElement('select');
      select.setAttribute('aria-label', L.section);
      label.append(caption, select);
      el.appendChild(label);
      // 내장 속성 패널이 읽기 전용이면(이름 칸 readonly) 고르기 칸도 끈다. 데이터 판이 더 새것이어도 끈다(data-newer)
      const hostReadOnly = (): boolean =>
        el.parentElement?.querySelector<HTMLInputElement>('input[data-field="physicalName"]')
          ?.readOnly === true;
      const sync = (): void => {
        const found = context.find(target.id);
        if (found?.kind !== 'column') return;
        const all = domains();
        const linked = linkOf(found.column as unknown as ColumnLike, pluginId) ?? '';
        const options: [string, string][] = [
          ['', L.none],
          ...all.map((d): [string, string] => [d.id, d.name]),
        ];
        if (linked !== '' && !all.some((d) => d.id === linked)) options.push([linked, linked]);
        select.replaceChildren(
          ...options.map(([v, text]) => {
            const option = doc.createElement('option');
            option.value = v;
            option.textContent = text;
            return option;
          }),
        );
        select.value = linked;
        const data = context.data.get('column', target.id);
        select.disabled = hostReadOnly() || (data.ok && data.readOnly);
      };
      select.addEventListener('change', () => {
        const id = select.value;
        if (id === '') {
          // 없음: 연결만 지운다(값 null = 연결 없음, 타입 칸은 그대로). execute 한 번
          context.data.set('column', target.id, null);
          return;
        }
        const domain = domains().find((d) => d.id === id);
        if (domain === undefined) return;
        if (run(ops.applyDomain?.(context.schema(), id, [target.id])) === null)
          ui.toast(L.applied(domain.name, 1));
      });
      sync();
      return { update: sync };
    },
  });

  // ── 명령 ──────────────────────────────────────────────────────────────────────────────
  ui.command({
    name: 'edit-domains',
    label: L.command,
    placements: ['toolbar'],
    run: () => void panel.focus(),
  });

  // ── 스타일 ────────────────────────────────────────────────────────────────────────────
  ui.style(STYLE);

  // ── 불일치 장식(모델 변경 뒤 300 ms 쉬고 다시 계산) ───────────────────────────────────────
  const decorate = (): void => {
    ui.decorate(
      mismatchedColumns(context.schema() as unknown as SchemaLike, domains(), pluginId).map(
        ({ columnId, domain }) => ({
          target: { kind: 'column', id: columnId },
          kind: 'badge',
          token: 'warning',
          text: L.mismatch(domain.name),
        }),
      ),
    );
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  context.on('change', () => {
    refreshPanels();
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      decorate();
    }, RECHECK_MS);
  });
  decorate();
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
}
