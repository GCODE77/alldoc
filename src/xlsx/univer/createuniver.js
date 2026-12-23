// Univer 띄우기. `@univerjs/presets` 메타 패키지는 독점 `@univerjs-pro/*` 를 끌어오므로 쓰지 않고,
// Apache-2.0 인 개별 `@univerjs/preset-sheets-*` 의 플러그인을 공개 API(registerPlugin, FUniver.newAPI)로 직접 등록한다.
import { LogLevel, Univer } from '@univerjs/core';
import { FUniver } from '@univerjs/core/facade';

// presets: [{ plugins: [Plugin | [Plugin, 설정]] }]. 여러 preset 에 든 같은 플러그인은 마지막 것 하나만 등록한다
export function createUniver({ presets = [], ...config }) {
  const univer = new Univer({ logLevel: LogLevel.WARN, ...config });
  const all = presets.flatMap((p) => p.plugins).map((p) => [].concat(p));
  const lastAt = Object.fromEntries(all.map(([Plugin], i) => [Plugin.pluginName, i]));
  all.forEach(([Plugin, setting], i) => { if (lastAt[Plugin.pluginName] === i) univer.registerPlugin(Plugin, setting); });
  return { univer, univerAPI: FUniver.newAPI(univer) };
}
