(() => {
  'use strict';
  const store = window.JournalStore;
  const page = document.querySelector('#page');
  const calendar = document.querySelector('#calendar');
  const colors = ['#d4e898', '#f0b87e', '#92ccbc'];
  const labels = ['碳水', '蛋白质', '脂肪'];
  const icons = {
    bowl: '<path fill="currentColor" stroke="none" d="M2 12h20c-.7 5-4.4 8-10 8S2.7 17 2 12Zm6.5 9h7v1.5h-7zM11.7 10.7C10.8 5.9 14 2.4 20.4 2c-.1 5.3-3 8.5-8.7 8.7Zm-1.4 0C5.9 10.2 4.1 7.6 4 4.4c4.1.3 6.5 2.4 6.3 6.3Z"/>',
    camera: '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>',
    today: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M3 9h18m-12 3v5m4-3v3m4-5v5"/>',
    add: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 7v10M7 12h10"/>',
    book: '<path d="M3 5c4-1.2 6-.7 9 1.5C15 4.3 17 3.8 21 5v14c-3.7-.8-6-.4-9 1.5-3-1.9-5.3-2.3-9-1.5zM12 6.5v14"/>',
    chat: '<path d="M5 4h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-8l-6 3v-3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/><path d="M7.5 10h9M7.5 14H13"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    scale: '<rect x="3" y="4" width="18" height="17" rx="4"/><path d="M7 10a6 6 0 0 1 10 0l-5 5Zm5 5 2-5"/>',
    run: '<circle cx="15" cy="4" r="2"/><path d="m6 10 5-3 4 4 4 1m-8-4-2 6 4 3v4m-3-8-4 5H3"/>',
    remove: '<path d="M4 6h16m-12 0 1-3h6l1 3m-10 0 1 14h10l1-14m-8 4v6m4-6v6"/>',
    key: '<circle cx="8" cy="10" r="4"/><path d="m11 13 7 7 3-3-2-2-2 2"/>',
    send: '<path d="m3 4 18 8-18 8 3-8zM6 12h15"/>'
  };
  function icon(name) {
    return '<svg class="ico" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + icons[name] + '</svg>';
  }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const fmt = n => String(Math.round((Number(n) + Number.EPSILON) * 10) / 10);
  let currentDay = store.dayKey();
  let followToday = true;
  let view = 'today';
  let toastTimer;
  function toast(message) {
    const slot = document.querySelector('#toast');
    slot.textContent = message;
    slot.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => slot.classList.remove('show'), 3300);
  }
  const pending = new Map();

  const hasKey = () => !!window.HealthAI && window.HealthAI.hasKey();
  function configureKey() {
    if (window.HealthAI) window.HealthAI.configure();
    else toast('请在安卓 App 的「AI 聊天」里设置 API Key。');
  }
  function ai(kind, payload) {
    if (!hasKey()) return Promise.reject(new Error('请先配置 DeepSeek API Key。'));
    return new Promise((resolve, reject) => {
      const id = 'req-' + store.uid();
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('等待 DeepSeek 超时，请检查网络后重试。'));
        if (typeof window.HealthAI.cancel === 'function') window.HealthAI.cancel(id);
      }, 75000);
      pending.set(id, {resolve, reject, timer});
      try { window.HealthAI.request(id, kind, JSON.stringify(payload)); }
      catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
    });
  }
  window.onHealthAIResult = (id, ok, result) => {
    const task = pending.get(id);
    if (!task) return;
    clearTimeout(task.timer);
    pending.delete(id);
    if (ok) task.resolve(result);
    else task.reject(new Error(result.error || '请求失败，请重试。'));
  };
  window.onHealthAIKeyChanged = () => {
    if (view === 'chat') showChat();
    window.dispatchEvent(new Event('healthaikeychange'));
  };
  function updateDate() {
    calendar.value = currentDay;
    calendar.max = store.dayKey();
    const d = new Date(currentDay + 'T12:00:00');
    document.querySelector('#date-caption').textContent = (d.getMonth()+1) + '月' + d.getDate() + '日 · 周' + '日一二三四五六'[d.getDay()];
  }
  function show(next, options = {}) {
    if (typeof options.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(options.date) && options.date <= store.dayKey()) {
      currentDay = options.date;
      followToday = currentDay === store.dayKey();
    }
    if (followToday) currentDay = store.dayKey();
    updateDate();
    view = next;
    for (const button of document.querySelectorAll('[data-view]')) {
      if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    page.textContent = '';
    if (view === 'today') showToday();
    if (view === 'chat') showChat();
    if (view === 'meal') window.FoodPages.meal(page, options);
    if (view === 'photo') window.PhotoPage.render(page);
    if (view === 'foods') window.FoodPages.library(page, options);
    window.scrollTo(0, 0);
  }
  window.Journal = {
    foods: () => store.read().foods, saveFood: store.saveFood,
    record: (food, grams, mealType) => store.record(currentDay, food, grams, mealType),
    date: () => currentDay, mealType: store.currentMealType, id: store.uid,
    recordMeal: store.recordMeal, portion: text => window.parseMealPortion(text),
    navigate: show, ai, hasKey, configureKey, fmt, toast
  };
  function makeTitle(title) {
    const head = el('div', 'page-title');
    head.append(el('h1', '', title));
    return head;
  }
  function showToday() {
    const d = store.getDay(currentDay);
    const head = makeTitle(currentDay === store.dayKey() ? '今日手记' : '饮食手记');
    const add = el('button', 'btn primary');
    add.innerHTML = icon('camera') + '拍照记餐';
    add.onclick = () => show('photo');
    head.append(add);
    const summary = el('section', 'nutrition');
    const plan = el('section', 'card plan');
    plan.setAttribute('aria-label', '当天的计划');
    plan.innerHTML = '<div><label for="weight" class="weight-label">' + icon('scale') + '晨起体重</label><div class="weight-field"><input id="weight" type="number" inputmode="decimal" min="0.1" max="1000" step="any" placeholder="填写" autocomplete="off"><span>kg</span></div></div><label class="training"><span class="switch-label">' + icon('run') + '运动计划</span><span class="switch-row"><input id="exercise" type="checkbox"><span id="train-text"></span></span></label>';
    const weight = plan.querySelector('#weight');
    const exercise = plan.querySelector('#exercise');
    const ratioControl = el('div', 'ratio-control');
    ratioControl.innerHTML = '<div class="ratio-heading"><label for="carb-step">碳水系数</label><output for="carb-step"></output></div><input id="carb-step" type="range" min="0" max="10" step="1"><div class="ratio-ends"><span></span><span></span></div>';
    plan.append(ratioControl);
    const slider = ratioControl.querySelector('input');
    weight.value = d.weight === null ? '' : d.weight;
    exercise.checked = d.exercise;
    function updateSummary() {
      const data = store.getDay(currentDay);
      const targets = store.targets(data);
      const sums = store.totals(data.entries);
      plan.querySelector('#train-text').textContent = data.exercise ? '运动日' : '休息日';
      const ratios = store.goalRatios(data);
      const currentRatio = Number(ratios.carbsPerKg.toFixed(4)) + ' g/kg';
      const fatGoal = fmt(ratios.fatGrams) + ' g';
      ratioControl.querySelector('output').value = currentRatio + ' · 脂肪 ' + fatGoal;
      slider.value = ratios.step;
      slider.setAttribute('aria-valuetext', '每公斤体重 ' + Number(ratios.carbsPerKg.toFixed(4)) + ' 克碳水，脂肪 ' + fatGoal);
      slider.hidden = ratios.minCarbs === ratios.maxCarbs;
      const ends = ratioControl.querySelector('.ratio-ends');
      ends.hidden = slider.hidden;
      ends.firstElementChild.textContent = ratios.minCarbs + ' g/kg';
      ends.lastElementChild.textContent = ratios.maxCarbs + ' g/kg';
      let rings = '';
      const list = el('div', 'macro-list');
      store.nutrients.forEach((key, i) => {
        const radius = 54 - i * 12;
        const length = Math.PI * radius * 2;
        const progress = targets ? Math.min(1, sums[key] / targets[key]) : 0;
        const circle = ' cx="60" cy="60" r="' + radius + '"';
        rings += '<circle class="ring-track"' + circle + '/>';
        if (progress > 0) rings += '<circle class="ring-value"' + circle + ' stroke="' + colors[i] + '" stroke-dasharray="' + (length * progress) + ' ' + length + '" transform="rotate(-90 60 60)"/>';
        const line = el('div', 'macro-line');
        const remaining = targets ? targets[key] - sums[key] : null;
        const name = el('span', 'macro-name');
        const dot = el('i', 'dot');
        dot.style.backgroundColor = colors[i];
        name.append(dot, labels[i]);
        const value = el('span', 'macro-number', fmt(sums[key]));
        value.append(el('small', '', ' / ' + (targets ? fmt(targets[key]) : '—') + ' g'));
        const rest = remaining === null ? '待设目标' : (remaining < -0.049 ? '超出 ' : '还剩 ') + fmt(Math.abs(remaining)) + ' g';
        line.append(name, value, el('span', 'macro-rest', rest));
        list.append(line);
      });
      summary.innerHTML = '<div class="hero-head"><h2>营养摄入</h2><span class="hero-tag">' + (targets ? '已吃 / 目标' : '填写体重后显示目标') + '</span></div><div class="nutri-body"><div class="ring-figure" aria-hidden="true"><svg viewBox="0 0 120 120">' + rings + '</svg><span class="ring-center">' + icon('bowl') + '</span></div></div>';
      summary.querySelector('.nutri-body').append(list);
    }
    function updatePlan() {
      try {
        const w = weight.value === '' && !weight.validity.badInput ? null : weight.value;
        store.plan(currentDay, w, exercise.checked, slider.valueAsNumber);
        updateSummary();
      } catch (error) {
        toast(error.message);
        const saved = store.getDay(currentDay);
        weight.value = saved.weight === null ? '' : saved.weight;
        exercise.checked = saved.exercise;
        updateSummary();
      }
    }
    weight.onchange = updatePlan;
    weight.oninput = () => {
      if (weight.valueAsNumber > 0 && weight.validity.valid) updatePlan();
    };
    weight.onkeydown = event => { if (event.key === 'Enter') weight.blur(); };
    exercise.onchange = updatePlan;
    slider.oninput = updatePlan;
    updateSummary();
    const heading = el('div', 'history-head');
    heading.append(el('h2', '', '饮食记录'), el('span', 'count', d.entries.length + ' 笔'));
    page.append(head, summary, plan, heading);
    if (!d.entries.length) {
      const empty = el('div', 'card empty-log');
      const mark = el('div', 'tile-icon');
      mark.innerHTML = icon('book');
      const copy = el('div');
      copy.append(el('strong', '', '还没有饮食记录'), el('p', '', '点「记一餐」，记下第一份食物。'));
      empty.append(mark, copy);
      page.append(empty);
      return;
    }
    const list = el('div', 'card log-card');
    const counts = new Map();
    for (const e of d.entries) counts.set(e.operationId, (counts.get(e.operationId) || 0) + 1);
    let previousGroup = null;
    for (const entry of d.entries.slice().reverse()) {
      if (entry.operationId && previousGroup !== entry.operationId && counts.get(entry.operationId) > 1) {
        list.append(el('div','meal-group', entry.mealType + ' · 共 ' + counts.get(entry.operationId) + ' 项'));
      }
      previousGroup = entry.operationId;
      const row = el('div', 'log-row');
      const info = el('div', 'log-info');
      info.append(el('strong', '', entry.food.name), el('div', 'log-portion', entry.mealType + ' · ' + fmt(entry.grams) + ' g · ' + entry.food.source));
      const macros = el('div', 'log-macros');
      store.nutrients.forEach((key, i) => macros.append(el('span', '', labels[i] + ' ' + fmt(entry.food[key] * entry.grams / 100) + ' g')));
      info.append(macros);
      const del = el('button', 'icon-btn');
      del.setAttribute('aria-label', '删除这笔' + entry.food.name);
      del.innerHTML = icon('remove');
      del.onclick = () => {
        if (confirm('删除这笔「' + entry.food.name + '」记录？')) {
          store.remove(currentDay, entry.id);
          show('today');
        }
      };
      row.append(info, del);
      list.append(row);
    }
    page.append(list);
  }
  let chatDraft = '';
  let sending = false;
  let chatError = '';
  let addingIndex = -1;
  let addFailure = null;
  function wantsToLog(text) {
    const action = /(?:记录|添加|计入|记入|记下|记到|记上|记一下|记一笔|加到|加入|加进|加上|登记|入账)/;
    if (/(?:别|不(?:用|要|必|想|需要)|先不|暂不)(?:再|给我|帮我|替我|把这.{0,6})?(?:记|录|添|加|计)|取消|如果|假设|怎么|如何|为什么|[?？]|吗[。！!\s]*$/.test(text)) return false;
    return /(?:帮我|给我|替我|麻烦你|请你)(?:记|加)/.test(text) ||
      (action.test(text) && /^(?:请|帮我|给我|麻烦|直接|替我|顺便|把|将|记|加|计入|登记|入账)|(?:帮我|给我|替我|直接|顺便)|(?:记入|记到|计入|加到|加入)(?:今天|今日|早餐|午餐|晚餐|加餐|日记|摄入)/.test(text));
  }
  function likelyReference(text) {
    if (/再来|再加|再记|另一|另加|另记|另外/.test(text)) return false;
    if (/刚才|上一条|上面的|上面那|这杯|这顿|这道|这份|这个|把它/.test(text)) return true;
    return /^(?:麻烦|请|帮我|直接|给我)*(?:记录|添加|记下|记一笔|记一下|计入|记入|记到|加到|加入)(?:今天|今日|早[饭餐]|午[饭餐]|晚[饭餐]|加餐|摄入量?|日记|进去|一下|吧|的|[，。！!\s])*$/.test(text);
  }
  function recentMessages(history) {
    const recent = history.slice(-24).map(m => ({role:m.role, content:m.content}));
    if (recent[0]?.role === 'assistant') recent.shift();
    return recent;
  }
  function chosenMeal(content) {
    const types = content.match(/早餐|午餐|晚餐|加餐/g);
    return types && types.length === 1 ? types[0] : null;
  }
  function chatItems(result, portionText) {
    if (!Array.isArray(result.items) || !result.items.length) throw new Error('没有可记录的食物，请补充菜名或份量。');
    let known = result.items.length === 1 ? window.parseMealPortion(portionText) : null;
    // A weight in a nutrition question can refer to protein or fat rather than the serving.
    if (known?.kind === 'weight' && /碳水|蛋白|脂肪|热量|含糖/.test(portionText)) known = null;
    const items = result.items.filter(f => f.leafy !== true).map(f => ({
      food: {name:f.name, carbs:f.carbs, protein:f.protein, fat:f.fat, source:'AI 估算',
        note:f.note || '', sourceUrl:f.sourceUrl || ''},
      grams: known ? known.grams : f.grams
    }));
    if (!items.length) throw new Error('这次只有绿叶菜，已按你的规则跳过。');
    return items;
  }
  async function logFromChat(history, index, date, preferredType, command) {
    const msg = history[index];
    const refersBack = command && index > 0 && history[index-1].role === 'assistant' && likelyReference(msg.content);
    const changedServing = /一半|半[杯碗份勺]|[两二三四五六七八九十0-9]+\s*(?:克|g|公斤|毫升|碗|杯|份|勺)|改成|换成|只吃|只喝|实付/.test(msg.content);
    const refIndex = refersBack && !changedServing ? index - 1 : -1;
    const ref = history[refIndex];
    const receipt = msg.receipt || (ref && ref.receipt);
    let items = [], type = preferredType;
    if (!receipt) {
      const result = await ai('chatMeal', {messages:recentMessages(history.slice(0,index+1)), lookup:command && !refersBack});
      const contextIndex = command ? (refIndex >= 0 ? refIndex-1 : index) : index-1;
      items = chatItems(result, history[contextIndex]?.content || '');
      type = preferredType || result.mealType || store.currentMealType();
    }
    return store.recordChatMeal(index, refIndex, items, type, date, command);
  }
  async function addAnswer(index, selectedMeal) {
    if (sending || addingIndex !== -1) return;
    if (!hasKey()) { configureKey(); return; }
    const date = currentDay;
    addingIndex = index;
    addFailure = null;
    showChat();
    try {
      const receipt = await logFromChat(store.read().chat,index,date,selectedMeal,false);
      toast('已记入 ' + receipt.date + ' ' + receipt.mealType);
    } catch (e) { addFailure = {index, text:e.message}; }
    finally { addingIndex = -1; if (view === 'chat') showChat(); }
  }
  async function sendChat(retry) {
    if (sending || addingIndex !== -1) return;
    if (!hasKey()) { configureKey(); return; }
    const history = store.read().chat;
    if (!retry) {
      const content = chatDraft.trim();
      if (!content) { toast('请先输入问题。'); return; }
      history.push({id:store.uid(), role:'user', content, date:currentDay});
      try { store.setChat(history); } catch (e) { toast('无法保存此条消息，请检查手机存储。'); return; }
      chatDraft = '';
    }
    const index = history.length-1;
    const message = history[index];
    sending = true;
    chatError = '';
    addFailure = null;
    showChat(true);
    try {
      if (wantsToLog(message.content)) {
        await logFromChat(history,index,message.date || currentDay,chosenMeal(message.content),true);
      } else {
        const result = await ai('chat', {messages:recentMessages(history)});
        if (!result.text || !result.text.trim()) throw new Error('没有收到回复，请重试。');
        history.push({id:store.uid(), role:'assistant', content:result.text});
        store.setChat(history);
      }
    } catch (error) { chatError = error.message; }
    finally { sending = false; if (view === 'chat') showChat(true); }
  }
  function showChat(scroll = false) {
    page.textContent = '';
    const head = makeTitle('AI 聊天');
    head.firstChild.append(el('span', 'model-name', 'DeepSeek V4 Pro'));
    const key = el('button', 'btn secondary');
    key.innerHTML = icon('key') + '密钥设置';
    key.onclick = configureKey;
    head.append(key);
    page.append(head);
    const history = store.read().chat;
    if (!history.length) {
      const intro = el('section', 'card bot-intro');
      const badge = el('span', 'tile-icon');
      badge.innerHTML = icon('chat');
      intro.append(badge, el('h2', '', '想问饮食记录里的哪件事？'));
      intro.append(el('p', '', hasKey() ? '查完营养可以点「记入这一餐」，也可以直接说「帮我记录一碗玉米粥」。' : '先在「密钥设置」填入自己的 DeepSeek API Key，即可开始对话。'));
      const suggestions = el('div','suggestions');
      for (const prompt of ['米饭的生重和熟重怎么选？', '如何读包装营养成分表？']) {
        const button = el('button','',prompt);
        button.onclick = () => {
          chatDraft = prompt;
          const input = document.querySelector('#chat-input');
          input.value = prompt;
          input.focus();
        };
        suggestions.append(button);
      }
      intro.append(suggestions);
      page.append(intro);
    }
    const log = el('div', 'transcript');
    log.setAttribute('role', 'log');
    for (const [index,m] of history.entries()) {
      const message = el('article', 'msg ' + m.role);
      message.append(el('div','msg-label',m.role === 'user' ? '我' : 'DeepSeek'), el('div','bubble',m.content));
      if (m.role === 'assistant' && m.receipt) {
        const r = m.receipt;
        const badge = el('button','chat-receipt','已记入 ' + r.date + ' ' + r.mealType + ' ›');
        badge.onclick = () => show('today', {date:r.date});
        message.append(badge);
      } else if (m.role === 'assistant') {
        const actions = el('div','chat-log-actions');
        const select = el('select');
        select.setAttribute('aria-label','记录到哪一餐');
        for (const type of ['早餐','午餐','晚餐','加餐']) select.append(el('option','',type));
        select.value = chosenMeal(history[index-1]?.content || '') || store.currentMealType();
        const add = el('button','btn secondary', addingIndex === index ? '正在记餐…' : '记入这一餐');
        add.disabled = sending || addingIndex !== -1;
        add.onclick = () => addAnswer(index,select.value);
        actions.append(select,add);
        message.append(actions);
        if (addFailure?.index === index) message.append(el('p','chat-error',addFailure.text));
      }
      log.append(message);
    }
    page.append(log);
    if (sending) page.append(el('p','chat-status','DeepSeek 正在回复…'));
    const unanswered = history.length > 0 && history[history.length-1].role === 'user';
    if (!sending && unanswered) {
      const error = el('p','chat-error',chatError || '上一条消息还没有收到回复。');
      error.setAttribute('role','status');
      const retry = el('button','btn secondary','重新发送上一条');
      retry.onclick = () => sendChat(true);
      page.append(error,retry);
    }
    const compose = el('form','card compose');
    const input = el('textarea');
    input.id = 'chat-input'; input.placeholder = '输入你的问题…';
    input.setAttribute('aria-label','输入你的问题');
    input.maxLength = 2500;
    input.value = chatDraft;
    input.oninput = () => { chatDraft = input.value; };
    const foot = el('div','compose-foot');
    const send = el('button','btn primary');
    send.innerHTML = icon('send') + '发送'; send.disabled = sending || addingIndex !== -1;
    foot.append(el('span','',hasKey() ? '使用个人 API 额度' : '尚未设置 API Key'),send);
    compose.append(input,foot);
    compose.onsubmit = event => { event.preventDefault(); sendChat(false); };
    input.onkeydown = event => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        sendChat(false);
      }
    };
    page.append(compose);
    if (scroll) compose.scrollIntoView({block:'end'});
  }
  document.querySelector('.brand-symbol').innerHTML = icon('bowl');
  for (const slot of document.querySelectorAll('[data-icon]')) slot.innerHTML = icon(slot.dataset.icon);
  for (const button of document.querySelectorAll('[data-view]')) button.onclick = () => show(button.dataset.view);
  calendar.onchange = () => {
    if (!calendar.value || calendar.value > store.dayKey()) { updateDate(); return; }
    currentDay = calendar.value;
    followToday = currentDay === store.dayKey();
    show(['meal','chat','photo'].includes(view) ? view : 'today');
  };
  function checkDay() {
    if (followToday && store.dayKey() !== currentDay) show(view);
    else calendar.max = store.dayKey();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
  setInterval(checkDay, 30000);
  window.backInJournal = () => {
    if (view === 'today') return false;
    show('today'); return true;
  };
  show('today');
})();
