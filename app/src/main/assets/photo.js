(() => {
  'use strict';
  let screen;
  let draft;
  let picker;
  let banner = '';
  const {reviewItem, review, weightOf} = window.MealReview;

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
    if (current.items.length) screen.append(review(current, {draw, isCurrent: () => current === draft, onSaved: () => { draft = null; }}));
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
