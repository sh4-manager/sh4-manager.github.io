import { setTimeout as wait } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';
import { verifyDeployment } from './source/scripts/verify-pages.mjs';

const [revision, version, config] = process.argv.slice(2);
const base = new URL('https://sh4-manager.github.io/');
const deadline = Date.now() + 150_000;
for (let attempt = 1; ; attempt++) {
  const nonce = (process.env.GITHUB_RUN_ID ?? Date.now()) + '-' + attempt;
  async function get(path) {
    const url = new URL(path, base);
    url.searchParams.set('check', nonce);
    const response = await fetch(url, {redirect:'error', cache:'no-store',
      signal:AbortSignal.timeout(15000), headers:{'Cache-Control':'no-cache'}});
    if (!response.ok) throw Error(path + ' returned HTTP ' + response.status);
    return response;
  }
  try {
    const assets = await verifyDeployment({base,revision,channel:'production',version,nonce});
    const [manifest, deployedConfig, release, worker] = await Promise.all([
      get('manifest.webmanifest').then(response => response.json()),
      get('deployment.txt').then(response => response.text()),
      get('release.js?v=v' + version).then(response => response.text()),
      get('sw.js').then(response => response.text())
    ]);
    if (deployedConfig.trim() !== config) throw Error('The deployment configuration revision does not match.');
    if (new URL(manifest.start_url, base).href !== new URL('index.html', base).href ||
        new URL(manifest.scope, base).href !== base.href || manifest.display !== 'standalone') {
      throw Error('The PWA does not launch in the root scope.');
    }
    const sandbox = {location:new URL('sw.js', base)};
    runInNewContext(release, sandbox);
    if (!sandbox.SH4Release?.allowed || !worker.includes('self.registration.scope')) {
      throw Error('The production Service Worker is not configured for this site.');
    }
    for (const size of [192, 512]) {
      const icon = manifest.icons.find(item => item.sizes === `${size}x${size}` && item.type === 'image/png');
      if (!icon) throw Error('The PWA icon is missing: ' + size);
      const image = new DataView(await (await get(icon.src)).arrayBuffer());
      if (image.getUint32(0) !== 0x89504e47 || image.getUint32(16) !== size || image.getUint32(20) !== size) {
        throw Error('Incorrect PWA icon dimensions: ' + size);
      }
    }
    console.log(`Verified production ${version}, source ${revision}, config ${config}, ${assets} linked assets and the root PWA.`);
    break;
  } catch (error) {
    console.warn(`Pages check ${attempt}: ${error.message}`);
    if (Date.now() >= deadline) throw error;
    await wait(5000);
  }
}
