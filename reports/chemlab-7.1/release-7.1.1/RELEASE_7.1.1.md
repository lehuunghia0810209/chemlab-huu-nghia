# ChemLab 7.1.1 — báo cáo phát hành (ổn định 3D + dụng cụ Blender)

## Bản đang chạy
| | |
|---|---|
| Version | 7.1.1 |
| Commit trên `main` | `fcd29e1` (gồm `1908f26`), push fast-forward, không force |
| Deployment Cloudflare | `f3cfe027-121b-4f7f-9b99-6b82c8a1b00f` (canonical) |
| Production | https://chemlab-edulab.pages.dev/ |
| Rollback | Cloudflare → `da5a0309` → Rollback (7.1.0, giữ biến `groq:7.1.0`); mốc Git: tag `chemlab-7.1.0` = `0f4cb40` (đã push) |

## Lỗi đã sửa
| Lỗi | Có từ 7.1.0 | Sửa |
|---|---|---|
| Đang mở 3D mà mở bài hướng dẫn / thí nghiệm khác / bản lưu / đặt lại: vòng lặp phòng lab dừng (`TypeError`) | Có | `1908f26` |
| Bấm 3D hai lần khi chunk đang tải: tạo 2 khung 3D, một khung rò rỉ | Có | `fcd29e1` |
| Mỗi lần bật 3D tạo một WebGL context thăm dò không giải phóng | Có | `fcd29e1` |
| "Bày lại" sau khi tải bàn khác xóa nhầm vật (id dùng lại) | Có | `fcd29e1` |
| Ống nhỏ giọt nhớ nguồn hút của bàn cũ | Có | `fcd29e1` (chỉ rà mã, chưa có test riêng) |
| Dây điện 3D không vẽ lại khi bàn mới trùng id và vị trí | Có | `fcd29e1` (chưa có test riêng) |
| Lỗi vẽ 3D sẽ dừng cả phòng lab | Có | `fcd29e1`: tự về 2D, mô phỏng chạy tiếp |

Bằng chứng: `scripts/labware-lifecycle.mjs` trên Chromium: 7.1.0 đạt 0/7 (bảy kịch bản đầu); 7.1.1 đạt 10/10 trên Chromium, Firefox, WebKit, cả bản cục bộ lẫn production. Kịch bản 10 trượt khi bỏ phần sửa và đạt khi có.

## Kiểm thử trên mã cuối
| Hạng mục | Kết quả |
|---|---|
| `npm run check` + production build | PASS (dlab 163/163) |
| E2E Chromium / Firefox / WebKit | 152/152, 148/148, 148/148 (gồm P01 fps trên WebKit) |
| `browser-smoke` | 448/448 |
| `dlab-guided-walk` | 5/5 bài, 0 lỗi console |
| `labware-races` / `labware-id-reuse` | 9/9, 5/5 |
| `a11y-audit` | FAIL: 6 rule, kết quả giống hệt bản 7.1.0 (lỗi có sẵn, chưa sửa) |
| So ảnh sáng/tối | 4/82 mảng màu lệch > 25 (tối đa 25,9), đều là KMnO₄, như lần trước |
| gstack `/verify` | NOT_READY (`tests=UNMAPPED`): repo chưa có bảng ánh xạ test |
| Production smoke | Chromium 30/30, Firefox 30/30, WebKit 30/30 |

Báo cáo trước ghi E2E Chromium 105/105; lượt này chạy đủ bộ (152). Chưa đối chiếu nhóm ca nào lượt trước bỏ sót.

Production smoke WebKit có lần đạt 29/30: bài test đọc URL trước khi `#dlab` kịp đổi thành `#lab` (đổi đúng 10/10 lần, chậm nhất 873 ms). Đã sửa test cho chờ URL, rồi chạy lại 30/30.

## Model GLB trên production (hash trùng bản dựng)
beaker100, beaker250, flask, cylinder, testTube, nail. Không lỗi console. Lượt kiểm đầu trên WebKit không ghi nhận yêu cầu tải đinh; lặp lại 3/3 đều tải.

## ChemAI
Biến `CHEMAI_PUBLIC_APPROVAL`: `groq:7.1.0` → `groq:7.1.1` (chủ dự án duyệt trước khi đổi; chỉ biến này thay đổi, xem `cf-before.json` / `cf-after.json`). GET: `access:true`, `release:7.1.1`. Một câu hỏi thật: HTTP 200, có trả lời; diễn đạt còn lỗi ("Fe thạch", đồng "rơi" thay vì "bám").

## Antigravity
Lượt đầu của cả hai việc bị chặn vì tự chạy lệnh shell; chạy lại một lần chỉ dùng công cụ file.
- Viết `scripts/labware-lifecycle.mjs` (7 kịch bản); Claude thêm 8–10, chạy và chỉnh.
- Phản biện: 7 phát hiện, đều có từ 7.1.0. Sửa 6 (bấm đúp, vòng lặp, context thăm dò, `suckFrom`, `laidOut`, dây điện). Không sửa: vật đang chọn được giữ lại sau khi tải bàn (mức thấp, chỉ là giao diện).

## Giới hạn còn lại
- Kịch bản 9 (lỗi vẽ 3D) từng timeout 2 lần khi chạy trên máy này; 6 lượt liên tiếp sau đó đạt, chưa tái hiện được nguyên nhân.
- WebKit cảnh báo "too many WebGL contexts" khi bật/tắt 3D hơn khoảng 10 lần liên tục (giống 7.1.0); khung đang dùng vẫn hoạt động.
- Vị trí đồng bám chỉ minh họa, phần đinh không ngập vẫn có thể phủ đồng: engine tính trên cả mẩu, cắt theo mực nước cần thêm lịch sử ngập.
- Đế ống đong mờ khi nhìn từ trên; vạch chia rối khi nhìn rất xa.
- Chưa thử điện thoại thật và mạng thật.
- ChemLab chuyển về chế độ bảo trì.
