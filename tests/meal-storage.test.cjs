const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runInNewContext } = require('node:vm');
const { readFileSync } = require('node:fs');
const { webcrypto } = require('node:crypto');
const path = require('node:path');

function openJournal(initial) {
  let value = initial ? JSON.stringify(initial) : null;
  const window = {};
  runInNewContext(readFileSync(path.join(__dirname, '../app/src/main/assets/store.js'), 'utf8'), {
    window, crypto: webcrypto, localStorage: {getItem: () => value, setItem: (_, next) => { value = next; }}
  });
  return window.JournalStore;
}

test('old records survive photo meal insertion, failed validation and a repeated confirmation', () => {
  const date = '2001-04-05';
  const rice = {id:'rice', name:'熟米饭', carbs:28.17, protein:2.69, fat:0.28, source:'成分表'};
  const oldEntry = {id:'old', food:rice, grams:100, mealType:'早餐', time:1};
  const store = openJournal({foods:[rice],days:{[date]:{weight:70,exercise:false,entries:[oldEntry]}},chat:[]});
  const tofu = {name:'香菇豆腐', carbs:4, protein:18, fat:9,source:'AI 估算'};
  assert.throws(()=>store.recordMeal([{food:tofu,grams:85},{food:rice,grams:-12}], '午餐',date,'photo-id'));
  assert.equal(store.getDay(date).entries.length,1);
  assert.equal(store.read().foods.length,1);
  const portions = [{food:rice,grams:180},{food:tofu,grams:100}];
  store.recordMeal(portions,'午餐',date,'photo-id');
  store.recordMeal(portions,'午餐',date,'photo-id');
  assert.equal(store.getDay(date).entries.length,3);
  assert.equal(store.getDay(date).entries[0].id,'old');
  assert.equal(store.getDay(date).weight,70);
});

test('a follow-up command referencing a previously logged reply reuses the receipt', () => {
  const store=openJournal();
  store.setChat([{role:'user',content:'查一杯奶茶的营养'},{role:'assistant',content:'一杯的参考值'}]);
  const date='2001-04-05';
  const item={grams:500,food:{name:'奶茶',carbs:6,protein:1,fat:2,source:'AI 估算'}};
  store.recordChatMeal(1,-1,[item],'午餐',date,false);
  store.setChat([...store.read().chat,{role:'user',content:'把刚才这杯记入午餐'}]);
  store.recordChatMeal(2,1,[],'午餐',date,true);
  assert.equal(store.getDay(date).entries.length,1);
  assert.equal(store.read().chat.length,4);
  assert.ok(store.read().chat[3].isReceipt);
});
