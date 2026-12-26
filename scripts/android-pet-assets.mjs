// The files the 桌寵's page (pet.html) needs, from dist/ into the Android project: its panel
// opens without the rest of the app (scripts/EyesPet.kt). Runs after each web build, and does
// nothing where there is no Android project.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const app = resolve('src-tauri/gen/android/app');
if (!existsSync(app)) process.exit(0);
const dist = resolve('dist');
const out = join(app, 'src/eyes/assets/eyes');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'assets'), { recursive: true });

// The page, what it imports from the start (what the app loads later on is not used here),
// and the pictures.
const html = readFileSync(join(dist, 'pet.html'), 'utf8');
writeFileSync(join(out, 'pet.html'), html);
const need = [...html.matchAll(/assets\/([\w.-]+)/g)].map((m) => m[1]);
const have = new Set();
while (need.length) {
  const name = need.pop();
  if (have.has(name)) continue;
  have.add(name);
  const text = readFileSync(join(dist, 'assets', name), 'utf8');
  if (name.endsWith('.js')) {
    need.push(...[...text.matchAll(/(?:^|[;}\s])(?:import|export)\s*(?:[^;()'"]*?from\s*)?["']\.\/([\w.-]+\.js)["']/g)].map((m) => m[1]));
    writeFileSync(join(out, 'assets', name), text);
  } else if (name.endsWith('.css')) {
    // The font once: its bold is thickened from the same letters (saves 5 MB).
    const css = text.replace(/@font-face\s*\{[^}]*\}/g, (f) => (/lxgw/i.test(f) && /font-weight:\s*700/.test(f) ? '' : f));
    writeFileSync(join(out, 'assets', name), css);
    for (const m of css.matchAll(/url\(["']?(?:\.\/|\/assets\/)?([\w.-]+\.(?:woff2|webp|png|svg))/g)) if (existsSync(join(dist, 'assets', m[1]))) cpSync(join(dist, 'assets', m[1]), join(out, 'assets', m[1]));
  }
}
for (const name of readdirSync(join(dist, 'assets'))) if (/\.(webp|png|svg)$/.test(name) || /^emoji-.*\.js$/.test(name)) cpSync(join(dist, 'assets', name), join(out, 'assets', name));
for (const name of ['boot-lang.js', 'pixymoji', 'notopx']) cpSync(join(dist, name), join(out, name), { recursive: true });

const size = (dir) => readdirSync(dir).reduce((n, f) => n + (statSync(join(dir, f)).isDirectory() ? size(join(dir, f)) : statSync(join(dir, f)).size), 0);
console.log(`桌寵's page: ${[...have].join(', ')}; ${(size(out) / 1e6).toFixed(1)} MB in all.`);
