// 시험 준비: 사이트는 문구 파일을 언어별로 늦게 불러온다(design.md §9 개정 L1, M4 F-07).
// 시험 파일들은 translate(lang, key)로 두 언어를 바로 읽으므로 시작 전에 두 언어를 모두 불러 둔다.
import { LANGS, loadMessages } from '../src/i18n/i18n';

await Promise.all(LANGS.map((lang) => loadMessages(lang)));
