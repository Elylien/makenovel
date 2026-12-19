'use strict';
const { createHash } = require('node:crypto');
const blockSize = 8 * 1024 * 1024;

// Stream boundaries vary between ZIP entries and disk reads. Web Crypto
// checks fixed-size slices, so the ledger must not depend on those boundaries.
function fileDigest() {
  const full = createHash('sha256');
  const blocks = [];
  let part = createHash('sha256'), size = 0;
  return {
    update(bytes) {
      full.update(bytes);
      let start = 0;
      while (start < bytes.length) {
        const length = Math.min(blockSize - size % blockSize, bytes.length - start);
        part.update(bytes.subarray(start, start + length));
        start += length;
        size += length;
        if (size % blockSize === 0) {
          blocks.push(part.digest('hex'));
          part = createHash('sha256');
        }
      }
    },
    finish(name) {
      if (size % blockSize) blocks.push(part.digest('hex'));
      return { name, size, sha256: full.digest('hex'), blocks };
    },
  };
}

module.exports = { blockSize, fileDigest };
