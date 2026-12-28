// 데모 컨트롤: 버튼, 체크 상자, 라디오 묶음. 모두 네이티브 요소라 키보드·보조 기술이 그대로 동작한다.

export function createButton(text: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'demo-button';
  button.textContent = text;
  button.addEventListener('click', onClick);
  return button;
}

export interface CheckboxOptions {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  /** 이름이 API 식별자(부품 이름 등)면 코드 글꼴로 보인다 */
  readonly code?: boolean;
}

export function createCheckbox({ label, checked, onChange, code }: CheckboxOptions): HTMLElement {
  const wrap = document.createElement('label');
  wrap.className = 'demo-check';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  const text = document.createElement(code ? 'code' : 'span');
  text.textContent = label;
  wrap.append(input, text);
  return wrap;
}

export interface RadioGroupOptions<V extends string> {
  readonly legend: string;
  /** 같은 페이지 안에서 겹치지 않는 name */
  readonly name: string;
  readonly options: readonly { readonly value: V; readonly label: string }[];
  readonly value: V;
  readonly onChange: (value: V) => void;
}

/** 붙은 단추 모양의 라디오 묶음(fieldset + legend) */
export function createRadioGroup<V extends string>(options: RadioGroupOptions<V>): HTMLElement {
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'demo-segment';
  const legend = document.createElement('legend');
  legend.className = 'visually-hidden';
  legend.textContent = options.legend;
  fieldset.append(legend);
  for (const option of options.options) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = options.name;
    input.value = option.value;
    input.checked = option.value === options.value;
    input.addEventListener('change', () => {
      if (input.checked) options.onChange(option.value);
    });
    const text = document.createElement('span');
    text.textContent = option.label;
    label.append(input, text);
    fieldset.append(label);
  }
  return fieldset;
}

/** 여러 체크 상자를 legend와 함께 묶는다 */
export function createCheckGroup(legend: string, items: readonly HTMLElement[]): HTMLElement {
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'demo-checks';
  const legendEl = document.createElement('legend');
  legendEl.textContent = legend;
  fieldset.append(legendEl, ...items);
  return fieldset;
}
