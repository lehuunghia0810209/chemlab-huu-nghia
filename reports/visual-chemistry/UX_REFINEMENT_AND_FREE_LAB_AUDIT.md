# Tinh gọn giao diện phòng thí nghiệm và audit thí nghiệm tự do

> Số liệu kiểm thử, ma trận và giới hạn mới nhất nằm trong [ACCEPTANCE_REPORT.md](ACCEPTANCE_REPORT.md).

Commit: xem `git log` trên nhánh `feature/visual-chemistry` (commit chứa file này). Làm tiếp từ `469f0f9` (nằm trên `9ef7107`). Chưa push, chưa deploy; production vẫn là 7.1.1.

## 1. Thay đổi giao diện

| Việc | Trước | Sau |
|---|---|---|
| Nút **Tập trung** (phím T, Esc để thoát) | Không có | Bàn phủ toàn cửa sổ, hai bảng đóng; tắt thì khôi phục đúng bố cục cũ |
| Bảng Quan sát | Mở sẵn ở màn rộng, tự bật khi có phản ứng | Đóng sẵn, không tự bật; nút đổi thành "Cảnh báo an toàn" khi có cảnh báo chưa đọc |
| Đóng/mở bảng | Không nhớ | Nhớ giữa các lần vào (màn rộng) |
| Tốc độ mô phỏng | 5 nút trên thanh dưới | Một nút "1×" mở ra 5 lựa chọn (điện thoại trước chỉ có 3) |
| Lần đầu trên điện thoại | Hộp hướng dẫn và tủ hóa chất che hết bàn | Thấy bàn; một câu chỉ cách bắt đầu; hướng dẫn mở bằng nút "?" |
| Nút bảng trên điện thoại | Chỉ có biểu tượng | Có chữ "Tủ hóa chất", "Quan sát" |
| Đầu trang | Lặp chữ "ChemLab"; nhãn dài | Bỏ chữ lặp; điện thoại dùng nhãn ngắn |

Giữ nguyên: tủ hóa chất vẫn mở sẵn ở màn rộng (người mới cần thấy chỗ lấy chất). Vì vậy ở 1366×768 bố cục mặc định gần như cũ; diện tích tăng rõ khi đóng tủ hoặc bật Tập trung. Nếu muốn đóng sẵn, đổi mặc định trong `src/dlab/ui/layout.js`.

Ảnh (trước · sau mặc định · sau Tập trung): [1366 sáng](ux/1366-light.jpg), [1366 tối](ux/1366-dark.jpg), [1920 sáng](ux/1920-light.jpg), [390 sáng](ux/390-light.jpg).

## 2. Ai làm gì

**Antigravity (Gemini), trên bản sao cách ly:** `src/dlab/ui/layout.js`, `layout.css`, `scripts/layout-panels.mjs` (10 ca), `scripts/freelab-audit.mjs`, ma trận năng lực, phản biện 25 mục. Lần đầu viết module bị từ chối quyền chạy lệnh và không ra file; lần thử lại thành công.

**Claude:** tích hợp vào `dlabApp.js`, CSS, sửa 1 lỗi khôi phục bố cục và các lỗi phản biện nêu, sửa engine, sửa 3 kỳ vọng sai trong test audit, kiểm chứng.

## 3. Ma trận năng lực thí nghiệm tự do

SUPPORTED = chạy đúng trong phạm vi mô hình. APPROXIMATION = đúng định tính, số liệu xấp xỉ. PARTIAL = chỉ một phần chủ đề. Trạng thái do Antigravity đề xuất từ mã nguồn; Claude hạ ở những dòng có phản ví dụ.

| Chủ đề | Trạng thái | Giới hạn đã biết |
|---|---|---|
| Acid – base mạnh, pH, trung hòa | SUPPORTED | Cốc nước 100 °C vẫn báo pH 7 (Kw cố định ở 25 °C) |
| Acid – base yếu, đệm, thủy phân muối | APPROXIMATION | Nhiệt của cặp acid yếu + base yếu gần bằng 0; không ghi sự kiện trung hòa khi lượng rất nhỏ |
| Pha loãng, ranh giới nước – etanol | SUPPORTED | |
| Chỉ thị, quỳ | APPROXIMATION | |
| Chuẩn độ acid – base, permanganat | SUPPORTED | |
| Kết tủa, trao đổi ion | SUPPORTED | |
| Kết tủa cạnh tranh | SUPPORTED | |
| Tạo phức, cân bằng | APPROXIMATION | Cu trong [Ag(NH₃)₂]⁺ phản ứng nhanh như Ag⁺ tự do |
| Kim loại + muối | SUPPORTED | |
| Oxi hóa – khử trong dung dịch | PARTIAL | Kim loại + I₂ báo "chưa mô hình hóa" |
| Sinh khí | APPROXIMATION | CH₃COOH + CaCO₃ rất chậm (gần như không thấy bọt); Mg + H₂SO₄ thiếu khoảng 5 % H₂ vì dừng ở pH 3; không tính nhiệt của phản ứng cacbonat |
| Điện hóa (điện phân CuCl₂, pin Daniell) | PARTIAL | Chỉ một hệ điện phân; vôn kế vẫn hiện số khi bán pin Cu có SCN⁻ |
| Kỹ thuật phòng thí nghiệm | PARTIAL | Cặn sau cô cạn không tan lại; cô cạn NH₄Cl mất cả Cl lẫn N; NaHCO₃ đun không phân hủy |
| Hữu cơ | PARTIAL | Không este hóa, xà phòng hóa; KMnO₄ + etanol không phản ứng và không báo |
| An toàn | SAFETY BLOCKED | Chặn hoặc bắt xác nhận thao tác nguy hiểm |

**UNSUPPORTED** (không có trong engine): halogen và nước Gia-ven; xúc tác và tốc độ phản ứng; nhiệt hòa tan; cân bằng pha khí và áp suất; NH₃/SO₂/H₂S dạng khí, H₂SO₄ đặc, HNO₃ với kim loại; hiđrocacbon, ancol, phenol, anđehit; este – lipit; cacbohiđrat; amin, amino acid, protein, polime; nhôm và tính lưỡng tính, crom; đốt cháy, nhiệt phân, ăn mòn; điện phân ngoài CuCl₂; lọc, chưng cất, chiết.

"Chạy đủ 42 thí nghiệm mẫu" không có nghĩa là bàn tự do làm được toàn bộ Hóa THPT.

## 4. Lỗi khoa học đã sửa (đều có từ trước)

1. Bật nguồn **trước** rồi nối dây: điện phân dung dịch chứa Cl⁻ không hỏi xác nhận. Giờ có hỏi; nhúng điện cực hoặc rót vào bình đang có điện thì ghi cảnh báo khi Cl₂ sinh ra.
2. Zn/Fe trong CuSO₄ + HNO₃ vẫn bám đồng. Giờ báo "chưa mô hình hóa".
3. Mg/Zn/Fe/Cu + I₂ bị kết luận "không có phản ứng". Giờ báo "chưa mô hình hóa".
4. NaHCO₃ + HCl làm cốc **nóng lên** 2,5 °C (thực tế thu nhiệt). Giờ không đổi nhiệt, vì nhiệt của phản ứng này chưa mô hình hóa.

Còn lại: ngưỡng chặn HNO₃ là 0,01 M nên HNO₃ rất loãng vẫn giải phóng H₂; cảnh báo "chưa mô hình hóa" của một cốc không tự xóa.

`node scripts/freelab-audit.mjs` in `KNOWN` cho 12 giới hạn ở mục 3; chúng không được tính là PASS.

## 5. Animation

Lượt này không đổi hiệu ứng. Đánh giá quan sát trên lớp ở [REPORT.md](REPORT.md) vẫn đúng: chuẩn độ, AgCl, đá vôi rõ; CuSO₄ + NH₃ và Fe + CuSO₄ cần bấm "Nhìn vật chọn" (phím F). Tập trung giúp bàn to hơn ở 2D và 3D nhưng chưa đo riêng từng hiện tượng.

## 6. Kiểm thử trên mã cuối

| Bộ kiểm thử | Chromium | Firefox | WebKit |
|---|---|---|---|
| E2E toàn bộ | 152/152 | 148/148 | 147/148 (P01) |
| Đóng/mở bảng, Tập trung | 10/10 | 10/10 | 10/10 |
| Vòng đời 3D, nạp GLB | 10/10 | 10/10 | 10/10 |
| Ảnh hiệu ứng (đối chiếu hình) | 5/5 | 5/5 | 5/5 |
| Camera, hồi quy | PASS | PASS | PASS |

Chạy một lần: `npm run check` (gồm 42 thí nghiệm, 78 bài học), build, smoke 448/448, guided walk, a11y (không còn vi phạm WCAG A/AA theo axe, kiểm tra focus đạt), unit Dynamic Lab 163/163, audit tự do (12 mục KNOWN).

**P01 (hiệu năng) trên WebKit** trượt ở lượt E2E cuối (28 fps). Đo A/B sau đó cho thấy đợt này từng làm đồ họa cao chậm đi (khoảng 39 → 31 fps) do hai selector CSS `:has()` và việc ghi lại chữ nút Quan sát mỗi vài khung hình. Đã bỏ; ba cặp đo xen kẽ sau sửa: cũ 30/35/39 fps, mới 35/35/39 fps. Sau sửa này chỉ chạy lại phần bị ảnh hưởng (test bảng, 8 ca E2E, a11y), không chạy lại toàn bộ E2E.

**Trạng thái release candidate:** đủ để xem xét, với điều kiện chấp nhận các giới hạn ở mục 3 và chưa có thử nghiệm người dùng. gstack `/verify` là `NOT_READY` vì lệnh của repo chưa được đánh dấu tin cậy. Phát hành còn cần tăng phiên bản và duyệt `CHEMAI_PUBLIC_APPROVAL` mới.

## 7. Thử với người dùng

Chưa có học sinh hay giáo viên nào thử. Kịch bản và phiếu ghi: [USABILITY_TEST.md](USABILITY_TEST.md). Kết luận "dễ dùng hơn" hiện mới dựa trên ảnh chụp và test tự động.

## 8. Lợi ích dự kiến

- Học sinh dùng điện thoại: thấy bàn ngay lần đầu.
- Giáo viên trình chiếu: một phím T cho bàn toàn cửa sổ.
- Người làm thí nghiệm: bảng không tự bật làm khung nhìn nhảy.
- Cảnh báo an toàn vẫn thấy được khi bảng đóng.
