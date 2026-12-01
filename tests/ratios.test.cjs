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

test('daily targets interpolate carbs and fat, retain the selected step and preserve past meals', () => {
  const date = '2001-04-05';
  const entry = {id:'existing'};
  let data = JSON.stringify({days:{[date]:{entries:[entry],weight:70,exercise:false}}});
  const runtime = {window:{}, localStorage:{
    getItem: () => data,
    setItem: (_, value) => { data = value; }
  }};
  for (const file of [config, path.join(assets, 'store.js')]) {
    vm.runInNewContext(fs.readFileSync(path.join(root, file), 'utf8'), runtime);
  }
  const store = runtime.window.JournalStore;
  const targets = () => ({...store.targets(store.getDay(date))});
  assert.deepEqual(targets(), {carbs:105, protein:105, fat:50});
  for (const [exercise, protein, lowCarbs] of [[false,105,105], [true,140,140]]) {
    for (const step of [0, 5, 10]) {
      store.plan(date, 70, exercise, step);
      assert.deepEqual(targets(), {carbs:lowCarbs + 3.5 * step, protein, fat:50 - step});
    }
  }
  store.plan(date, 60, false);
  assert.deepEqual(targets(), {carbs:120,protein:90,fat:40});
  assert.throws(() => store.plan(date, 60, true, 11));
  assert.equal(store.getDay(date).exercise, false);
  assert.deepEqual(JSON.parse(data).days[date].entries, [entry]);
  assert.equal(store.goalRatios(store.getDay('2001-04-06')).step, 0);
});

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
  assert.match(run('--weight','70','--step','5'), /碳水 122.5 g　蛋白质 105.0 g　脂肪 45.0 g/);
  assert.throws(() => run('--rest','2','1.5','1.5','50','40','--apply'));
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
  run('--rest','1','2','1.4','60','30','--apply');
  vm.runInNewContext(read(), runtime);
  assert.deepEqual({...runtime.window.JournalStore.targets({weight:50,exercise:false,carbStep:6})},
                   {carbs:80, protein:70, fat:42});
});
