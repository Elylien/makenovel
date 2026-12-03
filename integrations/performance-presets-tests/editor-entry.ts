import SceneParser, { SCRIPT_CONFIG } from 'webgal-parser';
export * from '../../vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument/performancePresets';
export { analyzeScene } from '../../vendor/WebGAL_Terre/packages/terre2/src/Modules/scene-document/scene-analysis';
export { editGraphicalStatement, nativeRanges } from '../../vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument/graphicalSourceEdits';
export { SceneDocument } from '../../vendor/WebGAL_Terre/packages/origine2/src/pages/editor/SceneDocument/sceneDocument';
export { combineSubmitString } from '../../vendor/WebGAL_Terre/packages/origine2/src/utils/combineSubmitString';
const parser = new SceneParser(undefined, name => name, [], SCRIPT_CONFIG);
export const parse = (source: string) => parser.parse(source, 'presets', 'presets.txt').sentenceList;
