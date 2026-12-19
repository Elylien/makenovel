import { writeFile } from 'node:fs/promises';
import { buildCheckPage } from '../../desktop/release-check.cjs';

const [product, version, page, ...paths] = process.argv.slice(2);
if (!product || !version || !page || !paths.length) throw new Error('Expected product, version, output page and delivery files.');
const { html, files, recheck } = await buildCheckPage(product, version, paths.map(location => ({ location })));
await recheck();
await writeFile(page, html, { flag: 'wx' });
process.stdout.write(JSON.stringify(files.map(({ name, sha256 }) => ({ name, sha256 }))));
