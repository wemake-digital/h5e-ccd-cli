// Dựng gói chạy riêng: dist/h5e-ccd-cli-<ver>/ (một tệp .mjs nhúng bộ giải mã, .cmd, LICENSE, README, NOTICE) và .zip.
// --verify: chỉ kiểm SHA-256 hai tệp vendor so với bản gốc (commit ghi trong NOTICE.md).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const SHA = { 'h5e-decrypt.js': 'd85f73bab6cfba1fa75d5e9c', 'ts-pipeline.js': '0b8fe2fa74aa871334e2ae61' };   // tiền tố SHA-256 (24 hex) của bản gốc commit ca93fbd
const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
let bad = 0;
for (const [f, prefix] of Object.entries(SHA)) {
  const h = sha(path.join(ROOT, 'src', 'vendor', f)); const ok = h.startsWith(prefix);
  console.log(`${ok ? 'OK ' : 'LỆCH'} ${f} ${h.slice(0, 24)}…`); if (!ok) bad++;
}
if (bad) { console.error('Tệp vendor không còn nguyên văn so với bản gốc.'); process.exit(1); }
if (process.argv.includes('--verify')) process.exit(0);

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const out = path.join(ROOT, 'dist', `h5e-ccd-cli-${pkg.version}`);
fs.rmSync(path.join(ROOT, 'dist'), { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
const embed = Object.fromEntries(Object.keys(SHA).map((f) => [f, fs.readFileSync(path.join(ROOT, 'src', 'vendor', f), 'utf8')]));
let cli = fs.readFileSync(path.join(ROOT, 'src', 'cli.mjs'), 'utf8').replace(/^#!.*\n/, '');
const marker = /^const EMBED = null;.*$/m;
if (!marker.test(cli)) throw new Error('không thấy dòng "const EMBED = null;" trong cli.mjs');
cli = '#!/usr/bin/env node\n' + cli.replace(marker, () => `const EMBED = ${JSON.stringify(embed)};`);
fs.writeFileSync(path.join(out, 'h5e-ccd-cli.mjs'), cli);
fs.writeFileSync(path.join(out, 'h5e-ccd-cli.cmd'), '@echo off\r\nnode "%~dp0h5e-ccd-cli.mjs" %*\r\n');
for (const f of ['LICENSE', 'README.md', 'NOTICE.md']) fs.copyFileSync(path.join(ROOT, f), path.join(out, f));
const zip = path.join(ROOT, 'dist', `h5e-ccd-cli-${pkg.version}.zip`);
const r = spawnSync(path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', path.dirname(out), path.basename(out)]);
if (r.status !== 0) throw new Error('tar lỗi: ' + r.stderr);
console.log(`Đã dựng ${out}\n${zip} (${fs.statSync(zip).size} B) sha256 ${sha(zip)}`);
// Smoke test sản phẩm vừa dựng (giải nén zip rồi chạy thật). --no-smoke để bỏ qua; đoạn H5E thật: --sample a.ts --sample b.ts hoặc H5E_SMOKE_SAMPLES.
if (!process.argv.includes('--no-smoke')) {
  const passthru = process.argv.slice(2).flatMap((x, i, a) => (x === '--sample' ? ['--sample', a[i + 1]] : []));
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, 'smoke.mjs'), '--zip', zip, ...passthru], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('Build bị coi là KHÔNG đạt vì smoke test lỗi.'); process.exit(1); }
}
