// Kiểm thử h5e-ccd-cli. Phần dùng dữ liệu video cần ffmpeg (biến FFMPEG hoặc PATH), thiếu thì bỏ qua.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const CLI = path.resolve(import.meta.dirname, '..', 'src', 'cli.mjs');
const run = (args, input) => spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'buffer' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'h5e-ccd-cli-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const ffmpeg = process.env.FFMPEG || (spawnSync('ffmpeg', ['-version']).status === 0 ? 'ffmpeg' : null);
const frame = (b) => { const h = Buffer.alloc(4); h.writeUInt32LE(b.length); return Buffer.concat([h, b]); };

test('--version và --version --json', () => {
  assert.match(run(['--version']).stdout.toString(), /^h5e-ccd-cli 1\.0\.0 /);
  const j = JSON.parse(run(['--version', '--json']).stdout.toString());
  assert.equal(j.name, 'h5e-ccd-cli'); assert.equal(j.protocol, 1); assert.match(j.engine.license, /GPL/);
});
test('--self-test: bộ giải mã nạp được, TEA khứ hồi đúng', () => {
  const r = run(['--self-test']); assert.equal(r.status, 0);
  const j = JSON.parse(r.stdout.toString()); assert.equal(j.ok, true); assert.deepEqual(j.checks, ['load', 'tea-roundtrip']);
});
test('sai tham số: mã 2', () => {
  assert.equal(run([]).status, 2); assert.equal(run(['--khong-co']).status, 2); assert.equal(run(['-o']).status, 2); assert.equal(run(['--stdio', 'a.ts']).status, 2);
});
test('đầu vào không phải TS: mã 4; thiếu tệp: mã 5', () => {
  const junk = path.join(tmp, 'junk.bin'); fs.writeFileSync(junk, Buffer.alloc(1000, 7));
  const r = run(['-o', path.join(tmp, 'o.ts'), junk]); assert.equal(r.status, 4); assert.match(r.stderr.toString(), /^h5e-ccd-cli: ERROR /m);
  assert.equal(run(['-o', path.join(tmp, 'o.ts'), path.join(tmp, 'khong-co.ts')]).status, 5);
});
test('stdio: khung bị cụt giữa chừng thì mã 4; khung rác thì mã 4', () => {
  assert.equal(run(['--stdio', '-q'], Buffer.concat([Buffer.from([100, 0, 0, 0]), Buffer.alloc(10, 0x47)])).status, 4);
  assert.equal(run(['--stdio', '-q'], Buffer.concat([frame(Buffer.alloc(500, 1)), Buffer.alloc(4)])).status, 4);
});
test('stdio: không có đoạn nào thì kết thúc sạch (mã 0, đầu ra rỗng)', () => {
  const r = run(['--stdio', '-q'], Buffer.alloc(4)); assert.equal(r.status, 0); assert.equal(r.stdout.length, 0);
});

const gen = (secs, out) => spawnSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=320x180:rate=25`, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', String(secs), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '25', '-c:a', 'aac', '-f', 'mpegts', out]);
test('luồng KHÔNG mã hóa ngắn (≤ 50 lát) đi qua được: mã 0, chế độ tệp và stdio cho cùng kết quả', { skip: !ffmpeg }, async () => {
  const f = path.join(tmp, 'a.ts'); assert.equal(gen(1, f).status, 0);
  const o1 = path.join(tmp, 'o1.ts'); const r1 = run(['-q', '-o', o1, f]); assert.equal(r1.status, 0, r1.stderr.toString());
  const r2 = run(['--stdio', '-q'], Buffer.concat([frame(fs.readFileSync(f)), Buffer.alloc(4)])); assert.equal(r2.status, 0);
  assert.ok(fs.statSync(o1).size > 0); assert.ok(r2.stdout.equals(fs.readFileSync(o1)));
  assert.match(r1.stderr.toString(), /summary \{.*"selfCheck":"ok"/);
});
test('luồng không mã hóa dài (> 50 lát, không có dấu mã hóa): tự kiểm báo "format", mã 3', { skip: !ffmpeg }, () => {
  const f = path.join(tmp, 'b.ts'); assert.equal(gen(4, f).status, 0);
  const r = run(['-q', '-o', path.join(tmp, 'o2.ts'), f]); assert.equal(r.status, 3); assert.match(r.stderr.toString(), /ERROR .*đổi|ERROR .*加密/s);
});
test('stdio: ghi nhận từng khung qua tiến trình con và đọc stdout liên tục', { skip: !ffmpeg }, async () => {
  const f = path.join(tmp, 'c.ts'); assert.equal(gen(1, f).status, 0);
  const p = spawn(process.execPath, [CLI, '--stdio', '-q'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const out = []; p.stdout.on('data', (c) => out.push(c));
  const b = fs.readFileSync(f); p.stdin.write(frame(b)); p.stdin.write(frame(b)); p.stdin.end(Buffer.alloc(4));
  const code = await new Promise((r) => p.on('close', r)); assert.equal(code, 0); assert.ok(Buffer.concat(out).length > b.length);
});
