# NOTICE — nguồn gốc và bản quyền

**h5e-ccd-cli** là vỏ dòng lệnh quanh bộ giải mã luồng CCTV `hls_h5e` của người khác. Toàn bộ dự án được phát hành theo **GNU GPL v3** (tệp `LICENSE`).

| Thành phần | Nguồn | Giấy phép |
| --- | --- | --- |
| `src/vendor/h5e-decrypt.js`, `src/vendor/ts-pipeline.js` | **cocang/cctv-downloader** (https://github.com/cocang/cctv-downloader), commit `ca93fbd42810de55de7d91e84d8c678559314250` (2026-10-21), `extension/src/core/h5e-decrypt.js` và `extension/src/core/ts-pipeline.js`. **Sao chép nguyên văn, không sửa** (SHA-256: `d85f73ba…5e9c` và `0b8fe2fa…4ba2`, xem `scripts/build.mjs --verify`). | GPL-3.0 |
| Thuật toán giải mã H5E | Tác giả gốc: **letr007/CCTVVideoDownloader** (https://github.com/letr007/CCTVVideoDownloader), `src/core/src/crypto/cctv_h5e_decrypt.hpp`. cocang viết lại bằng JS thuần và sửa một số lỗi biên. | GPL-3.0 |
| `src/cli.mjs`, `scripts/`, `test/` | Vỏ dòng lệnh, đóng gói và kiểm thử của dự án này. | GPL-3.0 (cùng giấy phép để tương thích) |

Mọi thông tin bản quyền, ghi chú và ghi công của tác giả gốc được giữ nguyên trong các tệp `src/vendor/` và trong tệp này. Không có bảo đảm nào đi kèm.

## Lưu ý sử dụng

- Công cụ chỉ xử lý dữ liệu bạn đã tải về hợp lệ. Nội dung CCTV thuộc quyền của CCTV và các chủ sở hữu liên quan; bạn tự chịu trách nhiệm về quyền sử dụng.
- Cách mã hóa của CCTV có thể đổi bất cứ lúc nào. Khi nhận ra dấu hiệu đó, công cụ thoát với mã 3 thay vì xuất hình hỏng.
