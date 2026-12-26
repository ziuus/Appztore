import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

// Transpile the actual UI source and its local imports, render with real React SSR.
// No browser, image fetch, native install, Tauri IPC, external service or provider.
const files = new Map();
function loadTs(path) {
  if (files.has(path)) return files.get(path).exports;
  const module = { exports: {} };
  files.set(path, module);
  const localRequire = createRequire(path);
  const js = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    fileName: path,
  }).outputText;
  const require = spec => {
    if (!spec.startsWith('.')) return localRequire(spec);
    const p = resolve(dirname(path), spec);
    const found = [p, `${p}.ts`, `${p}.tsx`, resolve(p, 'index.ts'), resolve(p, 'index.tsx')]
      .find(candidate => existsSync(candidate) && statSync(candidate).isFile());
    if (!found) throw new Error(`Missing local fixture module ${spec}`);
    return loadTs(found);
  };
  new Function('module','exports','require',js)(module,module.exports,require);
  return module.exports;
}
const src = fileURLToPath(new URL('../src/', import.meta.url));
const { DiscoverView } = loadTs(resolve(src, 'components/views/DiscoverView.tsx'));
const { AppDetailOverlay } = loadTs(resolve(src, 'components/shared/AppDetailOverlay.tsx'));
const { AppCard } = loadTs(resolve(src, 'components/shared/AppCard.tsx'));
const forbidden = () => { throw new Error('Fixture must not run a live operation'); };
const image = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22/%3E';
const app = { id:'fixture:editor', name:'Fixture Editor', description:'Synthetic package', developer:'Fixture', category:'Development', icon_url:image, hero_image:image, install_command:'fixture-untrusted-preview', version:'1.2.3' };
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));
const discover = row => render(DiscoverView,{ results:[row],query:'fixture',setQuery:forbidden,handleSearch:forbidden,theme:'dark',featuredData:null,setSelectedApp:forbidden,handleInstall:forbidden,isAppInstalled:()=>false,setResults:forbidden });
const detail = row => render(AppDetailOverlay,{selectedApp:row,setSelectedApp:forbidden,handleInstall:forbidden,isAppInstalled:()=>false,theme:'dark'});
const card = row => render(AppCard,{app:row,onClick:forbidden,theme:'dark'});
function assertNoFakeAudit(html) {
  assert.doesNotMatch(html,/\d+% Verified|\d+% Security Score|Command Safety Verified|Command Sanitization: Verified Safe|System Verified Spotlight|Verified Package/);
  assert.doesNotMatch(html,/4\.8|10K\+|1M\+/);
}

test('missing metadata is not rendered as verified or as invented metrics', () => {
  for (const html of [discover(app), detail(app), card(app)]) {
    assert.match(html,/Fixture Editor/);
    assertNoFakeAudit(html);
    assert.match(html,/Not audited|not audited/);
  }
});

test('legacy scores and backend verification claims never become a security endorsement', () => {
  const legacy = {...app,source:'verified',security_score:99,rating:4.8,downloads:'1M+',verified:true};
  for (const html of [discover(legacy),detail(legacy),card(legacy)]) {
    assertNoFakeAudit(html);
    assert.match(html,/Not audited|not audited/);
  }
  assert.match(detail(legacy),/fixture-untrusted-preview/);
});

test('actual registry, package id and preview remain visible without a safety claim', () => {
  const known = {...app,source:'flatpak',audit_status:'not_performed',verified:false,security_score:null,rating:null,downloads:null};
  const result = discover(known);
  const overlay = detail(known);
  assert.match(result,/flatpak/);
  assert.match(overlay,/flatpak/);
  assert.match(overlay,/fixture:editor/);
  assert.match(overlay,/fixture-untrusted-preview/);
  assertNoFakeAudit(result);
  assertNoFakeAudit(overlay);
});

test('curated spotlight and featured cards are suggestions rather than verified packages or measured popularity', () => {
  const row={...app,source:'official',rating:4.8,downloads:'1M+'};
  const html=render(DiscoverView,{results:null,query:'',setQuery:forbidden,handleSearch:forbidden,theme:'dark',featuredData:{spotlight:{title:'Explore',description:'Fixture suggestions',apps:[{id:'fixture:suggest',name:'Fixture suggestion',icon:image}]},trending:[row],games:[row]},setSelectedApp:forbidden,handleInstall:forbidden,isAppInstalled:()=>false,setResults:forbidden});
  assertNoFakeAudit(html);
  assert.match(html,/Search suggestion/);
  assert.match(html,/Featured packages/);
});
