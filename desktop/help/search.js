'use strict';

// All tokens come from the bundled, host-filtered manual. Keep this file optional:
// losing the search helper must not prevent navigation or reading.
function buildHandbookSearch(book) {
  const normalize = value => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const entries = book.topics.map(topic => {
    const text = [topic.summary, topic.entry, ...[...topic.steps, ...topic.sections].map(row => row.join('　'))];
    const keys = (topic.keys || []).flatMap(([key]) => key.split(' / '));
    return {
      topic, title: normalize(topic.title), keys: keys.map(normalize), aliases: topic.aliases.map(normalize),
      strings: text.concat((topic.keys || []).map(row => row.join('　'))).map(line => ({ line, value: normalize(line) })),
    };
  });
  return input => {
    const query = normalize(input.trim().slice(0, 100));
    if (!query) return [];
    const results = [];
    for (const item of entries) {
      const { topic, title, keys, aliases, strings } = item;
      const line = strings.find(row => row.value.includes(query))?.line;
      const score = title === query || keys.includes(query) ? 8 : aliases.includes(query) ? 7
        : title.includes(query) ? 6 : aliases.some(alias => alias.includes(query)) ? 5 : line ? 3 : 0;
      if (score) results.push({ topic, score, snippet: line || topic.summary });
    }
    return results.sort((a, b) => b.score - a.score);
  };
}

function searchExcerpt(line, input) {
  const phrase = input.trim().toLowerCase();
  const start = line.toLowerCase().indexOf(phrase);
  if (start < 0 || !phrase) return [line, '', ''];
  const end = start + phrase.length;
  return [
    (start > 30 ? '…' : '') + line.slice(Math.max(0, start - 30), start),
    line.slice(start, end), line.slice(end, end + 60) + (line.length > end + 60 ? '…' : ''),
  ];
}

if (typeof module === 'object' && module.exports) module.exports = { buildHandbookSearch, searchExcerpt };
