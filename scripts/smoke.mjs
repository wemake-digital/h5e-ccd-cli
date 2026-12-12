// Smoke test cho SẢN PHẨM trong dist/ (không phải mã nguồn): giải nén zip vào thư mục tạm mới rồi chạy tệp .mjs (và .cmd trên Windows) đã đóng gói:
//   --version --json, --self-test, rồi giải mã thử đoạn TS và kiểm kết quả.
// Đoạn TS thử: các tệp đưa qua --sample (hoặc biến H5E_SMOKE_SAMPLES, ngăn cách bằng ';') là đoạn CCTV H5E thật (không nằm trong kho vì là nội dung của CCTV);
// khi có, kiểm tra: tự kiểm "ok", có NAL đã giải mã, 0 bất thường, và nếu có ffmpeg thì giải mã toàn bộ đầu ra với -xerror không lỗi.
// Không có đoạn thật thì dùng đoạn TS sinh bằng ffmpeg (không mã hóa) để kiểm đường đi stdio/tệp; không có cả ffmpeg thì chỉ kiểm hai lệnh đầu và báo rõ là bỏ qua bước giải mã.
// Dùng: node scripts/smoke.mjs [--zip dist/h5e-ccd-cli-1.0.0.zip] [--sample doan0.ts --sample doan1.ts]   (mã thoát 0 = đạt)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (k) => { const out = []; for (let i = 0; i < args.length; i++) if (args[i] === k) out.push(args[++i]); return out; };
const samples = [...opt('--sample'), ...(process.env.H5E_SMOKE_SAMPLES || '').split(';')].filter(Boolean);
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const zip = path.resolve(opt('--zip')[0] || path.join(ROOT, 'dist', `h5e-ccd-cli-${pkg.version}.zip`));
const tarExe = path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe');
const ffmpeg = process.env.FFMPEG || (spawnSync('ffmpeg', ['-version']).status === 0 ? 'ffmpeg' : null);

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`  ${ok ? 'OK  ' : 'LỖI'} ${name}${extra ? ' — ' + extra : ''}`); if (!ok) failed++; return ok; };
const run = (file, a, input) => (file.endsWith('.cmd') ? spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${file}" ${a.join(' ')}"`], { input, windowsVerbatimArguments: true, encoding: 'buffer', maxBuffer: 1 << 30 }) : spawnSync(process.execPath, [file, ...a], { input, encoding: 'buffer', maxBuffer: 1 << 30 }));

if (!fs.existsSync(zip)) { console.error(`Không thấy ${zip}. Chạy node scripts/build.mjs trước.`); process.exit(1); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'h5e-ccd-cli-smoke-'));
try {
  console.log(`Smoke test: ${path.basename(zip)}`);
  const x = spawnSync(tarExe, ['-xf', zip, '-C', work]);
  if (!check('giải nén zip vào thư mục tạm', x.status === 0, x.status ? String(x.stderr) : '')) throw new Error('không giải nén được');
  const top = fs.readdirSync(work).find((n) => fs.statSync(path.join(work, n)).isDirectory());
  const dir = path.join(work, top || '.');
  for (const f of ['h5e-ccd-cli.mjs', 'h5e-ccd-cli.cmd', 'LICENSE', 'README.md', 'NOTICE.md']) check(`có ${f} trong gói`, fs.existsSync(path.join(dir, f)));
  const mjs = path.join(dir, 'h5e-ccd-cli.mjs');
  check('gói không mang kèm tệp mã nguồn rời (src/, scripts/)', !fs.existsSync(path.join(dir, 'src')) && !fs.existsSync(path.join(dir, 'scripts')));

  const entries = [['.mjs', mjs], ...(process.platform === 'win32' ? [['.cmd', path.join(dir, 'h5e-ccd-cli.cmd')]] : [])];
  for (const [kind, file] of entries) {
    console.log(` Tệp ${kind}`);
    const v = run(file, ['--version', '--json']); let j = null; try { j = JSON.parse(v.stdout.toString().trim()); } catch { /* báo bên dưới */ }
    check('--version --json', v.status === 0 && j?.name === 'h5e-ccd-cli' && j.version === pkg.version && j.protocol === 1, v.stdout.toString().trim().slice(0, 120));
    const t = run(file, ['--self-test']); let tj = null; try { tj = JSON.parse(t.stdout.toString().trim()); } catch { /* báo bên dưới */ }
    check('--self-test', t.status === 0 && tj?.ok === true, t.stderr.toString().trim().slice(0, 120));
  }

  console.log(' Giải mã thử');
  let segs = samples.filter((s) => fs.existsSync(s));
  let real = segs.length > 0;
  if (samples.length && !real) check('đoạn thật được chỉ định tồn tại', false, samples.join(';'));
  if (!real && ffmpeg) {
    const g = path.join(work, 'synthetic.ts');
    const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '1', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '25', '-c:a', 'aac', '-f', 'mpegts', g]);
    if (r.status === 0) segs = [g];
  }
  if (!segs.length) console.log('  BỎ QUA không có đoạn TS để thử (đưa --sample hoặc cài ffmpeg)');
  else {
    console.log(`  dùng ${real ? `${segs.length} đoạn CCTV H5E thật` : 'đoạn TS sinh bằng ffmpeg (không mã hóa)'}`);
    const outFile = path.join(work, 'out.ts');
    const f = run(mjs, ['-o', outFile, ...segs]);
    const sum = /summary (\{.*\})/.exec(f.stderr.toString()); const s = sum ? JSON.parse(sum[1]) : null;
    check('chế độ tệp: mã thoát 0, có dòng summary, tự kiểm ok', f.status === 0 && s?.selfCheck === 'ok', f.status ? f.stderr.toString().trim().split('\n').pop() : '');
    const outBytes = fs.existsSync(outFile) ? fs.statSync(outFile).size : 0;
    check('đầu ra không rỗng', outBytes > 0, `${outBytes} B`);
    if (real) {
      check('có NAL được giải mã, 0 bất thường', (s?.detail?.decrypted ?? 0) > 0 && s.detail.anomalies === 0 && s.detail.invalidOut === 0, JSON.stringify(s?.detail));
    }
    // chế độ stdio phải cho đúng cùng byte với chế độ tệp
    const frames = Buffer.concat([...segs.flatMap((p) => { const b = fs.readFileSync(p); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); return [h, b]; }), Buffer.alloc(4)]);
    const st = run(mjs, ['--stdio', '-q'], frames);
    check('chế độ --stdio khớp từng byte với chế độ tệp', st.status === 0 && fs.existsSync(outFile) && st.stdout.equals(fs.readFileSync(outFile)));
    if (ffmpeg) {
      const d = spawnSync(ffmpeg, ['-v', 'error', '-xerror', '-i', outFile, '-f', 'null', '-']);
      check('ffmpeg giải mã toàn bộ đầu ra (-xerror) không lỗi', d.status === 0, d.status ? String(d.stderr).slice(0, 160) : '');
    } else console.log('  BỎ QUA kiểm giải mã bằng ffmpeg (không có ffmpeg)');
    // đầu vào hỏng phải bị từ chối bằng mã 4 chứ không tạo đầu ra giả
    const junk = path.join(work, 'junk.bin'); fs.writeFileSync(junk, Buffer.alloc(1000, 7));
    check('đầu vào rác bị từ chối (mã 4)', run(mjs, ['-o', path.join(work, 'x.ts'), junk]).status === 4);
  }
} catch (e) { if (e.message !== 'không giải nén được') { console.error(e); failed++; } else failed++; }
finally { fs.rmSync(work, { recursive: true, force: true }); }
console.log(failed ? `Smoke test KHÔNG đạt (${failed} lỗi)` : 'Smoke test đạt');
process.exit(failed ? 1 : 0);
