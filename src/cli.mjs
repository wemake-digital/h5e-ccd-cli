#!/usr/bin/env node
// h5e-ccd-cli: giải mã luồng CCTV hls_h5e từ dòng lệnh.
// Bộ giải mã (src/vendor/*.js) là mã của cocang/cctv-downloader, GPL-3.0, giữ nguyên văn. Xem NOTICE.md và LICENSE.
//
// Cách dùng:
//   h5e-ccd-cli --version [--json]          in phiên bản (--json: một dòng JSON)
//   h5e-ccd-cli --self-test                 kiểm tra nội bộ (nạp mã, thử TEA), in JSON, không cần dữ liệu CCTV
//   h5e-ccd-cli [-q] -o RA.ts V1.ts V2.ts…  giải mã các đoạn theo thứ tự, ghi luồng TS đã ghép ra RA.ts (hoặc "-" = stdout)
//   h5e-ccd-cli [-q] --stdio                đọc từ stdin các khung [uint32 LE độ dài][dữ liệu đoạn TS], khung độ dài 0 hoặc hết stdin = kết thúc;
//                                           ghi luồng TS đã giải mã ra stdout theo thứ tự (đầu ra trễ một đoạn, phần cuối ra khi kết thúc)
// Nhật ký tiến trình và lỗi ghi ra stderr, mỗi dòng bắt đầu bằng "h5e-ccd-cli:"; dòng cuối là "h5e-ccd-cli: summary {json}".
// Mã thoát: 0 thành công; 1 lỗi nội bộ; 2 sai tham số; 3 CCTV có vẻ đã đổi cách mã hóa (tự kiểm báo "format");
//           4 dữ liệu vào không phải đoạn MPEG-TS hợp lệ / khung bị cụt; 5 lỗi đọc ghi tệp.
import fs from 'node:fs';
import path from 'node:path';

const EMBED = null; // __EMBED__ (scripts/build.mjs thay bằng mã nhúng để xuất một tệp duy nhất)
export const VERSION = '1.0.0';
export const ENGINE = { source: 'cocang/cctv-downloader', commit: 'ca93fbd42810de55de7d91e84d8c678559314250', license: 'GPL-3.0' };
export const EXIT = { OK: 0, INTERNAL: 1, USAGE: 2, FORMAT: 3, INPUT: 4, IO: 5 };

const log = (quiet, msg) => { if (!quiet) process.stderr.write(`h5e-ccd-cli: ${msg}\n`); };
class CliError extends Error { constructor(code, msg) { super(msg); this.exitCode = code; } }

/** Nạp hai tệp IIFE của bộ giải mã vào một đối tượng riêng (không làm bẩn globalThis). */
export function loadEngine() {
  const space = {};
  for (const f of ['h5e-decrypt.js', 'ts-pipeline.js']) {
    const src = EMBED ? EMBED[f] : fs.readFileSync(new URL(`./vendor/${f}`, import.meta.url), 'utf8');
    new Function('self', src)(space);
  }
  return space;
}

function selfTest() {
  const m = loadEngine();
  if (!m.H5eCrypto?.H5eSession || !m.TsPipeline?.TsH5ePipeline) throw new CliError(EXIT.INTERNAL, 'bộ giải mã không nạp được');
  // TEA-16 vòng: mã hóa ở đây, giải mã bằng hàm của bộ giải mã, phải trở lại nguyên bản
  const DELTA = 0x9e3779b9, key = Uint8Array.from({ length: 16 }, (_, i) => (i * 37 + 11) & 255);
  const rd = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  let v0 = 0x01234567, v1 = 0x89abcdef, sum = 0;
  const k = [0, 4, 8, 12].map((o) => rd(key, o));
  for (let i = 0; i < 16; i++) {
    sum = (sum + DELTA) >>> 0;
    v0 = (v0 + ((((v1 << 4) + k[0]) | 0) ^ ((v1 + sum) | 0) ^ (((v1 >>> 5) + k[1]) | 0))) >>> 0;
    v1 = (v1 + ((((v0 << 4) + k[2]) | 0) ^ ((v0 + sum) | 0) ^ (((v0 >>> 5) + k[3]) | 0))) >>> 0;
  }
  const blk = new Uint8Array(8); new DataView(blk.buffer).setUint32(0, v0, true); new DataView(blk.buffer).setUint32(4, v1, true);
  m.H5eCrypto.teaDecrypt(blk, key);
  const dv = new DataView(blk.buffer);
  if (dv.getUint32(0, true) !== 0x01234567 || dv.getUint32(4, true) !== 0x89abcdef) throw new CliError(EXIT.INTERNAL, 'kiểm TEA không khớp');
  return { ok: true, version: VERSION, engine: ENGINE, protocol: 1, checks: ['load', 'tea-roundtrip'] };
}

/** Một đường ống giải mã liên tục cho cả tập (PES hình có thể kéo qua ranh giới đoạn). */
function makeDecryptor() {
  const m = loadEngine();
  const pipe = new m.TsPipeline.TsH5ePipeline({ decrypt: true });
  const need = (buf) => { if (!buf || buf.length < 188 || buf[0] !== 0x47) throw new CliError(EXIT.INPUT, 'đoạn không phải MPEG-TS (không bắt đầu bằng 0x47 hoặc quá ngắn)'); };
  const verdict = () => {
    const sc = pipe.selfCheck();
    if (sc.level === 'format') throw new CliError(EXIT.FORMAT, `${sc.message} ${JSON.stringify(sc.detail)}`);
    return sc;
  };
  return {
    push(buf) { need(buf); const out = Buffer.from(pipe.push(new Uint8Array(buf))); verdict(); return out; },
    end() { const out = Buffer.from(pipe.end()); return { out, check: verdict() }; },
    stats: () => pipe.stats,
  };
}

const writeAll = (stream, buf) => new Promise((res, rej) => { if (!buf.length) return res(); stream.write(buf, (e) => (e ? rej(new CliError(EXIT.IO, `ghi đầu ra lỗi: ${e.message}`)) : res())); });

async function runFiles({ inputs, output, quiet }) {
  const d = makeDecryptor();
  let out;
  try { out = output === '-' ? process.stdout : fs.createWriteStream(output); } catch (e) { throw new CliError(EXIT.IO, `không mở được ${output}: ${e.message}`); }
  if (out !== process.stdout) await new Promise((res, rej) => out.once('open', res).once('error', (e) => rej(new CliError(EXIT.IO, `không mở được ${output}: ${e.message}`))));
  let bytesIn = 0, bytesOut = 0;
  for (const [i, f] of inputs.entries()) {
    let buf; try { buf = fs.readFileSync(f); } catch (e) { throw new CliError(EXIT.IO, `không đọc được ${f}: ${e.message}`); }
    bytesIn += buf.length; const o = d.push(buf); bytesOut += o.length; await writeAll(out, o);
    log(quiet, `đoạn ${i + 1}/${inputs.length} ${path.basename(f)} (${buf.length} B)`);
  }
  const { out: tail, check } = d.end(); bytesOut += tail.length; await writeAll(out, tail);
  if (out !== process.stdout) await new Promise((res) => out.end(res));
  return { segments: inputs.length, bytesIn, bytesOut, selfCheck: check.level, detail: check.detail };
}

async function runStdio({ quiet }) {
  const d = makeDecryptor();
  let acc = Buffer.alloc(0), n = 0, bytesIn = 0, bytesOut = 0, done = false;
  const queue = []; let wake = null, ended = false;
  process.stdin.on('data', (c) => { queue.push(c); wake?.(); });
  process.stdin.on('end', () => { ended = true; wake?.(); });
  process.stdin.on('error', () => { ended = true; wake?.(); });
  while (!done) {
    while (queue.length) acc = Buffer.concat([acc, queue.shift()]);
    let progressed = true;
    while (progressed && !done) {
      progressed = false;
      if (acc.length >= 4) {
        const len = acc.readUInt32LE(0);
        if (len === 0) { done = true; break; }
        if (len > 256 * 1024 * 1024) throw new CliError(EXIT.INPUT, `khung quá lớn (${len} B)`);
        if (acc.length >= 4 + len) {
          const seg = acc.subarray(4, 4 + len); acc = acc.subarray(4 + len);
          bytesIn += len; const o = d.push(Buffer.from(seg)); bytesOut += o.length; await writeAll(process.stdout, o); n++;
          log(quiet, `đoạn ${n} (${len} B) → ${o.length} B`);
          progressed = true;
        }
      }
    }
    if (done) break;
    if (ended) { if (acc.length) throw new CliError(EXIT.INPUT, 'stdin kết thúc giữa một khung (dữ liệu bị cụt)'); break; }
    await new Promise((r) => { wake = r; if (queue.length || ended) r(); });
  }
  const { out: tail, check } = d.end(); bytesOut += tail.length; await writeAll(process.stdout, tail);
  return { segments: n, bytesIn, bytesOut, selfCheck: check.level, detail: check.detail };
}

export async function main(argv) {
  let quiet = false, json = false, mode = null, output = null; const inputs = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-q' || a === '--quiet') quiet = true;
    else if (a === '--json') json = true;
    else if (a === '--version') mode = 'version';
    else if (a === '--self-test') mode = 'self-test';
    else if (a === '--stdio') mode = 'stdio';
    else if (a === '-o' || a === '--output') { output = argv[++i]; if (!output) throw new CliError(EXIT.USAGE, 'thiếu giá trị sau -o'); }
    else if (a === '-h' || a === '--help') mode = 'help';
    else if (a.startsWith('-') && a !== '-') throw new CliError(EXIT.USAGE, `tham số không hợp lệ: ${a}`);
    else inputs.push(a);
  }
  if (mode === 'help') { process.stdout.write(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n') + '\n'); return; }
  if (mode === 'version') { process.stdout.write(json ? JSON.stringify({ name: 'h5e-ccd-cli', version: VERSION, engine: ENGINE, protocol: 1 }) + '\n' : `h5e-ccd-cli ${VERSION} (bộ giải mã ${ENGINE.source} ${ENGINE.commit.slice(0, 7)}, ${ENGINE.license})\n`); return; }
  if (mode === 'self-test') { process.stdout.write(JSON.stringify(selfTest()) + '\n'); return; }
  let summary;
  if (mode === 'stdio') { if (inputs.length || output) throw new CliError(EXIT.USAGE, '--stdio không nhận tệp vào/ra'); summary = await runStdio({ quiet }); }
  else { if (!output || !inputs.length) throw new CliError(EXIT.USAGE, 'cần -o RA.ts và ít nhất một đoạn vào (xem --help)'); summary = await runFiles({ inputs, output, quiet }); }
  process.stderr.write(`h5e-ccd-cli: summary ${JSON.stringify(summary)}\n`);
}

import { pathToFileURL } from 'node:url';
if ((process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) || process.env.H5E_CCD_CLI_RUN === '1') {
  main(process.argv.slice(2)).then(() => { process.exitCode ??= 0; }, (e) => {
    const code = e instanceof CliError ? e.exitCode : EXIT.INTERNAL;
    process.stderr.write(`h5e-ccd-cli: ERROR ${e.message}\n`); process.exitCode = code;
  });
}
