// AC-ENG-006 시험 데이터 (SPEC-ENGINE-001 M4 T-031).
// 처음 보는 한글 음절 10,000자(U+AC00부터), 한자 500자, 이모지 50자(U+1F600부터)를 논리명에 나눠 담는다.
// 한자는 KS X 1001 한자(한국어 문서에 쓰는 한자) 가운데 KS 코드 순서 앞쪽 500자다(호환 한자 U+F900대 제외).
// U+4E00부터 잇따라 고르면 KS X 1001에 없는 드문 한자(예: U+4E02)가 섞이는데, 그런 글자는 브라우저가 시스템 글꼴
// 목록 끝의 다른 글꼴을 처음 불러오느라 한 글자에 약 13 ms가 걸린다(M4 측정). 이 비용은 엔진이 아니라 운영체제 글꼴
// 대체 동작이라 시험 데이터에서 뺐다(progress.md M4 결정·잔여 위험).
// 테이블 하나 = 헤더 이름 6자 + 컬럼 4개 × 이름 3자(타입은 모두 'A', NULL 허용, 키 아님) = 시험 글자 18자.
// 테이블 104개(13열 × 8줄)를 한 묶음으로 두고 묶음마다 화면 위치 P1~P6 하나를 둔다(묶음끼리는 4,000px 떨어져 있어
// 한 화면에 한 묶음만 보인다). 한 위치에서 동시에 보이는 서로 다른 글자 = 104 × 18 + 'A' = 1,873자 ≤ 2,000.
// 여섯 위치를 합치면 10,550자를 모두 덮는다. P0은 따로 둔 테이블 10개(앞쪽 180자 재사용, 'A' 포함 181자 ≤ 200).
// 글자는 테이블 너비(estimateTableSize 최소 120px)에서 잘리지 않을 만큼 짧다(헤더 13px × 6자, 컬럼 12px × 3자).
import type { Schema, Table } from '../../src/model/index.js';

/** 화면 상태(브라우저 시험에 그대로 넘기는 단순 값) */
export interface GlyphViewport {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export const HANGUL_COUNT = 10_000;
export const HANJA_COUNT = 500;
export const EMOJI_COUNT = 50;

const range = (start: number, count: number): string[] =>
  Array.from({ length: count }, (_, i) => String.fromCodePoint(start + i));

/** KS X 1001 한자 앞쪽 500자(EUC-KR 0xCAA1부터 KS 순서, 호환 한자 제외). Python euc_kr 코덱으로 뽑았다 */
const KS_HANJA_500 =
  '伽佳假價加可呵哥嘉嫁家暇架枷柯歌珂痂稼苛茄街袈訶賈跏軻迦駕刻却各恪慤殼珏脚覺角閣侃刊墾奸姦干幹懇揀杆柬桿澗癎看磵稈竿簡肝艮艱諫間乫喝曷渴碣竭葛褐蝎鞨勘坎堪嵌感憾戡敢柑橄減甘疳監瞰紺邯鑑鑒龕匣岬甲胛鉀閘剛堈姜岡崗康强彊慷江畺疆糠絳綱羌腔舡薑襁講鋼降鱇介价個凱塏愷愾慨改槪漑疥皆盖箇芥蓋鎧開喀客坑粳羹醵倨去居巨拒据據擧渠炬祛距踞遽鉅鋸乾件健巾建愆楗腱虔蹇鍵騫乞傑杰桀儉劍劒檢瞼鈐黔劫怯迲偈憩揭擊格檄激膈覡隔堅牽犬甄絹繭肩見譴遣鵑抉決潔結缺訣兼慊箝謙鉗鎌京俓倞傾儆勁勍卿坰境庚徑慶憬擎敬景暻更梗涇炅烱璟璥瓊痙硬磬竟競絅經耕耿脛莖警輕逕鏡頃頸驚鯨係啓堺契季屆悸戒桂械棨溪界癸磎稽系繫繼計誡谿階鷄古叩告呱固姑孤尻庫拷攷故敲暠枯槁沽痼皐睾稿羔考股膏苦苽菰藁蠱袴誥辜錮雇顧高鼓哭斛曲梏穀谷鵠困坤崑昆梱棍滾琨袞鯤汨骨供公共功孔工恐恭拱控攻珙空蚣貢鞏串寡戈果瓜科菓誇課跨過鍋顆廓槨藿郭冠官寬慣棺款灌琯瓘管罐菅觀貫關館刮恝括适侊光匡壙廣曠洸炚狂珖筐胱鑛卦掛罫乖傀塊壞怪愧拐槐魁宏紘肱轟交僑咬喬嬌嶠巧攪敎校橋狡皎矯絞翹膠蕎蛟較轎郊餃驕鮫丘久九仇俱具勾區口句咎嘔坵垢寇嶇廐懼拘救枸柩構歐毆毬求溝灸狗玖球瞿矩究絿耉臼舅舊苟衢謳';

/** 시험 글자 10,550자(한글 → 한자 → 이모지 순서) */
export const GLYPH_TEST_CHARS: readonly string[] = [
  ...range(0xac00, HANGUL_COUNT),
  ...[...KS_HANJA_500].slice(0, HANJA_COUNT),
  ...range(0x1f600, EMOJI_COUNT),
];

const HEADER_CHARS = 6;
const COLUMNS = 4;
const COLUMN_CHARS = 3;
const PER_TABLE = HEADER_CHARS + COLUMNS * COLUMN_CHARS;
const BLOCK_COLS = 13;
const BLOCK_ROWS = 8;
const PER_BLOCK = BLOCK_COLS * BLOCK_ROWS;
const STEP_X = 125;
const STEP_Y = 120;
const BLOCK_GAP = 4_000;
const P0_X = -BLOCK_GAP;
const P0_TABLES = 10;
/** 컬럼 타입 글자(모든 위치에서 보이는 공통 글자) */
export const GLYPH_TYPE_TEXT = 'A';
/** 가까이 단계(컬럼 글자 9px 이상)이면서 한 묶음(1,620 × 956)이 화면(1280×800)에 다 들어가는 배율 */
export const GLYPH_BLOCK_ZOOM = 0.76;

function table(id: string, x: number, y: number, chars: readonly string[]): Table {
  return {
    id,
    physicalName: id,
    logicalName: chars.slice(0, HEADER_CHARS).join(''),
    position: { x, y },
    columns: Array.from({ length: COLUMNS }, (_, c) => {
      const from = HEADER_CHARS + c * COLUMN_CHARS;
      return {
        id: `${id}.c${c}`,
        physicalName: `c${c}`,
        logicalName: chars.slice(from, from + COLUMN_CHARS).join(''),
        dataType: GLYPH_TYPE_TEXT,
        nullable: true,
        primaryKey: false,
      };
    }),
  };
}

/** 테이블 i(0부터)에 담을 글자 18자. 끝에서 모자라면 앞에서 다시 쓴다 */
const charsOf = (i: number): string[] =>
  Array.from(
    { length: PER_TABLE },
    (_, k) => GLYPH_TEST_CHARS[(i * PER_TABLE + k) % GLYPH_TEST_CHARS.length] as string,
  );

const TABLE_COUNT = Math.ceil(GLYPH_TEST_CHARS.length / PER_TABLE);
/** 화면 위치 수(P1~P6) */
export const GLYPH_POSITION_COUNT = Math.ceil(TABLE_COUNT / PER_BLOCK);

export function glyphSchema(): Schema {
  const tables: Table[] = [];
  for (let i = 0; i < TABLE_COUNT; i++) {
    const block = Math.floor(i / PER_BLOCK);
    const j = i % PER_BLOCK;
    const x = block * BLOCK_GAP + (j % BLOCK_COLS) * STEP_X;
    const y = Math.floor(j / BLOCK_COLS) * STEP_Y;
    tables.push(table(`g${i}`, x, y, charsOf(i)));
  }
  for (let i = 0; i < P0_TABLES; i++) {
    tables.push(table(`p0_${i}`, P0_X + (i % 5) * STEP_X, Math.floor(i / 5) * STEP_Y, charsOf(i)));
  }
  return { version: 1, tables, relationships: [], groups: [], subjectAreas: [] };
}

/** 화면 위치: 0 = P0(컬럼 수준 확대, 배율 1), 1~6 = P1~P6(배율 0.76) */
export function glyphPosition(k: number): GlyphViewport {
  if (k === 0) return { x: P0_X - 20, y: -20, zoom: 1 };
  return { x: (k - 1) * BLOCK_GAP - 20, y: -20, zoom: GLYPH_BLOCK_ZOOM };
}

/** 위치 k에서 보여야 할 글자 집합(시험 데이터 정의에서 바로 계산, 엔진 코드를 쓰지 않는다) */
export function expectedGlyphChars(k: number): Set<string> {
  const out = new Set<string>([GLYPH_TYPE_TEXT]);
  const add = (i: number) => {
    for (const ch of charsOf(i)) out.add(ch);
  };
  if (k === 0) {
    for (let i = 0; i < P0_TABLES; i++) add(i);
    return out;
  }
  const from = (k - 1) * PER_BLOCK;
  for (let i = from; i < Math.min(from + PER_BLOCK, TABLE_COUNT); i++) add(i);
  return out;
}
