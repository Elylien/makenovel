'use strict';
// Author projects and player deliveries can contain ASAR files as opaque attachments.
module.exports = process.versions.electron ? require('original-fs') : require('node:fs');
