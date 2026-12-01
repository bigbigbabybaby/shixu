const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');

const root = path.resolve(__dirname, '..');
const assets = 'app/src/main/assets';
const config = path.join(assets, 'ratios.js');
const tool = path.join('tools', 'ratios.py');

test('the external editor previews changes without writing, and applies them only on request', t => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'shixu-ratios-'));
  t.after(() => fs.rmSync(copy, {recursive:true, force:true}));
  for (const file of [tool, config]) {
    fs.mkdirSync(path.dirname(path.join(copy, file)), {recursive:true});
    fs.copyFileSync(path.join(root, file), path.join(copy, file));
  }
  const run = (...args) => execFileSync('python3', [tool, ...args], {cwd:copy, encoding:'utf8',stdio:'pipe'});
  const read = () => fs.readFileSync(path.join(copy, config), 'utf8');
  const original = read();
  assert.match(run('--rest','2','1.75','35','--weight','60'), /碳水 120.0 g　蛋白质 105.0 g　脂肪 35.0 g/);
  assert.equal(read(), original);
  assert.throws(() => run('--rest','NaN','2','35','--apply'));
  assert.equal(read(), original);
  const runtime = {window:{}};
  vm.runInNewContext(original, runtime);
  const exercise = {...runtime.window.ShixuRatios.exercise};
  run('--rest','2','1.75','35','--apply');
  vm.runInNewContext(read(), runtime);
  vm.runInNewContext(fs.readFileSync(path.join(root, assets, 'store.js'), 'utf8'), runtime);
  assert.deepEqual({...runtime.window.JournalStore.targets({weight:60,exercise:false})},
                   {carbs:120, protein:105, fat:35});
  assert.deepEqual({...runtime.window.ShixuRatios.exercise}, exercise);
  assert.equal(runtime.window.JournalStore.targets({weight:null}), null);
});
