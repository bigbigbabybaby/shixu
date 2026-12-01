const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const context = {window: {}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../app/src/main/assets/portion.js'), 'utf8'), context);
const parse = context.window.parseMealPortion;

test('称重收费的多种表达使用实付金额反算重量', () => {
  const expected = 5.25 / 13.20 * 500;
  for (const text of ['13.20元500g吃了5.25元', '每500克13.20元，实付5.25元',
      '13.20元/斤，实际支付5.25元', '单价13.20元一斤，花了5.25',
      '实付5.25元，13.20元/500g', '13.20 元/0.5 公斤，花了 5.25 元',
      '豆腐 ¥13.20/500g，实付¥5.25']) {
    assert.equal(parse(text)?.kind, 'price', text);
    assert.ok(Math.abs(parse(text).grams - expected) < 1e-8, text);
  }
});

test('克数与常见重量单位在本地转换', () => {
  for (const [text, grams] of [['150',150],['熟米饭180g',180],['0.5公斤',500],
      ['半斤',250],['两百克',null],['２００ｇ',200],['米饭0.25kg',250],['1,500g',1500]]) {
    if (grams === null) { assert.equal(parse(text), null, text); continue; }
    assert.equal(parse(text)?.grams, grams, text);
    assert.equal(parse(text)?.kind, 'weight', text);
  }
});

test('不完整单价、无效重量和不确定的份数不会被误用作克数', () => {
  for (const text of ['每500g 13.20元','13.20元/斤','0元500g，实付5.25元',
      '13.20元/斤，实付0元','-12g','0g','-1元/500g，实付3元','每100g',
      '鸡肉100g加鸡蛋50g','100-200g','1e2g','两袋每袋100g','500 ml',
      '一勺土豆泥','一碗玉米粥','中杯热燕麦拿铁一杯']) {
    assert.equal(parse(text), null, text);
  }
  assert.equal(parse.hasPrice('元气气泡水一瓶'), false);
});
