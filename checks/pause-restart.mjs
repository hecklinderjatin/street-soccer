// Exercise the real normal-match pause callback without a production build.
import ts from 'typescript';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const file = 'src/client/scenes/HudScene.ts';
const ast = ts.createSourceFile(
  file,
  readFileSync(file, 'utf8'),
  ts.ScriptTarget.Latest,
  true
);
const plain = ts.factory.updateSourceFile(
  ast,
  ast.statements.filter((n) => !ts.isImportDeclaration(n))
);
const code = ts.transpileModule(ts.createPrinter().printFile(plain), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const exports = {};
vm.runInNewContext(code, {
  exports,
  Phaser: { Scene: class {} },
});
for (const mode of [
  'classic',
  'casual',
  'comeback',
  'defend',
  'survival',
  'chaos',
]) {
  const scene = new exports.HudScene();
  const config = {
    mode: mode === 'casual' ? 'casual' : 'competitive',
    dailyMode: mode,
    durationSec: 120,
    home: { formation: '2-1-1' },
    away: { formation: '3-1' },
  };
  const calls = [];
  scene.hud = { config, onMatchQuit: () => calls.push('abandon') };
  scene.releaseInputs = () => calls.push('release');
  scene.scene = {
    stop: (name) => calls.push(['stop', name]),
    start: (name, data) => calls.push(['start', name, data]),
  };
  scene.restartMatch();
  scene.restartMatch();
  assert.equal(calls.filter((n) => n === 'release').length, 1);
  assert.equal(calls.filter((n) => n === 'abandon').length, 1);
  const starts = calls.filter((n) => Array.isArray(n) && n[0] === 'start');
  assert.equal(starts.length, 1);
  assert.equal(starts[0][1], 'Match');
  assert.deepEqual(JSON.parse(JSON.stringify(starts[0][2])), {
    ...config,
    rematch: true,
  });
  assert.equal(config.rematch, undefined);
}
console.log(
  'Normal pause restart passed: every match mode, same settings, released input and duplicate-click guard.'
);
