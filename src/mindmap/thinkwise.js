// Copyright 2026 Mainfunc, Inc. and IeumOffice (GenOffice) contributors
// Licensed under the Apache License, Version 2.0 (the "License"); you may not use this file except in compliance with the License.
// You may obtain a copy of the License at http://www.apache.org/licenses/LICENSE-2.0
// Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
//
// 출처: 이음오피스 apps/mindmap/src/main/thinkwise.ts (Apache-2.0).
// 변경(34A단계, AllDoc): TypeScript -> 브라우저 JavaScript. Node Buffer/zlib 대신 Uint8Array·DataView·pako.ungzip,
// @genoffice/compound-file 대신 SheetJS CFB(동적 import), xmind-engine 대신 결과를 단순 주제 나무({title, children, detached, side})로 돌려준다.
// 씽크와이즈 0407 형식(.twd): gzip 으로 감싼 OLE 파일 + 끝에 "0407MINDMAPPER ZIPFILE". OLE 의 Contents 흐름에 MFC 직렬화된 GNode/GBranch 가 있다.
import pako from 'pako';

export const MAX_THINKWISE_BYTES = 32 * 1024 * 1024;
export const MAX_TOPIC_DEPTH = 256;
const MAX_OBJECTS = 10_000;
const latin = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const ZIP_SUFFIX = latin('0407MINDMAPPER ZIPFILE');
const CONTENTS_HEADER = Uint8Array.from([0x48, 0xaf, 0x0a, 0, 7, 0, 4, 0]);
const FIRST_OBJECT = 317;
const BRANCH_BODY_BYTES = 196;
const G_NODE = latin('\xff\xff\x00\x00\x05\x00GNode');
const G_TEXT = latin('\xff\xff\x00\x00\x05\x00GText');
const G_BRANCH = latin('\xff\xff\x00\x00\x07\x00GBranch');

export class ThinkWiseError extends Error {}
function malformed() {
  throw new ThinkWiseError('Invalid ThinkWise 0407 map');
}

function classAt(bytes, offset, sig) {
  if (offset < 0 || offset + sig.length > bytes.length) return false;
  for (let i = 0; i < sig.length; i++) if (bytes[offset + i] !== sig[i]) return false;
  return true;
}
function indexOf(bytes, sig, from) {
  outer: for (let i = Math.max(0, from); i + sig.length <= bytes.length; i++) {
    for (let j = 0; j < sig.length; j++) if (bytes[i + j] !== sig[j]) continue outer;
    return i;
  }
  return -1;
}

function drawingObjects(bytes, dv) {
  if (!classAt(bytes, 0, CONTENTS_HEADER) || !classAt(bytes, FIRST_OBJECT, G_NODE)) return malformed();
  const count = dv.getUint16(FIRST_OBJECT - 2, true);
  if (count === 0 || count > MAX_OBJECTS) return malformed();
  const objects = [{ offset: FIRST_OBJECT, body: FIRST_OBJECT + G_NODE.length }];
  const firstBranch = indexOf(bytes, G_BRANCH, objects[0].body);
  for (let offset = objects[0].body; offset + 26 < bytes.length; offset++) {
    const tag = dv.getUint16(offset, true);
    if (tag < 0x8001) continue;
    const body = offset === firstBranch ? offset + G_BRANCH.length : offset + 2;
    if (body + BRANCH_BODY_BYTES > bytes.length) break;
    if (
      offset >= firstBranch && firstBranch >= 0 &&
      dv.getUint32(body + 16, true) === 7 &&
      dv.getUint16(body + 24, true) === 0x0103 &&
      dv.getUint16(body + 107, true) === 2 &&
      (offset === firstBranch || tag < 0xffff)
    ) {
      const parent = dv.getUint32(body + 171, true);
      const child = dv.getUint32(body + 175, true);
      const fromX = dv.getFloat64(body + 109, true);
      const toX = dv.getFloat64(body + 125, true);
      if (!parent || !child || !Number.isFinite(fromX) || !Number.isFinite(toX)) return malformed();
      objects.push({ offset, body, branch: { parent, child, side: toX < fromX ? 'left' : 'right' } });
      offset = body + BRANCH_BODY_BYTES - 1;
    } else if (tag === 0x8001 && dv.getUint32(body + 16, true) <= 0xff && bytes[body + 24] === 3) {
      objects.push({ offset, body });
      offset = body + 25;
    }
    if (objects.length > count) return malformed();
  }
  if (objects.length !== count) return malformed();
  return objects;
}

function readTitle(bytes, dv, object, end, decodeKorean) {
  for (let offset = object.body + 107; offset + 128 <= end; offset++) {
    const named = classAt(bytes, offset, G_TEXT);
    if (!named && dv.getUint16(offset, true) !== 0x8005) continue;
    const body = offset + (named ? G_TEXT.length : 2);
    if (body + 125 >= end) break;
    if (dv.getUint32(body + 16, true) !== 7 || bytes[body + 24] !== 3) continue;
    const count = dv.getUint16(body + 123, true);
    if (count > 512) return malformed();
    const lines = [];
    let pos = body + 125;
    for (let index = 0; index < count; index++) {
      if (pos >= end) return malformed();
      let length = bytes[pos++];
      if (length === 0xff) {
        if (pos + 2 > end) return malformed();
        length = dv.getUint16(pos, true);
        pos += 2;
      }
      if (length >= 0xfffe || pos + length > end) return malformed();
      lines.push(decodeKorean.decode(bytes.subarray(pos, pos + length)));
      pos += length;
    }
    const title = lines.join('\n').replace(/[\p{Cc}‪-‮⁦-⁩]/gu, (ch) => (ch === '\n' || ch === '\t' ? ch : ''));
    return [title, pos];
  }
  return malformed();
}

function handleIn(dv, start, end, handles) {
  let found = 0;
  for (let offset = start; offset + 4 <= end; offset++) {
    const handle = dv.getUint32(offset, true);
    if (!handles.has(handle)) continue;
    if (found && found !== handle) return malformed();
    found = handle;
  }
  return found;
}

const newTopic = (title) => ({ title, children: [] });

// .twd 바이트 -> { root: {title, children, detached}, layout: 'both'|'left'|'right' }
export async function importThinkWise(bytes, title) {
  if (bytes.length > MAX_THINKWISE_BYTES) return malformed();
  if (!classAt(bytes, bytes.length - ZIP_SUFFIX.length, ZIP_SUFFIX)) return malformed();
  let ole;
  try {
    ole = pako.ungzip(bytes.subarray(0, bytes.length - ZIP_SUFFIX.length));
  } catch {
    return malformed();
  }
  if (ole.length > MAX_THINKWISE_BYTES) return malformed();
  const { CFB } = await import('../common/sheetjs.js');
  let contents;
  try {
    const cfb = CFB.read(ole, { type: 'array' });
    const entry = CFB.find(cfb, 'Contents');
    contents = entry && entry.content ? Uint8Array.from(entry.content) : null;
  } catch {
    contents = null;
  }
  if (!contents) return malformed();
  const drawing = contents;
  const dv = new DataView(drawing.buffer, drawing.byteOffset, drawing.byteLength);
  const decodeKorean = new TextDecoder('euc-kr', { fatal: true });
  const objects = drawingObjects(drawing, dv);
  const branches = new Map();
  const handles = new Set();
  for (const { branch } of objects) {
    if (!branch) continue;
    if (branches.has(branch.child)) return malformed();
    branches.set(branch.child, branch);
    handles.add(branch.parent);
    handles.add(branch.child);
  }
  const rootEnd = objects[1] ? objects[1].offset : drawing.length;
  const [rootTitle, rootTitleEnd] = readTitle(drawing, dv, objects[0], rootEnd, decodeKorean);
  const root = newTopic(rootTitle || title);
  const nodes = new Map();
  const rootHandle = handleIn(dv, rootTitleEnd, rootEnd, handles);
  if (rootHandle) nodes.set(rootHandle, root);
  else if (branches.size) return malformed();

  const detached = [];
  for (let index = 1; index < objects.length; index++) {
    const object = objects[index];
    if (object.branch) continue;
    const end = objects[index + 1] ? objects[index + 1].offset : drawing.length;
    const [text, pos] = readTitle(drawing, dv, object, end, decodeKorean);
    const handle = handleIn(dv, pos, end, handles);
    if (handle) {
      if (nodes.has(handle)) return malformed();
      nodes.set(handle, newTopic(text));
    } else if (text) detached.push(newTopic(text));
  }

  const main = [];
  for (const [handle, topic] of nodes) {
    const branch = branches.get(handle);
    if (topic === root) {
      if (branch) return malformed();
      continue;
    }
    const parent = branch && nodes.get(branch.parent);
    if (!branch || !parent) return malformed();
    if (parent === root) main.push({ topic, side: branch.side });
    else parent.children.push(topic);
  }
  if (branches.size > 0 && branches.size !== nodes.size - 1) return malformed();
  const right = main.filter((m) => m.side === 'right');
  const left = main.filter((m) => m.side === 'left');
  let layout = 'both';
  if (right.length === 0 || left.length === 0) layout = left.length > 0 ? 'left' : 'right';
  for (const { topic } of [...right, ...left]) root.children.push(topic);
  const visited = new Set();
  const pending = [[root, 0]];
  while (pending.length > 0) {
    const [topic, depth] = pending.pop();
    if (depth > MAX_TOPIC_DEPTH || visited.has(topic)) return malformed();
    visited.add(topic);
    for (const child of topic.children) pending.push([child, depth + 1]);
  }
  if (branches.size > 0 && visited.size !== nodes.size) return malformed();
  root.detached = detached;
  return { root, layout };
}
