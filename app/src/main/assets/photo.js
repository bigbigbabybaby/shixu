(() => {
  'use strict';
  let screen;
  let draft;
  let picker;
  let banner = '';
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
  function live() { return screen && screen.isConnected; }

  function choose(mode) {
    if (picker) return;
    const id = Journal.id();
    const date = Journal.date();
    banner = '';
    if (window.HealthPhoto) {
      picker = id;
      try { window.HealthPhoto.pick(mode, id, date); }
      catch (e) { receive(id, date, '', '无法打开图片选择器，请重试。', false); }
      return;
    }
    // In a browser preview, use the standard camera/gallery picker.
    const input = element('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (mode === 'camera') input.setAttribute('capture', 'environment');
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      picker = id;
      try {
        const data = await browserImage(file);
        receive(id, date, data, '', false);
      } catch (e) { receive(id, date, '', e.message, false); }
    };
    input.click();
  }

  async function browserImage(file) {
    if (file.size > 32 * 1024 * 1024) throw new Error('图片过大，请选择较小的照片。');
    const src = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('图片读取失败，请重新选择。'));
      reader.readAsDataURL(file);
    });
    const img = await new Promise((resolve, reject) => {
      const photo = new Image();
      photo.onload = () => resolve(photo);
      photo.onerror = () => reject(new Error('此格式无法读取，请选择 JPEG 或 PNG 图片。'));
      photo.src = src;
    });
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const quality of [.82, .66, .48]) {
      const encoded = canvas.toDataURL('image/jpeg', quality);
      if (encoded.length <= 870000) return encoded;
    }
    throw new Error('图片压缩后仍然较大，请换一张照片。');
  }

  function receive(id, date, image, error, restored) {
    if (!restored && id !== picker) return;
    picker = null;
    if (restored && (image || error)) Journal.navigate('photo', {date});
    if (error) banner = error;
    if (!image) { draw(); return; }
    draft = {date, image, id: Journal.id(), meal: Journal.mealType(), note: '', items: [], dialogue: [],
      busy: false, saving: false, error: ''};
    banner = '';
    draw();
    if (Journal.hasKey()) recognize(draft);
  }

  function reviewItem(raw) {
    if (!raw || typeof raw.name !== 'string' || !raw.name.trim()
        || !Number.isFinite(raw.grams) || raw.grams <= 0 || raw.grams > 100000
        || !nutrients.every(k => Number.isFinite(raw[k]) && raw[k] >= 0 && raw[k] <= 100)) {
      throw new Error('部分食物缺少有效的份量或营养值，请补充说明后重新识别。');
    }
    return {uid: String(raw.uid || Journal.id()), location: raw.location || '', weightEdited: false, food: {name: raw.name.trim(), carbs: raw.carbs, protein: raw.protein, fat: raw.fat,
      source: 'AI 估算', note: raw.note || '', sourceUrl: raw.sourceUrl || ''},
      grams: String(raw.grams), mode: 'weight', price: '', included: raw.leafy !== true, leafy: raw.leafy === true};
  }

  async function recognize(current) {
    if (current.busy || current.saving) return;
    if (!Journal.hasKey()) { Journal.configureKey(); return; }
    current.error = '';
    current.busy = true;
    draw();
    try {
      const note = current.note.trim();
      const previous = current.items.map(row => ({
        ...row.food, uid: row.uid, location: row.location, grams: weightOf(row) || Number(row.grams),
        included: row.included, leafy: row.leafy, weightEdited: !!row.weightEdited, foodEdited: !!row.foodEdited
      }));
      const result = await Journal.ai('photo', {image: current.image, note, previous, dialogue: current.dialogue.slice(-16)});
      if (!Array.isArray(result.items) || !result.items.length) throw new Error('没有识别到食物。可以换张照片，或补充菜名后重试。');
      const seen = new Set();
      const items = result.items.map(raw => {
        const item = reviewItem(raw);
        const old = current.items.find(r => r.uid === item.uid) ||
          current.items.find(r => r.location && r.location === item.location) ||
          current.items.find(r => r.food.name === item.food.name);
        if (old && !seen.has(old.uid)) {
          item.uid = old.uid;
          if (old.foodEdited && raw.adjustFood !== true) {
            item.food = old.food;
            item.foodEdited = true;
          }
          if (old.includeEdited) { item.included = old.included; item.includeEdited = true; }
          if (old.weightEdited && raw.adjustWeight !== true) {
            Object.assign(item,{mode:old.mode, grams:old.grams, price:old.price, weightEdited:true});
          }
        }
        if (seen.has(item.uid)) item.uid = Journal.id();
        seen.add(item.uid);
        return item;
      });
      // A follow-up can return only its corrected rows. Preserve the rest unless explicitly removed.
      const removals = new Set(Array.isArray(result.removedUids) ? result.removedUids : []);
      const revised = new Map(items.map(item => [item.uid,item]));
      const previousIds = new Set(current.items.map(item => item.uid));
      current.items = current.items.filter(item => !removals.has(item.uid)).map(item => revised.get(item.uid) || item)
        .concat(items.filter(item => !previousIds.has(item.uid) && !removals.has(item.uid)));
      if (note) current.dialogue.push({role:'user',content:note});
      current.dialogue.push({role:'assistant',content:result.reply || '请核对菜品和实吃份量，可以告诉我哪一格需要修改。'});
      current.note = '';
    } catch (e) {
      current.error = e.message || '照片识别失败，请重试。';
    } finally { current.busy = false; if (draft === current) draw(); }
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
  function foodEditor(row) {
    const details = element('details','photo-editor');
    details.append(element('summary','','手动校正食物'));
    const name = element('input');
    name.value = row.food.name; name.maxLength = 100;
    name.setAttribute('aria-label','校正菜名');
    details.append(name,element('p','','每 100 g 的营养含量。只修改菜名会沿用当前含量，也可以在上方请 AI 重估。'));
    const fields = nutrients.map((key,i) => {
      const label = element('label','',labels[i] + '（g）');
      const input = element('input');
      input.type = 'number'; input.inputMode = 'decimal';
      input.min = '0'; input.max = '100'; input.step = 'any';
      input.value = String(row.food[key]);
      label.append(input);
      return {key,label,input};
    });
    const grid = element('div','photo-edit-grid');
    grid.append(...fields.map(field=>field.label));
    const error = element('p','photo-error');
    error.setAttribute('role','alert');
    const apply = button('应用校正','btn secondary',()=>{
      const title = name.value.trim();
      if (!title || fields.some(f => f.input.value === '' || !f.input.validity.valid)) {
        error.textContent = '请填写菜名，每项含量应为 0 至 100 克。';
        return;
      }
      const food = {...row.food,name:title,source:'手动',sourceUrl:'',note:'已手动核对名称及每 100 g 含量。'};
      for (const f of fields) food[f.key] = Number(f.input.value);
      row.food = food;
      row.foodEdited = true;
      draw();
    });
    details.append(grid,error,apply);
    return details;
  }
  function review(current) {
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
      if (current.saving || current.busy || current !== draft) return;
      const items = current.items.filter(i => i.included).map(i => ({food: i.food, grams: weightOf(i)}));
      if (!items.length || items.some(i => !i.grams)) return;
      current.saving = true;
      save.disabled = true;
      try {
        await Journal.recordMeal(items, current.meal, current.date, current.id);
      } catch (e) {
        current.saving = false;
        current.error = e.message || '保存失败，请重试。';
        draw(); return;
      }
      draft = null;
      Journal.toast('已记入' + current.date + '的' + current.meal);
      Journal.navigate('today', {date:current.date});
    });
    function updateTotal() {
      const picked = current.items.filter(i => i.included);
      const valid = picked.every(i => weightOf(i) !== null);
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
      top.append(check, element('strong','',row.food.name));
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
        function updateCaption() {
          const grams = weightOf(row);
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
        card.append(area);
        if (row.food.note) card.append(element('p', 'photo-item-note', row.food.note));
        card.append(foodEditor(row));
      }
      cards.append(card);
    });
    updateTotal();
    summary.append(titleRow, element('p','photo-date','记入 ' + current.date + ' · 勾选实际吃下的食物'), cards, total, save);
    return summary;
  }

  function draw() {
    if (!live()) return;
    screen.replaceChildren(element('h1', 'photo-title', '拍照记餐'));
    const media = element('section', 'card photo-media');
    if (draft) {
      const preview = element('img', 'photo-preview');
      preview.alt = '本餐照片'; preview.src = draft.image;
      media.append(preview);
    } else {
      const target = element('div','photo-finder');
      const mark = element('span','photo-camera-icon');
      mark.setAttribute('aria-hidden','true');
      target.append(mark, element('strong','','拍下整份餐盘'), element('span','','可把餐具放在盘边，帮助估计份量。'));
      media.append(target);
    }
    const actions = element('div','photo-actions');
    const capture = button(draft ? '重新拍照' : '拍一张', 'btn primary', () => choose('camera'));
    const gallery = button('从相册选择', 'btn secondary', () => choose('gallery'));
    capture.disabled = gallery.disabled = Boolean(draft && (draft.busy || draft.saving));
    actions.append(capture, gallery); media.append(actions);
    const status = element('p', 'photo-help', '所选照片将发送给 DeepSeek 识别。确认后记入饮食记录。');
    media.append(status);
    if (banner) media.append(element('p','photo-error',banner));
    screen.append(media);
    if (!draft) return;
    const current = draft;
    const discussion = element('section','card photo-discussion');
    discussion.append(element('h2','','和 AI 核对这餐'));
    const transcript = element('div','photo-messages');
    transcript.setAttribute('role','log');
    for (const turn of current.dialogue) {
      const msg = element('div','photo-message ' + turn.role);
      msg.append(element('strong','',turn.role === 'user' ? '我' : 'AI'),element('p','',turn.content));
      transcript.append(msg);
    }
    discussion.append(transcript);
    const options = element('form','photo-options');
    const note = element('input');
    note.type = 'text'; note.maxLength = 480; note.value = current.note;
    note.placeholder = '补充菜名、做法或提问…';
    note.setAttribute('aria-label','与 AI 核对这餐');
    note.oninput = () => { current.note = note.value; };
    note.disabled = current.busy || current.saving;
    const label = current.busy ? '识别中…' : !Journal.hasKey() ? '设置 API Key' : current.items.length ? '发送' : '识别照片';
    const send = element('button','btn secondary',label);
    send.type = 'submit';
    send.disabled = current.busy || current.saving;
    options.onsubmit = e => {
      e.preventDefault();
      if (current.items.length && !current.note.trim()) { note.focus(); return; }
      recognize(current);
    };
    options.append(note,send);
    discussion.append(options);
    screen.append(discussion);
    if (current.error) {
      const error = element('p','photo-error',current.error);
      error.setAttribute('role','alert'); discussion.append(error);
    }
    if (current.items.length) screen.append(review(current));
  }

  window.addEventListener('healthaikeychange', draw);
  window.PhotoPage = {
    receive,
    render(root) {
      screen = element('div','photo-page');
      root.replaceChildren(screen);
      draw();
    }
  };
})();
