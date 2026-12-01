const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');

function openReview() {
  const context = {window:{}, Journal:{id:()=>'test-row'}};
  for (const name of ['portion.js', 'meal-review.js']) {
    runInNewContext(readFileSync(join(__dirname, '../app/src/main/assets', name), 'utf8'), context);
  }
  context.Journal.portion = context.window.parseMealPortion;
  return context.window.MealReview;
}

test('a single estimated dish uses the exact local portion with both native response formats', () => {
  const review = openReview();
  const tofu = {name:'豆腐', grams:130, carbs:4, protein:8, fat:6};
  const fixed = {kind:'price', grams:500 * 3.8 / 15.2};
  for (const reply of [tofu, {items:[tofu]}]) {
    const [row] = review.fromEstimate(reply, fixed);
    assert.equal(review.weightOf(row), 125);
    assert.equal(row.food.protein, 8);
    assert.equal(row.included, true);
    row.mode = 'price'; row.price = '12元/500g，实付6元';
    assert.equal(review.weightOf(row), 250);
    row.price = '12元/500g';
    assert.equal(review.weightOf(row), null);
  }
});

test('multi-food previews keep individual servings and exclude plain leafy greens by default', () => {
  const review = openReview();
  const rice = {name:'米饭', grams:120, carbs:26, protein:3, fat:0.3};
  const leaves = {name:'白灼菜心', grams:70, carbs:4, protein:1, fat:0.1};
  const rows = review.fromEstimate({items:[rice,leaves]}, {kind:'weight',grams:190});
  assert.deepEqual(Array.from(rows, row => review.weightOf(row)), [120,70]);
  assert.deepEqual(Array.from(rows, row => row.included), [true,false]);
  assert.throws(() => review.fromEstimate({items:[]}));
  assert.throws(() => review.fromEstimate({items:[rice,{...leaves,protein:null}]}));
});
