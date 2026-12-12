# h5e-ccd-cli

Công cụ dòng lệnh giải mã luồng **CCTV `hls_h5e`** (720p trở lên của nhiều video trên tv.cctv.com). Nhận các đoạn `.ts` đã tải (mã hóa), trả ra một luồng MPEG-TS đã giải mã, đã ghép sẵn (bỏ PAT/PMT lặp, chuẩn hóa continuity counter) để đóng MP4 bằng `ffmpeg -c copy`.

Bộ giải mã là mã của [cocang/cctv-downloader](https://github.com/cocang/cctv-downloader) (GPL-3.0, nguyên văn), xem [NOTICE.md](NOTICE.md). Giấy phép của cả dự án: **GNU GPL v3** ([LICENSE](LICENSE)).

*English: a small CLI around cocang/cctv-downloader's pure-JS H5E decryptor. Reads encrypted CCTV HLS segments, writes one decrypted MPEG-TS stream. Streams over stdin/stdout, clear exit codes, progress on stderr. GPL-3.0.*

## Cài đặt

Cần Node.js 18 trở lên (Wemake Video Downloader Desktop đã có sẵn Node và tự dùng nó để chạy tệp `.mjs`).

- **Bản dựng sẵn:** tải gói `h5e-ccd-cli-<phiên bản>.zip` ở trang Releases của kho này, giải nén, được `h5e-ccd-cli.mjs` (một tệp duy nhất) và `h5e-ccd-cli.cmd`.
- **Từ mã nguồn:** `node src/cli.mjs --help`. Tạo gói: `node scripts/build.mjs`.

## Dùng

```text
h5e-ccd-cli --version [--json]
h5e-ccd-cli --self-test
h5e-ccd-cli [-q] -o RA.ts  doan0.ts doan1.ts doan2.ts …
h5e-ccd-cli [-q] --stdio
```

- **Chế độ tệp:** các đoạn phải theo đúng thứ tự phát. `-o -` ghi ra stdout.
- **Chế độ `--stdio`** (cho chương trình khác gọi qua tiến trình con): stdin là chuỗi khung `[uint32 little-endian: độ dài][dữ liệu một đoạn TS]`, kết thúc bằng khung độ dài `0` (hoặc đóng stdin). stdout là luồng TS đã giải mã, nối theo thứ tự; đầu ra trễ một đoạn (một khung hình có thể kéo qua ranh giới đoạn) và phần cuối ra khi kết thúc. Nên đọc stdout liên tục để không nghẽn ống.
- **stderr:** mỗi dòng bắt đầu bằng `h5e-ccd-cli:`; `-q` tắt log tiến trình (lỗi vẫn in). Dòng cuối khi thành công là `h5e-ccd-cli: summary {json}` (số đoạn, số byte, kết quả tự kiểm).
- **Mã thoát:**

| Mã | Ý nghĩa |
| --- | --- |
| 0 | Thành công |
| 1 | Lỗi nội bộ |
| 2 | Sai tham số |
| 3 | CCTV có vẻ đã đổi cách mã hóa (tự kiểm báo "format"), không nên tin kết quả |
| 4 | Dữ liệu vào không phải đoạn MPEG-TS hợp lệ, hoặc khung stdin bị cụt |
| 5 | Lỗi đọc/ghi tệp |

Ví dụ đóng MP4 sau khi giải mã:

```text
h5e-ccd-cli -o ra.ts doan0.ts doan1.ts doan2.ts
ffmpeg -i ra.ts -c copy -movflags +faststart ra.mp4
```

## Kiểm thử và build

```text
node --test test/cli.test.mjs      # một số test cần ffmpeg (đặt biến FFMPEG hoặc có ffmpeg trong PATH), thiếu thì bỏ qua
node scripts/build.mjs # tạo dist/h5e-ccd-cli-<ver>.zip (một tệp .mjs + .cmd + LICENSE + README + NOTICE), rồi TỰ giải nén zip vào thư mục tạm và smoke test:
                       #   --version --json, --self-test (cả .mjs và .cmd), giải mã thử một đoạn TS (thật nếu có --sample/H5E_SMOKE_SAMPLES, không thì đoạn ffmpeg sinh), so chế độ tệp với --stdio, ffmpeg -xerror. Lỗi smoke = build thất bại. Bỏ qua: --no-smoke
node scripts/build.mjs --verify   # chỉ kiểm SHA-256 của hai tệp vendor
node scripts/build.mjs --sample doan0.ts --sample doan1.ts   # dựng rồi smoke test bằng đoạn CCTV H5E thật của bạn
node scripts/smoke.mjs            # chỉ chạy lại smoke test trên dist/*.zip
```

## Lưu ý

Chỉ dùng cho nội dung bạn có quyền sử dụng. CCTV có thể đổi mã hóa bất cứ lúc nào; dự án không đảm bảo hoạt động lâu dài và không liên kết với CCTV.
