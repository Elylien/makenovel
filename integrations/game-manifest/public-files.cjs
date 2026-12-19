'use strict';

// Both the authoring CLI and the independent ASAR verifier inspect the
// actual public paths. Keep this synchronous and free of editor dependencies.
const internal = /(?:^|\/)(?:\.git|\.env(?:\..+)?|\.ssh|\.makenovel-[^/]+|docs\/private|makenovel-figure-layouts|makenovel-export\.json|MAKENOVEL_DELIVERY_INCOMPLETE\.txt|[^/]+-素材审核\.json|[^/]+\.(?:key|pfx|p12|pem|partial|bak|orig|log|mnpkg))(?=\/|$)/i;
function isInternalMaterial(name) {
  const key = name.replaceAll('\\', '/');
  // A custom engine can have a non-author asset with the same basename.
  return internal.test(key) || /^(?:game\/(?:.*\/)?)?makenovel-asset-credits\.json$/i.test(key);
}
// Match the serialized headers the editor writes, even after Save As. Only
// inspect a bounded prefix. This does not certify arbitrary files as public.
function isReviewRecord(bytes) {
  const header = bytes.toString('utf8', 0, 4096);
  return /^\s*\{\s*"format"\s*:\s*"makenovel-asset-review"\s*[,}]/.test(header) ||
    /^\s*\{\s*"schemaVersion"\s*:\s*1\s*,\s*"entries"\s*:\s*\{\s*"game\//.test(header);
}
function assertPublicFiles(files, records = new Set()) {
  const found = files.find(item => isInternalMaterial(item.path) || records.has(item.path));
  if (found) throw Object.assign(new Error('可能含私有材料或内部记录，请将文件移出交付范围。' + found.path),
    { code: 'INTERNAL_MATERIAL' });
}
module.exports = { isInternalMaterial, isReviewRecord, assertPublicFiles };
