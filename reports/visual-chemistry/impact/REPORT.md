# ChemLab — tinh chỉnh ấn tượng thị giác trước phát hành (21/12/2026)

Nhánh `feature/visual-chemistry`, so với `7c705d3`. Chưa push, chưa deploy, phiên bản vẫn 7.1.1.
Engine hóa học, 42 thí nghiệm, 78 bài học và cảnh báo an toàn không thay đổi.

## Ảnh và video trước / sau

Cùng lệnh, cùng mốc thời gian mô phỏng, cùng kích thước màn hình (`scripts/visual-before-after.mjs`).

| Ảnh ghép (trái: trước, phải: sau) | Nội dung |
|---|---|
| [1](compare/1-ban-mac-dinh.jpg) | Bàn mặc định, 1366×768 |
| [2](compare/2-fe-cuso4.jpg) | Fe + CuSO₄: trước, đang, sau phản ứng |
| [3](compare/3-cuso4-nh3.jpg) | CuSO₄ + NH₃: xanh ban đầu, kết tủa, phức xanh thẫm |
| [4](compare/4-agcl-co2-chuan-do.jpg) | AgCl, CO₂, chuẩn độ |
| [5](compare/5-man-hinh-1920.jpg) | 1920×1080 |

Ảnh gốc (kể cả 1440×900, chế độ tối, điện thoại) và video nằm trong `v0-*` (trước) và `v1-*` (sau) cạnh file này, video ở `*-1366x768/video/`. Các thư mục này không commit (khoảng 110 MB).

## Đã thay đổi

- Mặt bàn epoxy tối, tường đậm hơn một chút, thêm gờ sau; chế độ tối có tường và mặt bàn riêng.
- Kính có viền sáng và viền trong để tách khỏi nền; vạch chia đậm và có viền.
- Đinh sắt vẽ dài 1,55 lần và dày 1,85 lần khi bình đủ chỗ (chỉ là hình vẽ, khối lượng và phản ứng không đổi). Phần khô vẫn xám.
- Hạt kết tủa và bọt khí lớn, đậm hơn; dung dịch đậm màu đục hơn một chút theo đúng màu engine.
- Desktop: bỏ bớt lề trang, phòng lab vừa màn hình 1366×768.
- Bàn 2D cùng tông mặt bàn; nút "Xem 3D" được tô nhẹ để dễ thấy.
- Camera không còn tự đổi khung khi đang kéo vật hoặc xoay bàn.

## Mức cải thiện (đánh giá của Claude trên ảnh, chưa có người xem thử)

| Hiện tượng | Mức cải thiện |
|---|---|
| Đồng bám trên đinh sắt | Rõ rệt: đinh to hơn, thấy ranh giới xám / đỏ nâu |
| AgCl | Rõ rệt: khối trắng nổi trên nền tối |
| Kết tủa Cu(OH)₂ | Khá: hạt to, đậm hơn |
| Bọt CO₂ | Ít |
| Phức xanh thẫm | Gần như không đổi |
| Dung dịch CuSO₄ ban đầu | Không đổi, vẫn nhạt |
| Chuẩn độ | Không đổi |
| Cỡ cốc ở chế độ "Vừa khung" | Không đổi đáng kể khi chỉ có một cốc |

Giao diện: sạch hơn nhờ tương phản và bớt lề; số nút và bảng không đổi.
Thao tác: các bài E2E kéo, nghiêng, rót đạt trên ba trình duyệt.
Khoa học: chỉ sửa lớp vẽ; `npm run check` đạt.

## Còn hạn chế

- Ở "Vừa khung", cốc đơn và bình chuẩn độ vẫn nhỏ trên màn chiếu; dùng "Nhìn vật chọn". Siết khung chặt hơn làm hỏng thao tác kéo và rót nên đã không giữ.
- CuSO₄ loãng và phức xanh thẫm chưa đủ nổi từ xa.
- Lần mở đầu vẫn là 2D. Đổi mặc định sang 3D là quyết định sản phẩm, chưa làm.
- Trên điện thoại, thông báo hướng dẫn 3D che đáy dụng cụ trong vài giây.
- Chưa thử trên máy chiếu, điện thoại thật, trình đọc màn hình, học sinh hay giáo viên.

## Kiểm thử trên mã cuối

| Bộ | Chromium | Firefox | WebKit |
|---|---|---|---|
| E2E đầy đủ | 152/152 | 148/148 | 148/148 |
| Bố cục / Tập trung | 10/10 | 10/10 | 10/10 |
| Vòng đời 3D | 10/10 | 10/10 | 10/10 |
| Camera, hồi quy, 5 thí nghiệm trọng điểm, sweep | đạt | đạt | đạt |
| P01 đồ họa cao (cũ → mới) | 60,0 → 60,0 fps | không đo | 40,3 → 40,4 fps |

Accessibility: 116 lượt quét, không vi phạm WCAG A/AA do axe phát hiện. Smoke 448/448, guided walk đạt, `npm run check` và build đạt. `/verify` của gstack không chạy được vì lệnh của repo chưa được đánh dấu tin cậy.

E2E đầy đủ chạy sau lần sửa khung camera cuối; các bộ còn lại chạy lại sau đó.

Một ngưỡng test đã đổi: `scripts/test-labware.mjs` yêu cầu đinh trong cốc nghiêng > 0,3 rad (trước là > 0,5), vì đinh dài hơn thì trong cốc bán kính 25 mm chỉ nghiêng được khoảng 0,38. Test "đầu đinh không xuyên thành bình" giữ nguyên, tính theo vị trí đinh được vẽ.

## Ai làm gì

- Antigravity: viết phần kính, khung camera, mặt bàn và đinh sắt (dừng giữa chừng do hết giờ); một lần review mã tìm ra 6 lỗi, đã sửa.
- Claude: hoàn thiện theme, bọt, hạt, giao diện; sửa lỗi build (khai báo trùng), lỗi đồng biến mất khi mực dung dịch hạ, hồi quy kéo/rót do khung quá chặt; kiểm thử và ảnh.
- Đánh giá khả năng nhìn từ xa và review bản cuối được giao Antigravity hai lần nhưng không trả kết quả, nên **bản cuối chưa có review độc lập**.
