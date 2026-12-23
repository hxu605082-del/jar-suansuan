/* Jar · WeChat screenshot parser (pure functions, no DOM/network).
   OCR is local Tesseract.js; this file only turns positioned text lines into expense drafts.
   It is deliberately conservative: withdrawals and refunds are reported as ignored, never
   silently added as spending; every resulting expense still needs the user's confirmation. */
(function (root) {
  'use strict';

  const CURRENCY_RE = /[¥￥Yy]\s*([0-9OoIl|]+(?:[.,][0-9OoIl|]+)?)(?=\s|$)/;
  const TIME_RE = /^(今天|昨天|前天)?\s*([01]?\d|2[0-3])\s*[:：]\s*([0-5]\d)$/;

  function norm(s) {
    return String(s || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function parseOcrAmount(text) {
    const s = norm(text);
    if (!s || s.length > 40) return null;
    const m = CURRENCY_RE.exec(s);
    if (!m) return null;
    const raw = m[1].replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(',', '.');
    if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(raw)) return null;
    const v = Number(raw);
    if (!isFinite(v) || v <= 0) return null;
    return Math.round(v * 100) / 100;
  }

  function parseTimeLabel(text, now) {
    const s = norm(text).replace(/：/g, ':');
    const m = TIME_RE.exec(s);
    if (!m) return null;
    const dayWord = m[1] || '';
    const hh = Number(m[2]), mm = Number(m[3]);
    const d = new Date(now);
    d.setSeconds(0, 0);
    d.setHours(hh, mm, 0, 0);
    if (dayWord === '昨天') d.setDate(d.getDate() - 1);
    else if (dayWord === '前天') d.setDate(d.getDate() - 2);
    else if (!dayWord && d.getTime() > now.getTime() + 10 * 60 * 1000) d.setDate(d.getDate() - 1);
    return d;
  }

  function contextOf(lines, idx) {
    const y = lines[idx].y;
    for (let j = idx - 1; j >= 0; j--) {
      if (y - lines[j].y > 650) break;
      const t = norm(lines[j].text);
      if (/退款(?:金额|到账|方式|详情)/.test(t)) return { kind: 'refund', labelIdx: j };
      if (/零钱提现|提现金额|提现时间/.test(t)) return { kind: 'withdraw', labelIdx: j };
      if (/使用.*支付|支付凭证|付款凭证|微信支付凭证|凭证/.test(t)) return { kind: 'expense', labelIdx: j };
    }
    return { kind: 'unknown', labelIdx: -1 };
  }

  function previousTime(lines, idx) {
    const y = lines[idx].y;
    for (let j = idx - 1; j >= 0; j--) {
      if (y - lines[j].y > 1100) break;
      // The status-bar clock (17:50) is not a message time. Message labels sit below the nav bar.
      if (lines[j].y < 240) continue;
      if (parseTimeLabel(lines[j].text, new Date())) return lines[j];
    }
    return null;
  }

  function merchantFrom(lines, startIdx, amountIdx) {
    if (startIdx < 0) return '';
    const startY = lines[startIdx].y;
    const endY = lines[amountIdx].y + 360;
    for (let i = startIdx; i < lines.length; i++) {
      if (lines[i].y > endY) break;
      if (i !== startIdx && /^使用.*支付$|^(?:微信支付)?凭证$/.test(norm(lines[i].text))) break;
      const m = norm(lines[i].text).match(/(?:商户名称|商户全称|收款方|商品详情)\s*[:：。,.，"]*\s*(.*)$/);
      if (!m) continue;
      let v = norm(m[1]);
      if (!v && i + 1 < lines.length && lines[i + 1].y - lines[i].y < 110) v = norm(lines[i + 1].text);
      v = v.replace(/^[”"。，,.、:：\s]+/, '').trim();
      if (v && v.length <= 40 && !/^[?？\d\s]+$/.test(v)) return v;
    }
    return '';
  }

  function parseWechatLines(rawLines, now) {
    const lines = (rawLines || [])
      .map(l => ({ text: norm(l.text), y: Number(l.y != null ? l.y : (l.bbox && l.bbox.y0) || 0),
                   x: Number(l.x != null ? l.x : (l.bbox && l.bbox.x0) || 0), conf: Number(l.confidence || 0) }))
      .filter(l => l.text)
      .sort((a, b) => a.y - b.y || a.x - b.x);
    const raw = [];
    const refundAmounts = [];
    let incomplete = 0;
    for (let i = 0; i < lines.length; i++) {
      const amount = parseOcrAmount(lines[i].text);
      if (amount == null) continue;
      const ctx = contextOf(lines, i);
      if (ctx.kind === 'refund') { refundAmounts.push(amount); continue; }
      if (ctx.kind !== 'expense') continue;
      const tLine = previousTime(lines, i);
      const t = tLine ? parseTimeLabel(tLine.text, now) : null;
      const merchant = merchantFrom(lines, ctx.labelIdx, i);
      raw.push({
        kind: 'expense', amount, at: t, timeKnown: !!t,
        note: merchant || '微信支付', lowConfidence: lines[i].conf > 0 && lines[i].conf < 80,
        sourceY: lines[i].y,
      });
    }
    const expenseMarkers = lines.filter(l => /使用.*支付/.test(l.text)).length;
    incomplete = Math.max(0, expenseMarkers - raw.length);

    const candidates = [];
    const seen = new Set();
    let duplicatesMerged = 0;
    for (const c of raw) {
      if (c.timeKnown) {
        const key = Math.round(c.amount * 100) + '|' + Math.floor(c.at.getTime() / 60000);
        if (seen.has(key)) { duplicatesMerged++; continue; }
        seen.add(key);
      }
      candidates.push(c);
    }
    return {
      candidates,
      refundAmounts,
      ignored: {
        // A card may be cut off before its title, or OCR may miss either the title or the
        // amount label. Taking the larger of the two counts counts each card once.
        withdrawals: Math.max(lines.filter(l => /零钱提现/.test(l.text)).length,
          lines.filter(l => /^提现金额$/.test(l.text)).length),
        refunds: Math.max(lines.filter(l => /退款到账(?:通知)?/.test(l.text)).length,
          lines.filter(l => /^退款金额$/.test(l.text)).length),
      },
      incomplete,
      duplicatesMerged,
      expenseMarkers,
    };
  }

  /* v45：iOS 快捷指令「从图像中提取文本」得到的是纯文字，没有坐标。
     按阅读顺序合成 y=idx*100 的“行”，原有上下文/时间规则仍然可用；多张截图一起粘贴时
     以「服务通知」作为每张截图的开头切成多段解析（没有这个标题也可以按单张处理）。 */
  function parseWechatText(text, now) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').map(norm).filter(Boolean);
    if (!lines.length) return [];
    const chunks = [];
    let cur = [];
    for (const t of lines) {
      if (/服务通知/.test(t) && cur.length) { chunks.push(cur); cur = []; }
      cur.push(t);
    }
    if (cur.length) chunks.push(cur);
    const at = now || new Date();
    const results = [];
    for (const chunk of chunks) {
      const raw = chunk.map((t, i) => ({ text: t, x: 0, y: i * 100, confidence: 100 }));
      const r = parseWechatLines(raw, at);
      if (r.candidates.length || r.ignored.withdrawals || r.ignored.refunds || r.incomplete) results.push(r);
    }
    return results;
  }

  const api = { norm, parseOcrAmount, parseTimeLabel, parseWechatLines, parseWechatText };
  root.JarScan = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
