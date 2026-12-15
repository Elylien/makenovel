export const STORY_RUN_LIMITS = Object.freeze({ maxSteps: 1000, defaultSteps: 256, maxChoices: 256, maxVariables: 128,
  maxVariableString: 4096, maxReportBytes: 4 * 1024 * 1024, timeoutMs: 30000 });
export class StoryRunError extends Error {
  constructor(code, message, details = {}) { super(message); this.name = 'StoryRunError'; this.code = code; this.details = details; }
}
const invalid = message => { throw new StoryRunError('INVALID_RUN_INPUT', message); };
function variableMap(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) invalid(`${name} must be a plain JSON variable map.`);
  if (Object.keys(value).length > STORY_RUN_LIMITS.maxVariables) invalid(`${name} exceeds 128 variables.`);
  for (const [key, item] of Object.entries(value)) {
    if (!/^[A-Za-z_][A-Za-z0-9_.]{0,95}$/.test(key) || key.split('.').some(part => ['__proto__', 'prototype', 'constructor'].includes(part))) invalid(`Invalid variable key in ${name}.`);
    if (!(typeof item === 'boolean' || typeof item === 'number' && Number.isFinite(item) || typeof item === 'string' && item.length <= STORY_RUN_LIMITS.maxVariableString)) invalid(`${name} values must be finite numbers, booleans or strings within 4096 characters.`);
  }
  return { ...value };
}
export function normalizeRunInput(value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Run input must be an object.');
  const allowed = ['gameName', 'entryPath', 'initialVariables', 'initialGlobals', 'choices', 'maxSteps', 'presentation', 'seed'];
  if (Object.keys(value).some(key => !allowed.includes(key))) invalid('Unknown run option.');
  const { gameName, entryPath = 'game/scene/start.txt', choices = [], maxSteps = STORY_RUN_LIMITS.defaultSteps, presentation = 'stop', seed = 0 } = value;
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > STORY_RUN_LIMITS.maxSteps) invalid('maxSteps must be an integer from 1 to 1000.');
  if (!Array.isArray(choices) || choices.length > STORY_RUN_LIMITS.maxChoices || Array.from({ length: choices.length }, (_, i) => i).some(i => !Object.hasOwn(choices, i) || !Number.isSafeInteger(choices[i]) || choices[i] < 1)) invalid('choices must contain at most 256 visible one-based option indices.');
  if (!['stop', 'record-and-skip'].includes(presentation)) invalid('presentation must be stop or record-and-skip.');
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) invalid('seed must be an unsigned 32-bit integer.');
  return { gameName, entryPath, initialVariables: variableMap(value.initialVariables ?? {}, 'initialVariables'),
    initialGlobals: variableMap(value.initialGlobals ?? {}, 'initialGlobals'), choices: [...choices], maxSteps, presentation, seed };
}
