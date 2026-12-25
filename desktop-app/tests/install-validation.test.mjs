import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";

// Execute the actual hook with purely synthetic React state and Tauri IPC.
// No effects, network, subprocesses or real package manager are invoked.
const source = readFileSync(new URL("../src/hooks/useInstall.ts", import.meta.url), "utf8");
const js = ts.transpileModule(
  source.replace("import.meta.env.VITE_API_ENDPOINT", '"http://fixture.invalid"'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }
).outputText;
const app = { id: "fixture-app", name: "Fixture", install_command: "pacman -S fixture-app", registry: "arch" };

async function simulate(mode) {
  const states = [], calls = [], requests = [];
  const useState = (initial) => {
    const index = states.length;
    states.push(typeof initial === "function" ? initial() : initial);
    return [states[index], (value) => {
      states[index] = typeof value === "function" ? value(states[index]) : value;
    }];
  };
  const modules = {
    react: { useState, useEffect: () => {}, useRef: (value) => ({ current: value }) },
    "@tauri-apps/api/core": { invoke: async (...args) => { calls.push(args); } },
    "@tauri-apps/api/event": { listen: async () => () => {} },
  };
  const sandbox = {
    exports: {},
    require: (name) => {
      if (!(name in modules)) throw new Error("Unexpected module: " + name);
      return modules[name];
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    console: { warn: () => {}, error: () => {} },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (url.endsWith("/insight")) return { ok: true, json: async () => ({ fixture: true }) };
      assert.ok(url.endsWith("/api/install"));
      if (mode === "network") throw new Error("Fixture offline");
      if (mode === "400" || mode === "401")
        return { ok: false, status: Number(mode), json: async () => ({ error: "Denied" }) };
      if (mode === "500-non-json")
        return { ok: false, status: 500, json: async () => { throw new Error("Not JSON"); } };
      if (mode === "200-non-json")
        return { ok: true, status: 200, json: async () => { throw new Error("Not JSON"); } };
      const body = { status: "validated", app_id: app.id, install_command: app.install_command };
      if (mode === "wrong-status") body.status = "rejected";
      if (mode === "wrong-id") body.app_id = "wrong-fixture";
      if (mode === "wrong-command") body.install_command = "pacman -S wrong-fixture";
      if (mode === "null-body") return { ok: true, status: 200, json: async () => null };
      return { ok: true, status: 200, json: async () => body };
    },
    setTimeout: () => {},
  };
  vm.runInNewContext(js, sandbox);
  // A dummy API key makes the fixture prove that rejected validation also
  // prevents optional insights; no actual credentials or requests are used.
  const hook = sandbox.exports.useInstall("free", [], "fixture-key");
  await hook.handleInstall(app);
  return { states, calls, requests };
}

for (const mode of ["400", "401", "500-non-json", "network", "200-non-json", "wrong-status", "wrong-id", "wrong-command", "null-body"]) {
  test(mode + ": no native invoke, no quota use, and visible blocked state", async () => {
    const { states, calls, requests } = await simulate(mode);
    assert.equal(calls.length, 0);
    assert.equal(states[1], 0);
    assert.equal(states[0].step, "Installation blocked");
    assert.equal(states[0].progress, 0);
    assert.match(states[0].currentLog, /No installation was started/);
    assert.equal(requests.length, 1);
  });
}

test("matching positive validation proceeds exactly once", async () => {
  const { states, calls, requests } = await simulate("success");
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "install_app");
  assert.equal(calls[0][1].appId, app.id);
  assert.equal(calls[0][1].installCommand, app.install_command);
  assert.equal(states[1], 1);
  assert.equal(requests.length, 2);
});
