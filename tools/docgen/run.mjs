import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const home = import.meta.dirname;
const packages = path.resolve(path.dirname(process.execPath), '../node_modules');
const versions = {'@oai/artifact-tool':'2.8.134', jszip:'3.10.1', 'xml-js':'1.6.11'};
assert.equal(process.version, 'v24.22.1', 'Node のバージョンを確認してください');
for (const [pkg, version] of Object.entries(versions)) {
  const meta = JSON.parse(fs.readFileSync(path.join(packages, pkg, 'package.json'), 'utf8'));
  assert.equal(meta.version, version, pkg + ' のバージョンを確認してください');
}
const root = path.resolve(home, '../../target');
fs.mkdirSync(root, {recursive:true});
const runtime = fs.mkdtempSync(path.join(root, 'docgen-'));
const link = path.join(runtime, 'node_modules');
const modules = ['main.mjs', 'model.mjs', 'excel.mjs', 'test.mjs', 'preview.mjs', 'policy.mjs'];
try {
  fs.symlinkSync(packages, link, 'junction');
  for (const file of modules) fs.copyFileSync(path.join(home,file), path.join(runtime,file));
  const result = spawnSync(process.execPath, [path.join(runtime,'main.mjs'), home, ...process.argv.slice(2)], {stdio:'inherit'});
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  if (fs.lstatSync(link,{throwIfNoEntry:false})?.isSymbolicLink()) fs.unlinkSync(link);
  for (const file of modules) fs.rmSync(path.join(runtime,file), {force:true});
  fs.rmdirSync(runtime);
}
