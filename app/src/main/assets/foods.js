/* Food entry and the personal food library. All amounts in a food are per 100 g. */
(() => {
  'use strict';

  const J = () => window.Journal;
  const pendingMeals = new Set();
  const estimates = new Map();
  let refreshEstimate;
  const macros = [
    ['carbs', '碳水', 'carb'],
    ['protein', '蛋白质', 'protein'],
    ['fat', '脂肪', 'fat']
  ];
  const sources = ['成分表', '包装标签', 'AI 估算', '手动'];
  const mealTypes = ['早餐', '午餐', '晚餐', '加餐'];
  const modes = [['saved', '常用食物'], ['label', '包装标签'], ['ai', 'AI 估算']];

  function el(tag, cls, value) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value !== undefined) node.textContent = String(value);
    return node;
  }

  function button(label, cls, action) {
    const b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', action);
    return b;
  }

  function page(root, title, description) {
    const wrap = el('section', 'food-page');
    const header = el('header', 'food-header');
    header.append(el('h1', 'food-title', title));
    if (description) header.append(el('p', 'food-subtitle', description));
    wrap.append(header);
    root.replaceChildren(wrap);
    return wrap;
  }

  function groupTitle(text, right) {
    const row = el('div', 'food-section-head');
    row.append(el('h2', 'section-title', text));
    if (right) row.append(right);
    return row;
  }

  function inputField(label, value, options = {}) {
    const box = el('label', 'food-field');
    box.append(el('span', 'food-field-label', label));
    const line = el('span', 'food-field-line');
    const input = el('input', 'food-input');
    input.type = options.numeric ? 'number' : 'text';
    if (options.numeric) {
      input.inputMode = 'decimal';
      input.min = '0';
      input.step = 'any';
      if (options.max != null) input.max = String(options.max);
    } else {
      input.maxLength = options.limit || 120;
    }
    input.value = value ?? '';
    input.placeholder = options.placeholder || '';
    input.autocomplete = 'off';
    line.append(input);
    if (options.unit) line.append(el('span', 'food-unit', options.unit));
    box.append(line);
    return {box, input};
  }

  function numeric(value) {
    if (value === undefined || value === null || String(value).trim() === '') return NaN;
    return Number(value);
  }

  function validMacro(value) {
    const n = numeric(value);
    return Number.isFinite(n) && n >= 0 && n <= 100;
  }

  function validGrams(value) {
    const n = numeric(value);
    return Number.isFinite(n) && n > 0 && n <= 100000;
  }

  function showError(node, message) {
    node.textContent = message || '';
    node.hidden = !message;
  }

  function errorNode() {
    const n = el('p', 'food-error');
    n.hidden = true;
    n.setAttribute('role', 'alert');
    return n;
  }

  function sourceTag(source) {
    const tag = el('span', 'food-source', source || '手动');
    if (source === 'AI 估算') tag.classList.add('food-source-ai');
    return tag;
  }

  function macroText(food) {
    return macros.map(([key, label]) => label + ' ' + J().fmt(Number(food[key]))).join(' · ') + ' g';
  }

  function searchField(onChange, placeholder, value = '') {
    const label = el('label', 'food-search');
    const glass = el('span', 'food-search-glass');
    glass.setAttribute('aria-hidden', 'true');
    const search = el('input');
    search.type = 'search';
    search.setAttribute('aria-label', placeholder);
    search.placeholder = placeholder;
    search.value = value;
    search.autocomplete = 'off';
    search.addEventListener('input', () => onChange(search.value));
    label.append(glass, search);
    return label;
  }

  function matches(food, term) {
    const q = term.trim().toLocaleLowerCase();
    return !q || String(food.name).toLocaleLowerCase().includes(q);
  }

  function foodRow(food, select, edit) {
    const row = el('div', 'food-list-row');
    const choose = button('', 'food-list-select', select);
    choose.setAttribute('aria-label', '记录' + food.name);
    const info = el('span', 'food-row-info');
    const nameLine = el('span', 'food-row-name');
    nameLine.append(el('strong', '', food.name), sourceTag(food.source));
    info.append(nameLine, el('span', 'food-row-macros', macroText(food)));
    choose.append(info);
    const add = el('span', 'food-add', '+');
    add.setAttribute('aria-hidden', 'true');
    choose.append(add);
    row.append(choose);
    if (edit) {
      const btn = button('编辑', 'food-link food-edit', edit);
      btn.setAttribute('aria-label', '编辑' + food.name);
      row.append(btn);
    }
    return row;
  }

  function empty(message, actionLabel, fn) {
    const box = el('div', 'food-empty');
    box.append(el('p', '', message));
    if (fn) box.append(button(actionLabel, 'food-link', fn));
    return box;
  }

  function nutrientEditor(draft, onChange) {
    const grid = el('div', 'food-nutrients');
    macros.forEach(([key, label, cls]) => {
      const {box, input} = inputField(label, draft[key], {
        numeric: true, max: 100, unit: 'g', placeholder: '0'
      });
      box.classList.add('food-nutrient-' + cls);
      input.addEventListener('input', () => {
        draft[key] = input.value;
        if (onChange) onChange();
      });
      grid.append(box);
    });
    return grid;
  }

  function normalizedFood(draft) {
    const name = String(draft.name || '').trim();
    if (!name) throw new Error('请填写食物名称。');
    if (!macros.every(([key]) => validMacro(draft[key]))) {
      throw new Error('请把每 100 g 的三项含量填全，每项范围为 0～100 g。');
    }
    const food = {...draft, name, note: String(draft.note || '').trim()};
    macros.forEach(([key]) => { food[key] = Number(draft[key]); });
    return food;
  }

  function blank(source) {
    return {name: '', carbs: '', protein: '', fat: '', source, note: ''};
  }

  function reference(food) {
    if (!food.sourceUrl) return null;
    try {
      const url = new URL(food.sourceUrl);
      if (url.protocol !== 'https:' || url.username || url.password) return null;
      const link = el('a', 'food-link', '查看参考来源');
      link.href = url.href;
      return link;
    } catch (e) { return null; }
  }

  window.addEventListener('healthaikeychange', () => {
    const button = document.querySelector('[data-estimate-action]');
    if (button && !button.disabled) {
      button.textContent = J().hasKey() ? button.dataset.estimateAction : '设置 DeepSeek API Key';
    }
  });

  function meal(root, opts = {}) {
    const wrap = page(root, '记一餐', '按克数、称重价格或日常份量记录。');
    const date = J().date();
    let ai = estimates.get(date) || newEstimate();
    function newEstimate() {
      return {date, id: J().id(), meal: J().mealType(), name: '', note: '', portion: '',
        items: [], editing: true, error: '', busy: false, saving: false};
    }
    const state = {
      mode: estimates.has(date) && !opts.foodId ? 'ai' : 'saved', query: '', selected: J().foods().find(f => f.id === opts.foodId),
      label: blank('包装标签'),
      portion: '100', mealType: J().mealType(), saving: false
    };
    const modesBox = el('div', 'food-modebar');
    const body = el('div', 'food-entry-body');
    wrap.append(modesBox, body);
    refreshEstimate = current => {
      if (ai === current && wrap.isConnected && state.mode === 'ai') draw();
    };

    function draw() {
      modesBox.replaceChildren();
      modes.forEach(([key, label]) => {
        const tab = button(label, 'food-mode', () => {
          if (state.saving || state.mode === key) return;
          state.mode = key;
          draw();
        });
        tab.setAttribute('aria-pressed', String(state.mode === key));
        modesBox.append(tab);
      });
      body.replaceChildren();
      if (state.mode === 'saved') {
        if (state.selected) showSaved();
        else chooseSaved();
      } else if (state.mode === 'label') {
        editAndWeigh(state.label, '包装营养成分表');
      } else {
        aiLookup();
      }
    }

    function chooseSaved() {
      const card = el('div', 'card food-card');
      const all = J().foods();
      const list = el('div', 'food-list');
      const more = button('查看食物库', 'food-link', () => J().navigate('foods'));
      card.append(groupTitle('选择食物', more), searchField(value => {
        state.query = value;
        populate();
      }, '搜索食物名称', state.query), el('p', 'food-caption', '下列含量均为每 100 g'), list);
      function populate() {
        list.replaceChildren();
        const filtered = all.filter(food => matches(food, state.query));
        const count = state.query.trim() ? filtered.length : 6;
        filtered.slice(0, count).forEach(food => list.append(foodRow(food, () => {
          state.selected = food;
          draw();
        })));
        if (!filtered.length) list.append(empty(state.query ? '食物库里还没有这道食物。' : '还没有保存过食物。', '用 AI 估算', () => {
          ai.name = state.query.trim(); ai.editing = true;
          state.mode = 'ai'; draw();
        }));
      }
      populate();
      body.append(card);
    }

    function showSaved() {
      const food = state.selected;
      const card = el('div', 'card food-card food-picked');
      card.append(groupTitle(food.name, button('重选食物', 'food-link', () => {
        state.selected = null; draw();
      })), sourceTag(food.source), el('p', 'food-caption', '每 100 g · ' + macroText(food)));
      if (food.note) card.append(el('p', 'food-note', food.note));
      const ref = reference(food);
      if (ref) card.append(ref);
      body.append(card);
      weighing(food);
    }

    function editAndWeigh(draft, title) {
      const form = el('div', 'card food-card');
      form.append(groupTitle(title, sourceTag(draft.source)));
      const name = inputField('食物名称', draft.name, {placeholder: '例如 全麦吐司'});
      name.input.addEventListener('input', () => { draft.name = name.input.value; });
      const hint = el('p', 'food-caption', '每 100 g 食物中的含量');
      let refresh = () => {};
      name.input.addEventListener('input', () => refresh());
      form.append(name.box, hint, nutrientEditor(draft, () => refresh()));
      if (draft.note) form.append(el('p', 'food-note', draft.note));
      const ref = reference(draft);
      if (ref) form.append(ref);
      body.append(form);
      refresh = weighing(draft);
    }

    function mealPicker() {
      const group = el('div', 'food-meal-types');
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', '选择餐次');
      for (const type of mealTypes) {
        const chip = button(type, 'food-meal-type', () => {
          state.mealType = type;
          for (const item of group.children) item.setAttribute('aria-pressed', String(item === chip));
        });
        chip.setAttribute('aria-pressed', String(state.mealType === type));
        group.append(chip);
      }
      return group;
    }

    function knownPortion(text) {
      const local = J().portion(text);
      if (local) return local;
      const byServing = /(?:[一二两三四五六七八九十半\d]\s*)[杯碗勺份盒瓶]/.test(text) && !/(?:\d|每|\/)\s*(?:公斤|千克|克|斤|kg|g)/i.test(text);
      if (window.parseMealPortion.hasPrice(text) && !byServing) {
        throw new Error('请补全称重单价和实付金额，例如「13.20元/500g，实付5.25元」，或直接填吃下的克数。');
      }
      if (!text.trim() || /^[-+＋－]?[\d.\s]+(?:公斤|千克|公克|克|斤|kg|g)?$/i.test(text.trim())) {
        throw new Error('请填有效的食用重量或份量，例如「120 g」或「一碗」。');
      }
      return null;
    }

    // Capture the date at submit time; navigation may change the selected day.
    async function submitMeal(action, error, pendingLabel, details, makeItem) {
      if (state.saving) return;
      const date = J().date();
      const mealType = state.mealType;
      const pendingKey = JSON.stringify([date, mealType, details]);
      if (pendingMeals.has(pendingKey)) {
        J().toast('这笔记录正在处理，完成后会计入原来的日期。');
        return;
      }
      const operation = J().id();
      pendingMeals.add(pendingKey);
      const original = action.textContent;
      const controls = Array.from(wrap.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled])'));
      state.saving = true;
      showError(error, '');
      for (const control of controls) control.disabled = true;
      action.textContent = pendingLabel;
      try {
        const item = await makeItem();
        if (!item) return;
        if (!validGrams(item.grams)) throw new Error('未取得有效份量，试试写明杯型、碗的大小或直接填克数。');
        J().recordMeal([item], mealType, date, operation);
        J().toast('已记入' + mealType + ' · ' + item.food.name + ' ' + J().fmt(item.grams) + ' g');
        if (wrap.parentNode === root) J().navigate('today');
      } catch (e) {
        const message = e.message || '保存失败，请重试。';
        if (wrap.parentNode === root) showError(error, message);
        else J().toast('记餐未保存 · ' + message);
      } finally {
        pendingMeals.delete(pendingKey);
        state.saving = false;
        for (const control of controls) control.disabled = false;
        action.textContent = original;
      }
    }

    function skipLeaf() {
      J().toast('已跳过绿叶菜，油和配料可另记。');
      if (wrap.parentNode === root) J().navigate('today');
      return null;
    }

    function aiLookup() {
      const current = ai;
      const error = errorNode();
      showError(error, current.error);
      if (!current.editing && current.items.length) {
        const actions = el('div', 'food-review-actions');
        actions.append(button('修改描述', 'food-link', () => {
          current.editing = true; current.error = ''; draw();
        }), button('放弃草稿', 'food-link', () => {
          estimates.delete(date); ai = newEstimate(); draw();
        }));
        const review = window.MealReview.review(current, {
          draw, isCurrent: () => estimates.get(date) === current && !current.editing && wrap.isConnected,
          onSaved: () => estimates.delete(date)
        });
        body.append(actions, error, review);
        return;
      }

      const form = el('div', 'card food-card');
      const name = inputField('吃了什么', current.name, {placeholder: '例如 一碗米饭和半份麻婆豆腐', limit: 360});
      name.input.oninput = () => { current.name = name.input.value; };
      const portion = inputField('份量（上方已写可留空）', current.portion, {placeholder: '如 一勺，或 13.20元/500g，实付5.25元'});
      portion.input.oninput = () => { current.portion = portion.input.value; };
      const note = inputField('做法或配料（选填）', current.note, {placeholder: '例如 食堂做法，少油，多花生', limit: 240});
      note.input.oninput = () => { current.note = note.input.value; };
      const title = current.items.length ? '重新估算' : '生成估算草稿';
      const action = button(current.busy ? '正在估算…' : J().hasKey() ? title : '设置 DeepSeek API Key',
        'btn primary food-wide', async () => {
          if (current.busy || current.saving) return;
          if (!J().hasKey()) { J().configureKey(); return; }
          const desc = current.name.trim();
          if (!desc) { showError(error, '请填写吃了什么。'); name.input.focus(); return; }
          estimates.set(date, current);
          current.busy = true;
          current.error = '';
          draw();
          try {
            const amount = current.portion.trim() || desc;
            // The separate portion field describes the serving. A multi-food description
            // may contain several prices or weights that must be resolved per item.
            const fixed = current.portion.trim() ? knownPortion(amount) : J().portion(desc);
            const params = {name: desc, note: current.note.trim(), portion: amount};
            if (fixed) params.grams = fixed.grams;
            const reply = await J().ai('estimate', params);
            current.items = window.MealReview.fromEstimate(reply, fixed);
            current.editing = false;
          } catch (e) {
            current.error = e.message || '估算失败，请重试。';
          } finally {
            current.busy = false;
            refreshEstimate(current);
          }
        });
      action.dataset.estimateAction = title;
      name.input.disabled = portion.input.disabled = note.input.disabled = action.disabled = current.busy;
      form.append(groupTitle('用一句话记餐'), name.box, portion.box, note.box, error, action);
      if (current.items.length && !current.busy) {
        form.append(button('返回原草稿', 'food-link', () => {
          current.editing = false; current.error = ''; draw();
        }));
      }
      body.append(form);
    }

    function weighing(draft) {
      const card = el('div', 'card food-card');
      const weight = inputField('这次吃了多少', state.portion, {placeholder: '如 120 g、一碗或称重价格'});
      weight.box.classList.add('food-weight');
      const hint = el('p', 'food-caption');
      card.append(groupTitle('本次摄入'), mealPicker(), weight.box, hint);
      const totals = el('div', 'food-totals');
      const values = macros.map(([, label, cls]) => {
        const stat = el('div', 'food-total food-total-' + cls);
        const amount = el('strong');
        stat.append(el('span', 'food-total-label', label), amount);
        totals.append(stat);
        return amount;
      });
      const skipLabel = el('label', 'leaf-check');
      const skip = el('input');
      skip.type = 'checkbox';
      let skipEdited = false;
      skipLabel.append(skip, '仅绿叶菜，不计入摄入量');
      let submit;
      function refresh() {
        if (!skipEdited) skip.checked = window.MealReview.onlyLeafy(draft.name || '');
        if (submit) submit.textContent = skip.checked ? '跳过这份绿叶菜' : '记入' + (draft.id ? '当日' : '当日并保存食物');
        const p = J().portion(state.portion);
        hint.textContent = p ? (p.kind === 'price' ? '按价格折合 ' : '食用重量 ') + J().fmt(p.grams) + ' g' :
          '可填「13.20元/500g，实付5.25元」；输入一勺、一碗等份量将由 AI 估重。';
        macros.forEach(([key], i) => {
          values[i].textContent = skip.checked ? '0 g' : p && validMacro(draft[key]) ? J().fmt(Number(draft[key]) * p.grams / 100) + ' g' : '—';
        });
      }
      weight.input.addEventListener('input', () => { state.portion = weight.input.value; refresh(); });
      refresh();
      const error = errorNode();
      skip.onchange = () => { skipEdited = true; refresh(); };
      submit = button('记入' + (draft.id ? '当日' : '当日并保存食物'), 'btn primary food-wide', async () => {
        if (skip.checked) { skipLeaf(); return; }
        try {
          const food = normalizedFood(draft);
          const description = state.portion.trim();
          const fixed = knownPortion(description);
          if (!fixed && !J().hasKey()) {
            showError(error, '此份量需要 AI 估重。设置密钥后再记入，或直接输入克数。');
            J().configureKey();
            return;
          }
          await submitMeal(submit, error, fixed ? '正在保存…' : '正在估算份量…', [food, description], async () => {
            const portion = fixed || await J().ai('portion', {name: food.name, portion: description});
            return {food, grams: portion.grams};
          });
        } catch (e) { showError(error, e.message || '保存失败，请重试。'); }
      });
      refresh();
      card.append(skipLabel, totals, error, submit);
      body.append(card);
      return refresh;
    }

    draw();
  }

  function library(root) {
    const wrap = page(root, '我的食物', '在这里找到常吃的食物，下次只填克数。');
    const body = el('div', 'food-library-body');
    wrap.append(body);
    let query = '', source = '全部';

    function browse() {
      body.replaceChildren();
      const all = J().foods();
      const card = el('div', 'card food-card');
      const list = el('div', 'food-list');
      const filter = el('div', 'food-filters');
      filter.setAttribute('role', 'group');
      filter.setAttribute('aria-label', '按来源筛选');
      const count = el('span', 'food-caption');
      const stats = el('div', 'food-list-caption');
      stats.append(count, el('span', '', '营养含量 / 100 g'));
      card.append(groupTitle('食物库', button('＋ 新建食物', 'food-link', () => editor(blank('手动')))), searchField(value => {
        query = value; populate();
      }, '搜索我的食物', query), filter, stats, list);
      const filterNames = ['全部', ...sources.filter(item => all.some(f => f.source === item))];
      if (!filterNames.includes(source)) source = '全部';
      filterNames.forEach(label => {
        const tab = button(label, 'food-filter', () => {
          source = label;
          Array.from(filter.children).forEach(el => el.setAttribute('aria-pressed', String(el === tab)));
          populate();
        });
        tab.setAttribute('aria-pressed', String(source === label));
        filter.append(tab);
      });
      function populate() {
        list.replaceChildren();
        const visible = all.filter(f => matches(f, query) && (source === '全部' || source === f.source));
        count.textContent = visible.length + ' 种食物';
        visible.forEach(f => list.append(foodRow(f, () => J().navigate('meal', {foodId: f.id}), () => editor({...f}))));
        if (!visible.length) list.append(empty('还没有符合条件的食物。', '新建食物', () => editor({...blank('手动'), name: query.trim()})));
      }
      populate();
      body.append(card);
    }

    function editor(draft) {
      body.replaceChildren();
      const card = el('div', 'card food-card');
      card.append(groupTitle(draft.id ? '编辑食物' : '新建食物', button('取消', 'food-link', browse)));
      const name = inputField('食物名称', draft.name, {placeholder: '例如 自制杂粮饭（熟）'});
      const note = inputField('备注（选填）', draft.note, {placeholder: '品牌、做法或配料', limit: 240});
      const options = el('label', 'food-field');
      options.append(el('span', 'food-field-label', '来源'));
      const select = el('select', 'food-select');
      const available = draft.id ? [...new Set([draft.source, '手动', '包装标签'].filter(Boolean))] : ['手动', '包装标签'];
      available.forEach(s => {
        const opt = el('option', '', s);
        opt.value = s;
        opt.selected = draft.source === s;
        select.append(opt);
      });
      options.append(select);
      const error = errorNode();
      let saving = false;
      const save = button('保存食物', 'btn primary food-wide', async () => {
        if (saving) return;
        draft.name = name.input.value; draft.note = note.input.value; draft.source = select.value;
        saving = true;
        save.disabled = true;
        try {
          await J().saveFood(normalizedFood(draft));
        } catch (err) {
          saving = false;
          save.disabled = false;
          showError(error, err.message || '保存失败。');
          return;
        }
        if (wrap.parentNode === root) {
          J().toast('食物已保存');
          source = '全部'; query = '';
          browse();
        }
      });
      card.append(name.box, options, el('p', 'food-caption', '每 100 g 食物中的含量'),
        nutrientEditor(draft), note.box, error, save);
      body.append(card);
    }

    browse();
  }

  window.FoodPages = {meal, library};
})();
