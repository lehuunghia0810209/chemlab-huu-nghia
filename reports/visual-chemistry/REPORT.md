# ChemLab — nâng cấp thị giác phòng thí nghiệm (nhánh `feature/visual-chemistry`)

Gốc: 7.1.1. Chưa đổi số phiên bản, chưa push, chưa deploy. Không sửa ChemAI, quiz, bài học.

## Đã làm
- **Burette 25 mL** (mới): model Blender có vạch 0–25 mL tuyến tính, khóa xoay khi đang nhỏ, kẹp; nạp từ chai dung dịch, nhỏ từng giọt một, xả theo mL; vạch đọc = 25 − thể tích đang chứa. Hai bài chuẩn độ (phenolphtalein, axit yếu) chuyển sang burette + bình tam giác.
- **Pipet 10 mL**: model Blender thay hình dựng sẵn.
- **Hiệu ứng dùng chung 2D/3D** (`fxLiquid.js`, `fxParticles.js`), là hàm thuần theo thời gian mô phỏng: gợn sóng, vòng lan, giọt bắn, giọt kéo dài, dòng rót thuôn; kết tủa nở ra khi mới sinh, tan dần thay vì biến mất, làm đục dung dịch, lắng thành lớp; bọt lắc, lớn dần, vỡ ở mặt thoáng.
- **Dữ liệu engine phục vụ hình ảnh**: giờ sinh hạt, hạt đang tan, bọt xuất phát từ viên cacbonat, đồng chỉ phủ tới độ cao dung dịch đã phản ứng (`coatTop`).

## Hiệu quả nhìn thấy (ảnh: `compare-before-after.jpg`, video trong `before/`, `after/` trên máy)
| Thí nghiệm | Mức cải thiện |
|---|---|
| Chuẩn độ | Rõ: có burette, giọt rơi |
| AgNO₃ + NaCl | Rõ: đục trắng như sữa |
| Đá vôi + axit | Rõ: cột bọt thấy được trên nền sáng |
| CuSO₄ + NH₃ | Vừa phải: giai đoạn kết tủa đục xanh hơn; giai đoạn tạo phức gần như cũ |
| Fe + CuSO₄ | Ít: đồng sáng màu hơn, giới hạn phần ngập; đinh vẫn nhỏ ở khung nhìn thường |

## Kiểm thử trên mã cuối
| Hạng mục | Chromium | Firefox | WebKit |
|---|---|---|---|
| E2E phòng lab | 152/152 | 148/148 | 148/148 |
| Vòng đời 3D | 10/10 | 10/10 | 10/10 |
| Cảnh ảnh + trạng thái (`visual-chemistry-shots.mjs`) | 5/5 | 5/5 | 5/5 |

`npm run check`, build, browser smoke 448/448, guided walk 5/5 (0 lỗi console): PASS.

Không đạt hoặc chưa chạy:
- `a11y-audit`: **FAIL**, đầu ra giống hệt 7.1.1. Kịch bản "lab with reaction" của script này dùng giao diện cũ nên không chạy được, tức phần đó chưa được kiểm.
- gstack `/verify`: **NOT_READY** — lệnh của repo chưa được đánh dấu tin cậy, không chạy.
- P01 (khung hình) Firefox trượt một lần (28,5 fps) ở lượt đầy đủ đầu tiên, đạt ở hai lượt sau. Chưa đo so sánh hiệu năng với 7.1.1.

## Antigravity
Viết script Blender (dựng được ngay, sáu model cũ giữ nguyên từng byte), hai module hiệu ứng kèm test, script ảnh (bắt được lỗi không đóng được 3D của tôi), và một lượt phản biện nêu 11 nhóm lỗi. Phần lớn đã sửa.

## Giới hạn
- Vị trí hạt, bọt, đồng là minh họa; độ đục và cột bọt không phải số đo. Mỗi bọt trong 3D kèm hai bọt nhỏ để dễ nhìn (2D không có).
- Có burette thì camera phải lùi ra, bình tam giác nhỏ hơn trước.
- Bản lưu cũ: đinh đã mạ hiển thị đồng toàn thân.
- Chưa làm từ phản biện: dòng rót vẫn dựng lại mỗi khung khi tạm dừng; 24 vòng gợn chưa gộp draw call.
- Chưa thử trên điện thoại thật; ảnh 1920×1080 và chế độ giảm chuyển động chỉ kiểm bằng script/test, chưa xem bằng mắt.

## Quay lại
Bỏ nhánh là đủ: `main` và production vẫn ở 7.1.1.
