# Bộ dụng cụ Blender cho chế độ 3D — ChemLab 7.1.0

Nhánh thử nghiệm `experiment/blender-labware` (từ `57eb9f0`), 19/12/2026. Chưa đẩy lên main, chưa deploy. Engine hóa học, renderer 2D, thí nghiệm, bài học và ChemAI không đổi.

## Model
| File trong `src/dlab/models/` | Kích thước (byte) | Tam giác |
|---|---|---|
| beaker100.glb | 105 376 | 5 197 |
| beaker250.glb | 106 900 | 5 212 |
| flask.glb | 108 760 | 5 639 |
| cylinder.glb | 93 504 | 4 231 |
| testTube.glb | 48 452 | 2 640 |
| nail.glb | 56 520 | 2 520 |

- Nguồn: `blender/build_labware.py`, `blender/labware.blend`.
- Tạo lại (ghi đè `.blend` và GLB): `D:\Blender\blender.exe -b --factory-startup --python-exit-code 1 -P blender/build_labware.py`. Thêm `-- --png <thư mục>` để xuất ảnh tĩnh.
- Model chỉ tải khi mở 3D và có vật đó trên bàn. Tải lỗi hoặc chậm thì hình cũ vẫn dùng được.

## So sánh
Ảnh trong `compare/`: trái là 7.1.0, phải là bản mới; trên là giao diện sáng, dưới là tối. Cùng camera, ánh sáng, trạng thái và kích thước.

| | Trước | Sau |
|---|---|---|
| Vạch chia | trắng, chìm vào nền sáng; số trên ống đong không đọc được | mực đậm, vị trí lấy từ `levelForVolume` |
| Thủy tinh | trắng đục, mất viền | thân trong, viền sẫm, miệng loe, mỏ rót |
| Đinh 2 g | dài khoảng 15 mm, xuyên ống nghiệm | 34 mm như bản 2D, thể tích 254,6 mm³ (2 g Fe = 254,0 mm³) |
| Lớp đồng | đổi màu đều | mảng bám, diện tích theo `coatCoverage()` (sai số dưới 4 điểm %) |

Màu dung dịch (trung vị 82 dải, ngưỡng 25): 78 dải đạt; 4 dải KMnO₄ lệch 25,1–25,9. Màu engine là (150, 30, 125), bản cũ hiện (225, 117, 201), bản mới (222, 92, 195): lệch về phía màu engine, vì kính bớt trắng đục. Lần đo đầu dùng trung bình và báo 14 dải, do vạch mực nằm trong dải đo.

## Phân công
- Antigravity (`gemini-4-neon-high`): cốc 250 mL, bình tam giác, ống đong trong script Blender; bộ nạp sáu model và kiểm thử của nó; `labware-races.mjs`; mở rộng `labware-compare.mjs`; phản biện mã; đánh giá 17 ảnh.
- Claude: kiến trúc, cốc 100 mL, ống nghiệm, đinh, vật liệu, nối vào `render3d.js`, `test-labware.mjs`, `labware-journey.mjs`, `labware-id-reuse.mjs`; duyệt, rút gọn và tích hợp mọi phần của Antigravity; chạy toàn bộ kiểm thử (Antigravity không được phép chạy lệnh).

## Lỗi tìm thấy
- **P0, có sẵn trong bản production 7.1.0, đã sửa trên nhánh này:** khi 3D đang mở mà mở thí nghiệm có hướng dẫn, thí nghiệm khác hoặc bản lưu, mã vật (`o1`…) được dùng lại cho vật khác loại, 3D ném `TypeError` và phòng lab dừng. `labware-id-reuse.mjs`: 7.1.0 đạt 0/5, bản mới 5/5.
- Đã sửa: bộ nạp để lại vật vô hình khi lỗi giữa chừng; đinh xuyên thành bình và chén; bấm không trúng đinh đang nghiêng; đồng phủ kín trông như gỗ nhạt.
- Bác bỏ: "đinh trong kẹp xuyên đế giá" (đế nằm sau đinh, mép trước cách 33 mm, ảnh chỉ chồng do phối cảnh).
- Giữ nguyên: đinh tựa thành cốc thay vì nằm đáy (mũi đinh đứng đúng vị trí của engine); mỏ rót ở bên trái như 7.1.0.

## Kiểm thử
| Hạng mục | Kết quả |
|---|---|
| `npm run check`, `npm run build` | PASS |
| `test-labware.mjs`, `test-labware-loader.mjs` (nằm trong `check:dlab`) | PASS |
| Khronos glTF validator | 6 file, 0 lỗi, 0 cảnh báo |
| E2E Chromium | 105/105; 10/10 ca 3D chạy lại trên bản cuối |
| E2E Firefox | 104/104; 10/10 ca 3D chạy lại trên bản cuối |
| E2E WebKit | lượt đầy đủ 101/104; hai trong ba ca hỏng (T02, X06) đạt khi chạy lại trên bản cuối; P01 xem dưới |
| `labware-races.mjs` (tải lỗi, tải chậm, đổi chế độ, reset, xóa, nhiều vật, mở và đóng 3D, lưu và mở lại) | 9/9 |
| `labware-id-reuse.mjs` | 5/5 |
| `labware-journey.mjs` (chuột thật: chọn, kéo, rót, reset, chặn GLB) | đạt, không lỗi console |
| FPS Chromium, trước → sau | GPU 357 → 326; WebGL phần mềm 31,0 → 29,5 |

Lượt E2E đầy đủ chạy trước khi chỉnh ba hằng số màu đồng và sửa vòng chờ của T02; sau đó chạy lại các ca 3D.

- **P01 WebKit (fps, đồ họa cao): không ổn định, hỏng cả trên 7.1.0.** Chạy riêng 3 lượt mỗi bản: 7.1.0 đạt 0/3 (8,5; 9,0; 23,4 fps), bản mới 1/3 (15,8; 20,8; 32,1 fps).
- **T02 WebKit:** quán tính camera tắt theo số khung hình, còn bài kiểm tra chờ tối đa 3,6 giây. Ép 12 fps thì 7.1.0 cũng hỏng (1/3) với cùng độ trôi. Đã sửa vòng chờ trong `dlab-journeys.mjs`, giữ nguyên ngưỡng 10⁻³: 6/6.
- Thao tác rót trong `labware-journey.mjs` dùng thời gian cố định, nên khi máy quá tải có lượt không rót: 7.1.0 2/12, bản mới 0/12, bản chặn GLB 2/12. `journey.json` là lượt đo fps, trong đó bản chặn GLB không rót được; 4 lượt chạy lại khi máy rảnh đều rót được ở cả ba bản.
- gstack `/verify`: build đạt, nhưng trạng thái `NOT_READY` (`UNMAPPED`) vì repo không có bảng ánh xạ kiểm thử của gstack.

## Giới hạn
- Engine chỉ cho tổng diện tích phủ. Vị trí đồng bám là minh họa, không phải dự đoán; phần đinh nhô khỏi dung dịch vẫn có thể có đồng.
- Đế ống đong mờ khi nhìn từ trên xuống; vạch ống đong rối khi nhìn rất xa.
- CSP `connect-src 'self'` không cho GLB chứa texture.
- Chưa đo trên điện thoại thật và mạng thật.
