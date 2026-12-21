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
- 10 giới hạn mô hình đã biết (audit tự do in `KNOWN`), gồm: Mg + H₂SO₄ thiếu khoảng 18 % H₂ trong ca audit (HSO₄⁻ không phản ứng tiếp) và CaCO₃ + CH₃COOH sủi rất chậm. **Hai ca này không có ghi chú riêng trong giao diện**; chỉ ghi chú chung "axit yếu chậm hơn thực tế" của thư viện phản ứng. Đã ghi ở báo cáo nghiệm thu.

## Giới hạn hình ảnh
- Cốc/bình đơn và buret ở chế độ "Vừa khung" vẫn nhỏ; dùng "Nhìn vật chọn". Siết khung hơn làm hỏng kéo và rót 3D nên không làm.
- Phức đồng–amoniac xanh thẫm, CuSO₄ loãng ban đầu, chuẩn độ: gần như không đổi.
- Cạnh kính trên tường sáng ở vài góc hơi kém sắc nét.

## Kiểm chứng (trên mã `9df96f0`)
`npm run check` đạt; E2E Chromium 152/152, Firefox 148/148, WebKit 148/148; a11y 116 lượt quét không vi phạm WCAG A/AA; smoke 448/448; fps WebKit/Chromium ngang bản cũ.
**Chưa kiểm chứng:** học sinh/giáo viên, máy chiếu, điện thoại thật, trình đọc màn hình; chưa có đánh giá độc lập của Antigravity cho bản cuối.

## Trước khi phát hành
Tăng phiên bản, đặt `CHEMAI_PUBLIC_APPROVAL=groq:<phiên bản>` theo quy trình, chờ chỉ thị phát hành riêng.
