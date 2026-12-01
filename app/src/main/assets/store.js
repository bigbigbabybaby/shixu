(() => {
  'use strict';
  const storeKey = 'shixu.journal.v1';
  const nutrients = ['carbs', 'protein', 'fat'];
  function staple(id, name, carbs, protein, fat, note, fdcId) {
    const sourceUrl = 'https://fdc.nal.usda.gov/food-details/' + fdcId + '/nutrients';
    return {id, name, carbs, protein, fat, source: '成分表', note, sourceUrl};
  }
  const starterFoods = [
    staple('rice-cooked', '熟米饭', 28.17, 2.69, 0.28, 'USDA 长粒白米饭，按煮熟后的重量称量。', 169757),
    staple('rice-dry', '生大米', 79.95, 7.13, 0.66, 'USDA 长粒白米，按加水前的生重称量。', 169756),
    staple('egg-noodles', '熟鸡蛋面', 25.16, 4.54, 2.07, 'USDA 熟鸡蛋面，沥水称重，汤和浇头另计。', 169732),
    staple('noodles-dry', '干鸡蛋面', 71.27, 14.16, 4.44, 'USDA 干鸡蛋面，按下锅前的重量称量。', 169731),
    staple('egg', '鸡蛋（生，可食部）', 0.72, 12.56, 9.51, 'USDA 生全鸡蛋，按去壳重量称量。', 171287)
  ];
  const fresh = () => ({foods: starterFoods.map(f => ({...f})), days: {}, chat: []});
  function read() {
    const raw = localStorage.getItem(storeKey);
    return raw === null ? fresh() : JSON.parse(raw);
  }
  function mutate(action) {
    const db = read();
    const value = action(db);
    localStorage.setItem(storeKey, JSON.stringify(db));
    return value;
  }
  function uid() {
    return Array.from(crypto.getRandomValues(new Uint32Array(4)), x => x.toString(16)).join('-');
  }
  function dayKey(date = new Date()) {
    const pad = n => String(n).padStart(2, '0');
    return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  }
  function day(db, date) {
    if (!db.days[date]) db.days[date] = {weight: null, exercise: false, entries: []};
    return db.days[date];
  }
  function numeric(value, min, max) {
    if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return false;
    const n = Number(value);
    return Number.isFinite(n) && n >= min && n <= max;
  }
  function normalizeFood(food) {
    const name = String(food.name || '').trim();
    if (!name) throw new Error('请填食物名称。');
    const item = {id: food.id || uid(), name, source: food.source || '手动', note: food.note || '', sourceUrl: food.sourceUrl || ''};
    for (const key of nutrients) {
      if (!numeric(food[key], 0, 100)) throw new Error('每 100 克的各项含量应在 0 到 100 克之间。');
      item[key] = Number(food[key]);
    }
    return item;
  }
  function upsert(db, food) {
    const item = normalizeFood(food);
    const index = db.foods.findIndex(f => f.id === item.id);
    if (index < 0) db.foods.unshift(item);
    else db.foods[index] = item;
    return item;
  }
  function totals(entries) {
    const result = {carbs: 0, protein: 0, fat: 0};
    for (const entry of entries)
      for (const key of nutrients) result[key] += entry.food[key] * entry.grams / 100;
    return result;
  }
  function currentMealType() {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 10) return '早餐';
    if (hour >= 10 && hour < 15) return '午餐';
    if (hour >= 17 && hour < 21) return '晚餐';
    return '加餐';
  }
  function addMeal(db, date, items, mealType, operationId) {
    if (!Array.isArray(items) || !items.length) throw new Error('请先选择要记录的食物。');
    if (!['早餐','午餐','晚餐','加餐'].includes(mealType)) throw new Error('请选择餐次。');
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('请选择记录日期。');
    const d = day(db, date);
    const existing = d.entries.filter(entry => entry.operationId === operationId);
    if (operationId && existing.length) return existing;
    const time = Date.now();
    const entries = items.map(({food, grams}) => {
      if (!numeric(grams, 0, 100000) || Number(grams) <= 0) throw new Error('请输入有效的食用克数。');
      const match = !food.id && db.foods.find(f => f.name === food.name && f.source === food.source &&
        nutrients.every(k => f[k] === Number(food[k])));
      const saved = upsert(db, match ? {...food, id: match.id} : food);
      return {id: uid(), food: {...saved}, grams: Number(grams), mealType, time, operationId};
    });
    d.entries.push(...entries);
    return entries;
  }
  function goalRatios(d) {
    const rule = window.ShixuRatios[d.exercise ? 'exercise' : 'rest'];
    const minCarbs = rule.carbsPerKg;
    const maxCarbs = rule.maxCarbsPerKg ?? minCarbs;
    const step = Number.isInteger(d.carbStep) && numeric(d.carbStep, 0, 10) ? d.carbStep : 0;
    const fraction = step / 10;
    return {
      step, minCarbs, maxCarbs,
      carbsPerKg: minCarbs + (maxCarbs - minCarbs) * fraction,
      proteinPerKg: rule.proteinPerKg,
      fatGrams: rule.fatGrams + ((rule.fatAtMaxCarbs ?? rule.fatGrams) - rule.fatGrams) * fraction
    };
  }
  window.JournalStore = {
    read, dayKey, nutrients, totals, uid, currentMealType, goalRatios,
    getDay(date) { return day(read(), date); },
    plan(date, weight, exercise, carbStep) {
      if (weight !== null && (!numeric(weight, 0, 1000) || Number(weight) <= 0)) throw new Error('请输入有效的体重（kg）。');
      if (carbStep !== undefined && (!Number.isInteger(carbStep) || !numeric(carbStep, 0, 10))) throw new Error('请选择范围内的碳水系数。');
      mutate(db => {
        const d = day(db, date);
        d.weight = weight === null ? null : Number(weight);
        d.exercise = !!exercise;
        if (carbStep !== undefined) d.carbStep = carbStep;
      });
    },
    targets(d) {
      if (!d.weight) return null;
      const rule = goalRatios(d);
      return {
        carbs: d.weight * rule.carbsPerKg,
        protein: d.weight * rule.proteinPerKg,
        fat: rule.fatGrams
      };
    },
    saveFood(food) { return mutate(db => upsert(db, food)); },
    record(date, food, grams, mealType) {
      return mutate(db => addMeal(db, date, [{food, grams}], mealType, uid())[0]);
    },
    recordMeal(items, mealType, date, operationId = uid()) {
      return mutate(db => addMeal(db, date, items, mealType, operationId));
    },
    // Write the chat receipt and food entries together, including on retry after reopening.
    recordChatMeal(index, referenceIndex, items, mealType, date, command) {
      return mutate(db => {
        const source = db.chat[index];
        if (!source) throw new Error('没有找到这条消息，请重新选择。');
        const reference = referenceIndex >= 0 ? db.chat[referenceIndex] : null;
        let receipt = source.receipt || (reference && reference.receipt);
        if (!receipt) {
          const entries = addMeal(db, date, items, mealType, 'chat-' + (source.id || index));
          receipt = {date, mealType, portions: entries.map(e => e.food.name + ' ' +
            (Math.round(e.grams * 10) / 10) + ' g').join('、')};
        }
        if (command && !source.receipt) {
          db.chat.push({id: uid(), role: 'assistant', content: receipt.portions, receipt, isReceipt: true});
        }
        source.receipt = receipt;
        if (reference) reference.receipt = receipt;
        return receipt;
      });
    },
    remove(date, id) {
      mutate(db => {
        const d = day(db, date);
        d.entries = d.entries.filter(entry => entry.id !== id);
      });
    },
    setChat(messages) { mutate(db => { db.chat = messages; }); }
  };
})();
