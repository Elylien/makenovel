'use strict';

// The original lines and the proposal hash remain authoritative. Highlight one
// changed span on paired lines without treating script text as HTML.
const workbenchChanges = (() => {
  const segments = new Intl.Segmenter('zh', { granularity: 'grapheme' });
  const floor = (text, index) => text.containing(index)?.index ?? index;
  function ceil(text, index) {
    const unit = text.containing(index - 1);
    return unit ? unit.index + unit.segment.length : index;
  }

  // Compare code units first, then expand to whole graphemes. Do not allocate
  // an array of every character when only the last word of a long line differs.
  function compare(before, after) {
    if (before === after) return null;
    const size = Math.min(before.length, after.length);
    let head = 0, tail = 0;
    while (head < size && before[head] === after[head]) head++;
    while (tail < size - head && before.at(-tail - 1) === after.at(-tail - 1)) tail++;
    const left = segments.segment(before), right = segments.segment(after);
    head = Math.min(floor(left, head), floor(right, head));
    tail = Math.min(before.length - ceil(left, before.length - tail), after.length - ceil(right, after.length - tail));
    return { head, tail, left, right };
  }

  const spaces = new Map([[' ', '空格'], ['\t', '制表符'], ['\r', '回车'], ['\u3000', '全角空格'],
    ['\u00a0', '不换行空格'], ['\u200b', '零宽空格'], ['\ufeff', '字节顺序标记']]);
  function describeInvisible(value) {
    if (!/^[\p{White_Space}\p{Default_Ignorable_Code_Point}]+$/u.test(value)) return '';
    const counts = new Map();
    for (const char of value) counts.set(char, (counts.get(char) || 0) + 1);
    return [...counts].slice(0, 4).map(([char, count]) =>
      (spaces.get(char) || '不可见字符') + ' U+' + char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') +
      (count > 1 ? ' × ' + count : '')).join('、') + (counts.size > 4 ? '…' : '');
  }

  function highlight(parent, value, span, side, compact = false) {
    if (!span) { parent.append(document.createTextNode(value)); return; }
    const parts = span[side], head = floor(parts, span.head), end = ceil(parts, value.length - span.tail);
    const from = compact ? floor(parts, Math.max(0, head - 45)) : 0;
    const to = compact ? ceil(parts, Math.min(value.length, end + 45)) : value.length;
    parent.append(document.createTextNode((from ? '…' : '') + value.slice(from, head)));
    if (end > head) {
      const excerpt = compact && end - head > 130
        ? value.slice(head, floor(parts, head + 65)) + '…' + value.slice(ceil(parts, end - 65), end)
        : value.slice(head, end);
      const mark = element('mark', excerpt, 'change-' + side);
      const label = describeInvisible(value.slice(head, end));
      if (label) {
        mark.dataset.invisible = label;
        mark.setAttribute('aria-label', label);
      }
      parent.append(mark);
    }
    parent.append(document.createTextNode(value.slice(end, to) + (to < value.length ? '…' : '')));
  }

  function source({ removed, added }) {
    const left = byId('removed'), right = byId('added');
    if (!removed.length || removed.length !== added.length || added.length > 500 ||
        removed.join('').length + added.join('').length > 128 * 1024) {
      left.textContent = removed.map(line => '− ' + line).join('\n') || '（没有删除的行）';
      right.textContent = added.map(line => '+ ' + line).join('\n') || '（没有新增的行）';
      return;
    }
    left.replaceChildren();
    right.replaceChildren();
    for (const [i, line] of removed.entries()) {
      const span = compare(line, added[i]);
      left.append(document.createTextNode((i ? '\n' : '') + '− '));
      right.append(document.createTextNode((i ? '\n' : '') + '+ '));
      highlight(left, line, span, 'left');
      highlight(right, added[i], span, 'right');
    }
  }

  function checkpoint(parent, { label, before, after }) {
    const span = compare(before, after);
    parent.append(element('p', label, 'mismatch-label'));
    for (const [name, value, side] of [['预期', before, 'left'], ['实际', after, 'right']]) {
      const row = element('div', undefined, 'mismatch-row');
      const content = element('span');
      highlight(content, value, span, side, true);
      row.append(element('strong', name), content);
      parent.append(row);
    }
  }
  return { source, checkpoint };
})();
