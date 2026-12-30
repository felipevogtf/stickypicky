// Writes the notices of everything the installer ships. Run after `npm run build`, and again when dependencies change.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const cargo = (...args) =>
  execFileSync('cargo', args, { cwd: 'src-tauri', encoding: 'utf8', maxBuffer: 1 << 28 });
const target = 'x86_64-pc-windows-msvc';
const shipped = new Set(
  cargo('tree', '-e', 'normal', '--target', target, '--prefix', 'none', '--format', '{p}')
    .split('\n')
    .map((line) => line.trim().split(' ').slice(0, 2).join(' '))
    .filter(Boolean),
);
const { packages } = JSON.parse(
  cargo('metadata', '--format-version', '1', '--filter-platform', target),
);

const texts = new Map();
const without = [];
for (const { name, version, license, repository, source, manifest_path } of packages) {
  if (!source || !shipped.has(`${name} v${version}`)) continue;
  const label = `${name} ${version} (${license ?? 'see repository'})`;
  const folder = dirname(manifest_path);
  const files = readdirSync(folder, { withFileTypes: true }).filter(
    (entry) => entry.isFile() && /^(licen[cs]e|copying|notice|unlicense)/i.test(entry.name),
  );
  if (!files.length) without.push(`${label} ${repository ?? ''}`);
  for (const file of files) {
    const text = readFileSync(join(folder, file.name), 'utf8').replace(/\r\n/g, '\n').trim();
    texts.set(text, [...(texts.get(text) ?? []), label]);
  }
}
if (!texts.size) throw new Error('no licenses found');

const line = '-'.repeat(80);
const panel = readFileSync('dist/stickypicky/3rdpartylicenses.txt', 'utf8').replace(/\r\n/g, '\n');
const output = [
  'StickyPicky includes the following third-party software.',
  ...[...texts].map(([text, names]) => `${line}\n${[...new Set(names)].join('\n')}\n\n${text}`),
  `${line}\nPublished without a license file; the license is the one they declare:\n\n${without.join('\n')}`,
  `${line}\nU2NetP model (u2netp.onnx), by Xuebin Qin and others: https://github.com/xuebinqin/U-2-Net\n\nApache License 2.0. Its text is included above, with the crates that share it.`,
  `${line}\nPanel\n\n${panel.trim()}`,
].join('\n\n');
writeFileSync('src-tauri/THIRD_PARTY_LICENSES.txt', `${output}\n`);
console.log(`${shipped.size} crates, ${texts.size} texts, ${without.length} without a file`);
