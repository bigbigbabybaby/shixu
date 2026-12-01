// A portion can be resolved locally only when its mass or price ratio is unambiguous.
(() => {
  'use strict';
  const number = '(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
  const massUnit = '(?:千克|公斤|公克|斤|两|克|kg|g)(?![a-z])';
  const massRE = () => new RegExp('(' + number + ')\\s*(' + massUnit + ')', 'gi');
  const moneyRE = () => new RegExp('(?:[¥￥]\\s*(' + number + ')\\s*(?:元|块钱|块)?|(' + number + ')\\s*(?:元|块钱|块))', 'g');
  const paidRE = /(?:实付(?:金额)?|实际支付|支付|实收|付了|花了?|吃了?|买了?|合计|总价|总共|共计|付费|付款)(?:是|为)?\s*[:：]?\s*$/;
  const units = {千克:1000, 公斤:1000, 公克:1, 斤:500, 两:50, 克:1, kg:1000, g:1};

  function result(grams, kind) {
    return grams > 0 && grams <= 100000 && Number.isFinite(grams) ? {grams, kind} : null;
  }

  function hasPrice(text) {
    return /[¥￥]|[\d.]+\s*元|块钱|单价|实付|花了\s*\d|\d\s*块(?:[\s/，,。]|$)/.test(String(text).normalize('NFKC'));
  }

  function parseMealPortion(input) {
    let s = String(input == null ? '' : input).normalize('NFKC').trim().toLowerCase();
    s = s.replace(/\b\d{1,3}(?:,\d{3})+(?!\d)/g, digits => digits.replace(/,/g, ''));
    if (!s || /\d[eE][+-]?\d/.test(s) || /[-−－~～至到]\s*\d/.test(s) || /\d\s*[-~～至到]\s*\d/.test(s)) return null;
    if (new RegExp('^' + number + '$').test(s)) return result(Number(s), 'weight');

    s = s.replace(/([一半])(?=\s*(?:公斤|千克|斤|两|克))/g, ch => ch === '半' ? '0.5' : '1');
    if (hasPrice(s)) {
      s = s.replace(/(每|\/|元\s*)(公斤|千克|斤|kg|克|g)(?![a-z])/gi, (_, prefix, unit) => prefix + '1' + unit);
      // An explicitly labelled paid amount can omit the currency suffix.
      s = s.replace(new RegExp('((?:实付(?:金额)?|付了|花了|支付|买了|吃了|总价)\\s*[:：]?\\s*)(' + number + ')(?=\\s*(?:$|[,，;；。]))','g'), '$1$2元');
      const weights = Array.from(s.matchAll(massRE()));
      const prices = Array.from(s.matchAll(moneyRE()));
      if (weights.length !== 1 || prices.length !== 2) return null;
      const [weight] = weights;
      const amounts = prices.map(p => Number(p[1] || p[2]));
      if (!amounts.every(n => n > 0)) return null;
      const basis = Number(weight[1]) * units[weight[2]];
      const labelledPaid = prices.map(p => paidRE.test(s.slice(0, p.index)));
      let paidIndex;
      if (labelledPaid[0] !== labelledPaid[1]) {
        paidIndex = labelledPaid[0] ? 0 : 1;
      } else {
        // Infer the rate only from a price immediately paired with a mass.
        const paired = prices.map(p => {
          const afterPrice = p.index + p[0].length;
          const afterMass = weight.index + weight[0].length;
          if (afterPrice <= weight.index) return /^\s*(?:\/|每)?\s*$/.test(s.slice(afterPrice, weight.index));
          return /^(?:\s*(?:是|为|售|售价|单价|卖|价格)?\s*)$/.test(s.slice(afterMass, p.index));
        });
        if (paired[0] === paired[1]) return null;
        paidIndex = paired[0] ? 1 : 0;
      }
      return result(basis * amounts[paidIndex] / amounts[1 - paidIndex], 'price');
    }
    const quantities = Array.from(s.matchAll(massRE()));
    if (quantities.length !== 1 || /每|净含量|单份|[×*]|半(?:碗|份|盒|杯)|[一二两三四五六七八九十\d]\s*(?:碗|份|盒|袋|杯|勺)/.test(s)) return null;
    const q = quantities[0];
    return result(Number(q[1]) * units[q[2]], 'weight');
  }

  parseMealPortion.hasPrice = hasPrice;
  window.parseMealPortion = parseMealPortion;
})();
