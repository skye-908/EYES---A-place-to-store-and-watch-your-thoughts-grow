// Writes latest.json, which the Windows app reads to update itself (src-tauri/src/updates.rs).
//   node scripts/update-manifest.mjs <folder with the installers and their .sig files> <output folder>
// Takes the .sig files out (their content goes into latest.json). Without signatures (no
// update key yet) it writes nothing.
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const [dir, out] = process.argv.slice(2);
const fail = (message) => {
  console.error(`::error::${message}`);
  process.exit(1);
};
const files = readdirSync(dir, { recursive: true }).map((f) => join(dir, String(f)));
const sigs = files.filter((f) => /\.(exe|msi)\.sig$/.test(f));
if (!sigs.length) {
  console.log('No signed installers: this release has no in-app update.');
  process.exit(0);
}

/** The id of the key in a minisign public key or signature (both base64 of a small text file). */
const keyId = (text) => Buffer.from(Buffer.from(text, 'base64').toString('utf8').split('\n')[1] ?? '', 'base64').subarray(2, 10).toString('hex');
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const { pubkey } = JSON.parse(readFileSync('src-tauri/tauri.windows.conf.json', 'utf8')).plugins.updater;

const platforms = {};
for (const f of sigs) {
  const signature = readFileSync(f, 'utf8').trim();
  // Signed with another key, every installed app would refuse the update.
  if (keyId(signature).length !== 16 || keyId(signature) !== keyId(pubkey)) fail(`${basename(f)} is not signed with the key in tauri.windows.conf.json.`);
  // Only the file's name is used: the app fetches it from this release.
  const entry = { signature, url: `https://github.com/${encodeURIComponent(basename(f, '.sig'))}` };
  platforms[`windows-x86_64-${f.endsWith('.msi.sig') ? 'msi' : 'nsis'}`] = entry;
  if (f.endsWith('.exe.sig')) platforms['windows-x86_64'] = entry;
}
for (const f of sigs) rmSync(f);
writeFileSync(join(out, 'latest.json'), `${JSON.stringify({ version, pub_date: new Date().toISOString(), platforms }, null, 2)}\n`);
console.log(`latest.json: ${version}, ${Object.keys(platforms).join(', ')}`);
