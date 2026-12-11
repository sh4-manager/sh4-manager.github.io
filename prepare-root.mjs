import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const [site] = process.argv.slice(2);
const releasePath = join(site, 'release.js');
const release = await readFile(releasePath, 'utf8');
const sourceGate = / const publicOrigin=[^\n]+;\n const publicPath=[^\n]+;\n const allowed=[^\n]+;/;
if (!sourceGate.test(release) || !release.includes('"channel":"production"')) {
  throw Error('Expected the source site to have stamped production metadata and its Pages gate.');
}
const published = release.replace(sourceGate,
  " const allowed=root.location?.origin==='https://sh4-manager.github.io'||" +
  "['localhost','127.0.0.1','[::1]'].includes(root.location?.hostname);");
for (const [url, allowed] of [
  ['https://sh4-manager.github.io/', true],
  ['https://sh4-manager.github.io/sw.js', true],
  ['https://iscishda0107-creator.github.io/sh4-manager-dev/', false],
  ['http://localhost:3000/', true]
]) {
  const sandbox = {location:new URL(url)};
  runInNewContext(published, sandbox);
  if (sandbox.SH4Release?.allowed !== allowed || sandbox.SH4Release.channel !== 'production') {
    throw Error('The production gate did not validate ' + url);
  }
}
await writeFile(releasePath, published);

const manifestPath = join(site, 'manifest.webmanifest');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
if (manifest.scope !== './' || manifest.start_url !== './index.html') {
  throw Error('Expected the relative scope and launch URL in the source manifest.');
}
for (const size of [192, 512]) {
  const file = `icon-${size}.png`;
  await copyFile(new URL('assets/' + file, import.meta.url), join(site, file));
  manifest.icons.push({src:file, sizes:`${size}x${size}`, type:'image/png', purpose:'any'});
}
await writeFile(manifestPath, JSON.stringify(manifest) + '\n');
const indexPath = join(site, 'index.html');
const index = await readFile(indexPath, 'utf8');
const manifestLink = '<link rel="manifest" href="manifest.webmanifest">';
if (!index.includes(manifestLink)) throw Error('The production manifest link is missing.');
await writeFile(indexPath, index.replace(manifestLink, manifestLink +
  '<link rel="apple-touch-icon" sizes="192x192" href="icon-192.png">'));
