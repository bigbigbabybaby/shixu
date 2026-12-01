(() => {
  'use strict';
  const meals = ['早餐', '午餐', '晚餐', '加餐'];
  const nutrients = ['carbs', 'protein', 'fat'];
  const labels = ['碳水', '蛋白质', '脂肪'];

  function element(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(title, cls, action) {
    const b = element('button', cls, title);
    b.type = 'button';
    b.onclick = action;
    return b;
  }
  function reviewItem(raw) {
    if (!raw || typeof raw.name !== 'string' || !raw.name.trim()
        || !Number.isFinite(raw.grams) || raw.grams <= 0 || raw.grams > 100000
        || !nutrients.every(k => Number.isFinite(raw[k]) && raw[k] >= 0 && raw[k] <= 100)) {
      throw new Error('部分食物缺少有效的份量或营养值，请补充说明后重新估算。');
    }
    return {uid: String(raw.uid || Journal.id()), location: raw.location || '', weightEdited: false, food: {name: raw.name.trim(), carbs: raw.carbs, protein: raw.protein, fat: raw.fat,
      source: 'AI 估算', note: raw.note || '', sourceUrl: raw.sourceUrl || ''},
      grams: String(raw.grams), mode: 'weight', price: '', included: raw.leafy !== true, leafy: raw.leafy === true};
  }

  function onlyLeafy(name) {
    return /^(?:生吃|水煮|白灼|清蒸|焯水|清水煮)?(?:菠菜|生菜|油麦菜|小青菜|上海青|小白菜|空心菜|茼蒿|菜心|苋菜)(?:[（(](?:熟|生|无油|不加油|水煮)[）)])?$/.test(name.trim());
  }

  function fromEstimate(reply, fixed) {
    const rows = Array.isArray(reply.items) ? reply.items : [reply];
    if (!rows.length) throw new Error('没有识别到食物，请补充菜名后重试。');
    return rows.map(raw => reviewItem({
      ...raw, grams: rows.length === 1 && fixed ? fixed.grams : raw.grams,
      leafy: raw.leafy === true || onlyLeafy(String(raw.name || ''))
    }));
  }

  function weightOf(row) {
    if (row.mode === 'price') {
      const amount = Journal.portion(row.price);
      if (!amount || amount.kind !== 'price') return null;
      return amount.grams > 0 && amount.grams <= 100000 ? amount.grams : null;
    }
    const weight = Number(row.grams);
    return Number.isFinite(weight) && weight > 0 && weight <= 100000 ? weight : null;
  }
  function validFood(food) {
    return Boolean(food.name.trim()) && nutrients.every(key =>
      typeof food[key] === 'number' && Number.isFinite(food[key]) && food[key] >= 0 && food[key] <= 100);
  }

  function foodEditor(row, refresh) {
    const details = element('details','photo-editor');
    details.append(element('summary','','手动校正食物'));
    const name = element('input');
    name.value = row.food.name; name.maxLength = 100;
    name.setAttribute('aria-label','校正菜名');
    const units = element('p','','每 100 g 的营养含量');
    const grid = element('div','photo-edit-grid');
    const error = element('p','photo-error');
    error.setAttribute('role','alert');
    function edit(key, value) {
      row.food[key] = value;
      row.food.source = '手动';
      row.food.sourceUrl = '';
      row.food.note = '已手动核对菜品。';
      row.foodEdited = true;
      error.textContent = validFood(row.food) ? '' : '请填写菜名，每项含量应为 0 至 100 克。';
      refresh();
    }
    name.oninput = () => edit('name', name.value.trim());
    nutrients.forEach((key,i) => {
      const label = element('label','',labels[i] + '（g）');
      const input = element('input');
      input.type = 'number'; input.inputMode = 'decimal';
      input.min = '0'; input.max = '100'; input.step = 'any';
      input.value = row.food[key] ?? '';
      input.oninput = () => edit(key, input.value === '' ? null : Number(input.value));
      label.append(input); grid.append(label);
    });
    const apply = button('应用校正','btn secondary',()=>{
      if (validFood(row.food)) details.open = false;
      else error.textContent = '请填写菜名，每项含量应为 0 至 100 克。';
    });
    details.append(name,units,grid,error,apply);
    return details;
  }
  function review(current, {draw, isCurrent, onSaved}) {
    const summary = element('section', 'card photo-summary');
    const titleRow = element('div','photo-head');
    const select = element('select');
    select.setAttribute('aria-label','餐次');
    meals.forEach(m => {
      const option = element('option','',m);
      option.value = m;
      select.append(option);
    });
    select.value = current.meal;
    titleRow.append(element('h2','','确认这餐'), select);
    const cards = element('div', 'photo-items');
    const total = element('div','photo-totals');
    const figures = nutrients.map((key, i) => {
      const cell = element('div');
      const value = element('strong');
      cell.append(element('span','',labels[i]), value);
      total.append(cell);
      return value;
    });
    const save = button('确认记入', 'btn primary photo-save', async () => {
      if (current.saving || current.busy || !isCurrent()) return;
      const items = current.items.filter(i => i.included).map(i => ({food: i.food, grams: weightOf(i)}));
      if (!items.length || items.some(i => !i.grams || !validFood(i.food))) return;
      current.saving = true;
      save.disabled = true;
      try {
        await Journal.recordMeal(items, current.meal, current.date, current.id);
      } catch (e) {
        current.saving = false;
        current.error = e.message || '保存失败，请重试。';
        draw(); return;
      }
      onSaved();
      Journal.toast('已记入' + current.date + '的' + current.meal);
      Journal.navigate('today', {date:current.date});
    });
    function updateTotal() {
      const picked = current.items.filter(i => i.included);
      const valid = picked.every(i => weightOf(i) !== null && validFood(i.food));
      nutrients.forEach((key, i) => {
        const sum = picked.reduce((acc, row) => acc + row.food[key] * (weightOf(row) || 0) / 100, 0);
        figures[i].textContent = valid ? Journal.fmt(sum) + ' g' : '—';
      });
      save.textContent = '确认记入' + current.meal + '（' + picked.length + ' 项）';
      save.disabled = !valid || picked.length === 0 || current.saving || current.busy;
    }
    select.onchange = () => { current.meal = select.value; updateTotal(); };
    current.items.forEach(row => {
      const card = element('section', 'photo-item');
      const top = element('label','photo-item-title');
      const check = element('input');
      check.type = 'checkbox';
      check.checked = row.included;
      check.setAttribute('aria-label', '计入' + row.food.name);
      const title = element('strong','',row.food.name);
      top.append(check, title);
      if (row.location) top.append(element('small', 'photo-location', row.location));
      if (row.leafy) top.append(element('span','photo-leafy','绿叶菜'));
      check.onchange = () => { row.included = check.checked; row.includeEdited = true; draw(); };
      card.append(top);
      if (row.included) {
        const area = element('div','photo-item-weight');
        const modeLabel = element('label', 'photo-mode');
        const mode = element('select');
        for (const [value,text] of [['weight','按重量'],['price','按价格']]) {
          const opt = element('option','',text); opt.value = value; mode.append(opt);
        }
        mode.value = row.mode;
        mode.setAttribute('aria-label', row.food.name + '份量方式');
        mode.onchange = () => {
          const grams = weightOf(row);
          if (grams !== null) row.grams = String(Math.round(grams * 100) / 100);
          row.mode = mode.value;
          draw();
        };
        modeLabel.append(mode);
        const amount = element('input');
        const price = row.mode === 'price';
        amount.type = price ? 'text' : 'number';
        amount.setAttribute('aria-label', row.food.name + (price ? '单价和实付' : '实吃克数'));
        amount.value = price ? row.price : row.grams;
        if (price) amount.placeholder = '13.20元500g，实付5.25元';
        else { amount.inputMode = 'decimal'; amount.min = '0.01'; amount.step = 'any'; }
        const caption = element('small','photo-weight-note');
        const intake = element('p','photo-item-intake');
        const note = element('p','photo-item-note', row.food.note);
        function updateCaption() {
          const grams = weightOf(row);
          title.textContent = row.food.name || '待填写菜名';
          check.setAttribute('aria-label', '计入' + title.textContent);
          intake.textContent = grams && validFood(row.food) ? nutrients.map((key, i) =>
            labels[i] + ' ' + Journal.fmt(row.food[key] * grams / 100) + ' g').join(' · ') : '请核对份量和营养含量。';
          note.textContent = row.food.note;
          note.hidden = !row.food.note;
          caption.textContent = price ? (grams ? '折合 ' + Journal.fmt(grams) + ' g' : '填写单价、计价重量和实付金额。') : 'g';
        }
        amount.oninput = () => {
          row.weightEdited = true;
          if (price) row.price = amount.value; else row.grams = amount.value;
          updateCaption(); updateTotal();
        };
        area.append(modeLabel, amount, caption);
        if (price) area.classList.add('photo-price');
        updateCaption();
        card.append(area, intake, note, foodEditor(row, () => { updateCaption(); updateTotal(); }));
      }
      cards.append(card);
    });
    updateTotal();
    summary.append(titleRow, element('p','photo-date','记入 ' + current.date + ' · 勾选实际吃下的食物'), cards, total, save);
    return summary;
  }

  window.MealReview = {reviewItem, review, weightOf, fromEstimate, onlyLeafy};
})();
