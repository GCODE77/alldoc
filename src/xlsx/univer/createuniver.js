// Univer 생성 도우미.
//
// 이 파일은 IeumOffice(https://github.com/pblsketch/ieumoffice)의
// apps/sheets/src/renderer/create-univer.ts (Apache License 2.0)를 JavaScript 로 옮기고 고친 것이다.
// 원본: Copyright 2026 Mainfunc, Inc. (GenOffice) 및 IeumOffice 기여자, Apache-2.0.
// 변경: TypeScript 타입 제거, 협업(collaboration) 관련 없음(원본도 생략), 중복 등록 오류 문구를 한국어로 바꿈.
// Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in
// compliance with the License. You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
// 라이선스 전문과 NOTICE 는 THIRD_PARTY_NOTICES.md 와 앱 안 "오픈소스 라이선스" 화면에 있다.
//
// 왜 필요한가: `@univerjs/presets` 메타 패키지는 모든 preset 을 묶으면서 독점 `@univerjs-pro/*` 패키지를
// 끌어온다. 우리는 Apache-2.0 인 개별 `@univerjs/preset-sheets-*` 만 쓰고, 합치는 작은 함수만 여기에 둔다.
import { LogLevel, Univer } from '@univerjs/core';
import { FUniver } from '@univerjs/core/facade';

export function createUniver(options) {
  const { presets = [], plugins = [], override = [], ...univerConfig } = options;
  const univer = new Univer({ logLevel: LogLevel.WARN, ...univerConfig, override });

  // 뒤에 등록한 것이 이긴다(preset 끼리). 직접 적은 plugins 는 preset 이 이미 넣은 것과 겹치면 안 된다.
  const registry = new Map();
  for (const entry of presets) {
    const preset = Array.isArray(entry) ? entry[0] : entry;
    for (const pluginEntry of preset.plugins) {
      const [plugin, pluginOptions] = Array.isArray(pluginEntry) ? pluginEntry : [pluginEntry, undefined];
      registry.delete(plugin.pluginName);
      registry.set(plugin.pluginName, { plugin, options: pluginOptions });
    }
  }
  for (const pluginEntry of plugins) {
    const [plugin, pluginOptions] = Array.isArray(pluginEntry) ? pluginEntry : [pluginEntry, undefined];
    if (registry.has(plugin.pluginName)) throw new Error('플러그인 중복 등록: ' + plugin.pluginName);
    registry.set(plugin.pluginName, { plugin, options: pluginOptions });
  }
  for (const { plugin, options: pluginOptions } of registry.values()) univer.registerPlugin(plugin, pluginOptions);

  return { univer, univerAPI: FUniver.newAPI(univer) };
}
