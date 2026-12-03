import SceneParser, { SCRIPT_CONFIG } from 'webgal-parser';
export { analyzeScene, hasUnreviewedAdvancedChanges } from '../../vendor/WebGAL_Terre/packages/terre2/src/Modules/scene-document/scene-analysis';
export { inspectSceneIdentity, assignMissingNodeIds, patchNodeDialogue, insertSceneStatement } from '../../vendor/WebGAL_Terre/packages/terre2/src/Modules/scene-identity/scene-identity';
export { inspectAuthorConfig, patchAuthorConfig, AUTHOR_CONFIG_FIELDS } from '../../vendor/WebGAL_Terre/packages/terre2/src/Modules/webgal-fs/author-config';
export { listPerformancePresets, buildPerformancePreset, PERFORMANCE_PRESET_LIMITS } from '../../vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument/performancePresets';

const parser = new SceneParser(undefined, (name: string) => name, [], SCRIPT_CONFIG);
export const parseNative = (source: string) => parser.parse(source.replace(/^\uFEFF/, ''), 'author-tools', 'author-tools.txt').sentenceList;
export const nativeCommands = SCRIPT_CONFIG.map(item => ({ name: item.scriptString, command: item.scriptType }))
  .filter(item => item.name !== 'if' && item.name !== 'chooseLabel');
