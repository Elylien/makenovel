export const desktopGuides = [
  'DESKTOP_GUIDE.md', 'AI_AUTHORING.md', 'PERFORMANCE_PRESETS.md', 'RUNTIME_AI_BRANCH.md',
  'VOICE_PRODUCTION.md', 'PLAYER_FAVORITES.md', 'ROUTE_CHECKPOINTS.md',
];

// Both the Chinese guide beside the executable and the bundled tools' READMEs
// link to other guides. Keep one source, with repository-only material at the end.
export function renderGuide(name, markdown) {
  const [guide] = markdown.split('<!-- source-only -->');
  const edition = guide.trimEnd() + (guide.includes('\r\n') ? '\r\n' : '\n');
  const rootName = name === 'DESKTOP_GUIDE.md' ? '使用指南.md' : name;
  return [
    [rootName, edition.replaceAll('](DESKTOP_GUIDE.md', '](使用指南.md')
      .replaceAll('](../integrations/', '](resources/')],
    ['docs/' + name, edition.replaceAll('](../integrations/', '](../resources/')],
  ];
}
