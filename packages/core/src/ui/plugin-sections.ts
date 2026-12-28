// 속성 패널의 플러그인 섹션 (SPEC-PLUGIN-002 REQ-PLG2-003, design.md §5.1). 단독 선택 대상(테이블·컬럼·관계)에 맞는 섹션을 본문 끝에
// 플러그인 id 차례로 붙인다. 그룹·캔버스 물건·여러 선택에는 붙이지 않는다. 화면 등록부(editor/plugin-ui-host.ts)만 읽고 /plugins는 import하지 않는다.
import {
  pluginUi,
  type PluginSectionKind,
  type PluginSlotHandle,
  type RegisteredSection,
} from '../editor/plugin-ui-host.js';
import type { ElementRef } from './model.js';

interface Placed {
  readonly entry: RegisteredSection;
  readonly box: HTMLElement;
  readonly handle: PluginSlotHandle | null;
}

export interface PluginSections {
  /** 속성 패널이 그릴 때마다 부른다. body는 본문(섹션을 끝에 붙인다) */
  sync(body: HTMLElement, ref: ElementRef | null): void;
  /** 등록이 바뀌면 부를 것을 정한다(해제 함수) */
  watch(onChange: () => void): () => void;
  /** 놓인 섹션을 모두 거둔다(destroy) */
  dispose(): void;
}

const targetOf = (ref: ElementRef | null): { kind: PluginSectionKind; id: string } | null =>
  ref === null
    ? null
    : ref.kind === 'table'
      ? { kind: 'table', id: ref.table.id }
      : ref.kind === 'column'
        ? { kind: 'column', id: ref.column.id }
        : ref.kind === 'relationship'
          ? { kind: 'relationship', id: ref.relationship.id }
          : null;

// @MX:NOTE: [AUTO] 보이는 대상(종류:id)이 같고 놓일 섹션 목록(등록 객체 그대로)이 같으면 update만 부른다(섹션 DOM·입력칸 초점·값 유지,
// plan.md R3). 대상이 바뀌거나 목록이 바뀌면 옛 섹션 destroy·새 섹션 render. 다른 자리(패널) 등록이 바뀌어도 섹션은 다시 그리지 않는다
/** 편집기 하나의 플러그인 섹션 관리자. makeBox는 내장 섹션 틀(h3 제목)을 만든다 */
export function createPluginSections(
  editor: object,
  makeBox: (name: string, title: string) => HTMLElement,
): PluginSections {
  const registry = pluginUi(editor);
  let placed: Placed[] = [];
  let shownKey = '';

  const clear = (): void => {
    const old = placed;
    placed = [];
    for (const p of old) {
      p.handle?.destroy();
      p.box.remove();
    }
  };

  return {
    sync(body, ref) {
      const target = targetOf(ref);
      const key = target ? `${target.kind}:${target.id}` : '';
      const wanted = target ? registry.sections.filter((s) => s.targets.includes(target.kind)) : [];
      const same =
        key === shownKey &&
        wanted.length === placed.length &&
        wanted.every((entry, i) => placed[i]?.entry === entry);
      if (same) {
        // 본문을 다시 그렸으면 같은 섹션 요소를 끝에 다시 붙인다(다시 render하지 않음)
        for (const p of placed) if (p.box.parentElement !== body) body.appendChild(p.box);
        for (const p of [...placed]) p.handle?.update();
        return;
      }
      clear();
      shownKey = key;
      if (!target) return;
      for (const entry of wanted) {
        const box = makeBox(`plugin:${entry.pluginId}/${entry.id}`, entry.title);
        box.setAttribute('data-erd-plugin-section', `${entry.pluginId}/${entry.id}`);
        body.appendChild(box);
        const handle = entry.render(box, { ...target });
        // render가 던졌으면 그 플러그인은 이미 떼어졌다: 빈 틀을 남기지 않는다
        if (handle === null) {
          box.remove();
          continue;
        }
        placed.push({ entry, box, handle });
      }
      // render 도중 떼어진 플러그인의 등록을 같은 목록으로 다시 맞춘다(다음 sync가 같다고 보도록)
      placed = placed.filter((p) => registry.sections.includes(p.entry));
    },
    watch: (onChange) => registry.subscribe(onChange),
    dispose: clear,
  };
}
