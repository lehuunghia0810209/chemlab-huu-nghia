# ChemLab — Visual Chemistry: ghi chú phát hành (ứng viên phát hành)

Nhánh `feature/visual-chemistry`, commit hình ảnh cuối `9df96f0`. Production hiện là 7.1.1. Chưa tăng phiên bản, chưa push, chưa deploy.

## Có gì mới (người dùng thấy được)
- **Bàn thí nghiệm dễ đọc hơn:** mặt bàn tối, tường có gạch, kính trong có viền sáng; phòng lab 3D rộng hơn trên màn hình desktop.
- **Đinh sắt to hơn** (hiển thị 1,55× dài), phần ngập dung dịch phủ đồng đỏ nâu, phần khô vẫn xám. Đồng chỉ hiện ở phần tiếp xúc dung dịch.
- **Kết tủa và bọt khí rõ hơn:** AgCl, Cu(OH)₂ và bọt CO₂.
- **Bố cục tập trung** (nút "Tập trung"), bảng quan sát gọn hơn; nút "Xem 3D" nổi bật hơn. **2D vẫn là chế độ mặc định.**
- Cảnh báo an toàn không bị ẩn khi đổi bố cục; trạng thái thí nghiệm được giữ khi chuyển bố cục.

## Không đổi
Động cơ hóa học, 42 thí nghiệm, 78 bài học, ChemAI, đăng nhập. Không có thay đổi nào ở `src/dlab/engine` hoặc `src/dlab/data` so với bản nghiệm thu `7c705d3`. Màu sắc không được chỉnh để "đẹp hơn" ngoài dữ liệu của engine.

## Còn nguyên từ bản nghiệm thu 7c705d3
- Khóa an toàn Cl₂: nguồn điện ngắt khi điện phân dung dịch chứa Cl⁻ cho tới khi học sinh xác nhận; nạp file lưu giữa chừng sẽ tắt nguồn và phải xác nhận lại.
- 9 giới hạn mô hình đã biết (audit tự do in `KNOWN`), đã công bố trong báo cáo nghiệm thu.

## Cổng khoa học cuối (commit sau `9df96f0`)
- **Mg + H₂SO₄ đã sửa ở gốc:** engine dừng phản ứng khi [H⁺] tự do < 10⁻³ M, bỏ qua HSO₄⁻ (Ka2 = 0,01) còn dự trữ proton, nên H₂ thiếu. Nay phản ứng tiếp khi còn HSO₄⁻. Tính độc lập: n(H₂SO₄) = 0,25 M × 0,010 L = 2,50 mmol, Mg dư lấy cả hai proton → 2,50 mmol H₂; engine cho 2,495 mmol (lệch 0,2 %, trước đây 2,381 mmol khi hết phản ứng, lệch 4,8 %). Tốc độ là tốc độ giảng dạy tỉ lệ [H⁺] nên sau 240 s mới được 2,05 mmol; test chạy đủ thời gian.
- **CaCO₃ + CH₃COOH:** engine có tạo CO₂ đúng hợp thức, chỉ chậm vì tốc độ chỉ tính theo [H⁺] (khoảng 13 % CaCO₃ sau 2 giờ mô phỏng). Không phải lỗi animation. Không có cơ sở số liệu để đổi hằng số tốc độ, nên giữ giới hạn và hiện ghi chú "Giới hạn mô hình" ở mục "Quan sát được" của bảng Quan sát, kèm một thông báo nhỏ dưới bàn trong 10 giây khi bảng đang đóng (cả khi bật Tập trung). Ghi chú này không phải cảnh báo an toàn nên không làm nút Quan sát đổi sang "Cảnh báo an toàn": "Giới hạn mô hình: với axit yếu (CH₃COOH) tốc độ chỉ tính theo [H⁺]…".

## Giới hạn hình ảnh
- Cốc/bình đơn và buret ở chế độ "Vừa khung" vẫn nhỏ; dùng "Nhìn vật chọn". Siết khung hơn làm hỏng kéo và rót 3D nên không làm.
- Phức đồng–amoniac xanh thẫm, CuSO₄ loãng ban đầu, chuẩn độ: gần như không đổi.
- Cạnh kính trên tường sáng ở vài góc hơi kém sắc nét.

## Kiểm chứng (trên mã `9df96f0`)
`npm run check` đạt; E2E Chromium 152/152, Firefox 148/148, WebKit 148/148; a11y 116 lượt quét không vi phạm WCAG A/AA; smoke 448/448; fps WebKit/Chromium ngang bản cũ.
**Chưa kiểm chứng:** học sinh/giáo viên, máy chiếu, điện thoại thật, trình đọc màn hình; chưa có đánh giá độc lập của Antigravity cho bản cuối.

## Trước khi phát hành
Tăng phiên bản, đặt `CHEMAI_PUBLIC_APPROVAL=groq:<phiên bản>` theo quy trình, chờ chỉ thị phát hành riêng.

## Ghi chú phản biện
Phản biện khoa học độc lập của Antigravity (một lượt, chỉ đọc): hóa học hợp thức của Mg + H₂SO₄ đúng; ngưỡng pH 3,5 với dung dịch có Cu²⁺ là quy ước của mô hình, không phải giới hạn hóa học thực (Mg thực tế vẫn phản ứng ở pH đó); sủi bọt của CaCO₃ trong CH₃COOH 1 M ngoài đời nhanh hơn mô hình.
