# Nghiệm thu cuối: phòng thí nghiệm ChemLab

Nhánh `feature/visual-chemistry`, làm tiếp từ `b01225a`. Chưa push `main`, chưa deploy. Production vẫn là 7.1.1. Không đổi thiết kế, không thêm thí nghiệm hay tính năng.

## 1. Kết luận

**Đủ điều kiện phát hành thành một bản cập nhật ổn định về kỹ thuật**, với ba điều kiện khi phát hành: ghi rõ thay đổi hành vi khi mở bản lưu đang điện phân (mục 2); chấp nhận 10 giới hạn mô hình (mục 4); làm các bước phát hành ở mục 9. Toàn bộ kiểm thử tự động đạt trên mã cuối, không còn lỗi mới nào đã biết, và bản này sửa các lỗi an toàn và lỗi hóa học đang có trên production.

Kết luận này nói về **độ ổn định kỹ thuật**. Hiệu quả giáo dục và mức dễ dùng **chưa được thử với học sinh hay giáo viên** nào ([kịch bản thử](USABILITY_TEST.md)).

## 2. Bốn lỗi hóa học

| Lỗi | Kiểm chứng | Trạng thái |
|---|---|---|
| Điện phân sinh Cl₂ không hỏi xác nhận | 14 ca độc lập + 2 ca phản biện + thử trên giao diện thật ([ảnh](acceptance/chlorine-confirm.png)) | Đã sửa lại chặt hơn |
| Đồng bám lên Zn/Fe trong CuSO₄ + HNO₃ | Ca hợp lệ, không hợp lệ, ngưỡng | Đã sửa (ngưỡng 0,01 M) |
| Kim loại + I₂ báo "không có phản ứng" | Mg, Zn, Fe, Cu + ca đối chứng | Đã sửa |
| NaHCO₃ + HCl làm cốc nóng lên | So với ΔT tính tay; trung hòa mạnh và NH₃ + HCl vẫn tỏa nhiệt | Đã sửa (không tính nhiệt của cacbonat) |

**Cl₂:** bản sửa ở `b01225a` chỉ hỏi khi bật nguồn hoặc nối dây; nhúng điện cực, kéo cốc hay rót muối vào bình đang có điện vẫn sinh khí rồi mới cảnh báo. Giờ có khóa liên động ngay trong bước điện phân: chưa xác nhận cho đúng cốc đó thì nguồn tự ngắt trước khi có khí. Xác nhận mất hiệu lực khi nhấc điện cực, đổi cốc hoặc mở file lưu.

**Thay đổi hành vi:** mở bản lưu (kể cả tự lưu) giữa lúc điện phân dung dịch Cl⁻ thì nguồn tắt và phải bật lại, xác nhận lại.

Test chạy thường trực trong `npm run check`: `scripts/test-chem-regressions.mjs` (Antigravity viết từ đặc tả), `test-chem-review.mjs`, `freelab-audit.mjs`.

## 3. Ma trận năng lực thí nghiệm tự do

SUPPORTED: đúng trong phạm vi mô hình. APPROXIMATION: đúng định tính, số liệu xấp xỉ. PARTIAL: chỉ một phần chủ đề.

| Chủ đề | Trạng thái |
|---|---|
| Acid – base mạnh, pH, trung hòa | SUPPORTED |
| Pha loãng, ranh giới nước – etanol | SUPPORTED |
| Chuẩn độ acid – base, permanganat | SUPPORTED |
| Kết tủa, trao đổi ion, kết tủa cạnh tranh | SUPPORTED |
| Kim loại + muối | SUPPORTED |
| Acid – base yếu, đệm, thủy phân muối | APPROXIMATION |
| Chỉ thị, quỳ | APPROXIMATION |
| Tạo phức, cân bằng | APPROXIMATION |
| Sinh khí | APPROXIMATION |
| Oxi hóa – khử trong dung dịch | PARTIAL |
| Điện hóa (điện phân CuCl₂, pin Daniell) | PARTIAL |
| Kỹ thuật phòng thí nghiệm | PARTIAL |
| Hữu cơ | PARTIAL |
| Thao tác nguy hiểm | SAFETY BLOCKED |

**UNSUPPORTED:** halogen và nước Gia-ven; xúc tác, tốc độ phản ứng; nhiệt hòa tan; cân bằng pha khí; khí NH₃/SO₂/H₂S, H₂SO₄ đặc, HNO₃ với kim loại; hiđrocacbon, ancol, phenol, anđehit; este – lipit; cacbohiđrat; amin, amino acid, protein, polime; nhôm, lưỡng tính, crom; đốt cháy, nhiệt phân, ăn mòn; điện phân ngoài CuCl₂; lọc, chưng cất, chiết.

## 4. Giới hạn còn lại

Lượt trước ghi "12 giới hạn". Trong đó hai mục đã sửa (vôn kế với SCN⁻, cô cạn NH₄Cl), còn **10**. Ca NH₄Cl trong `b01225a` thực ra **chưa từng chạy**: một lệnh sửa của Claude chèn thừa tham số và nhãn `KNOWN` che mất lỗi. Đã sửa; từ nay chỉ lỗi assertion mới được tính `KNOWN`.

| Giới hạn | Học sinh thấy gì |
|---|---|
| Acid yếu + base yếu: nhiệt gần bằng 0 | Nhiệt kế gần như không đổi (thực tế tăng khoảng 3 °C). Có ghi chú "chưa hỗ trợ" |
| Trung hòa lượng rất nhỏ | Không ghi sự kiện trung hòa; pH vẫn đúng |
| Cu trong [Ag(NH₃)₂]⁺ | Ag bám nhanh như với Ag⁺ tự do. Có ghi chú |
| Mg + H₂SO₄ | H₂ thiếu khoảng 5 % (acid không phản ứng tiếp khi pH tới 3). **Không có ghi chú** |
| CaCO₃ + CH₃COOH | Sủi bọt rất chậm, gần như không thấy. **Không có ghi chú** |
| Đun NaHCO₃ | Không phân hủy. Có ghi chú |
| Cặn cô cạn không tan lại | Thêm nước, cặn vẫn nằm đó. Có ghi chú |
| pH dung dịch nóng | Máy đo tính theo 25 °C (nước sôi vẫn 7). Có ghi chú khi cắm máy đo |
| KMnO₄ + etanol | Không mất màu. Có ghi chú |
| Xà phòng hóa dầu ăn | Không xảy ra. Có ghi chú |

Ghi chú nằm trong bảng Quan sát, bảng này đóng sẵn; nút "Quan sát" có chấm báo mục mới. Hai mục không có ghi chú là sai lệch định lượng trong phản ứng có hỗ trợ: giáo viên không nên dùng để đo số liệu.

Ngoài 10 mục: HNO₃ loãng hơn 0,01 M vẫn giải phóng H₂; cảnh báo "chưa mô hình hóa" của một cốc không tự xóa; HCl hoặc NH₃ dư bay đi khi cô cạn không được tính vào cân bằng khí.

## 5. Accessibility

Cùng một bộ kịch bản axe (29 khu vực × 2 cỡ màn × 2 giao diện), gồm cả Tập trung, tủ hóa chất, menu tốc độ, bảng Quan sát:

| Bản | Kết quả | Phân loại |
|---|---|---|
| 7.1.1 đang production | 114 lượt: 2 quy tắc vi phạm thật (tên nút "Nhãn"; chip "Tất cả" không có viền focus), 2 lượt lỗi kịch bản | **Lỗi tồn đọng trên production** |
| Bản này | 116 lượt: không vi phạm, kiểm tra focus đạt | Hai lỗi trên đã sửa; không thấy lỗi mới |

Giới hạn: axe chỉ kiểm được một phần WCAG. **Chưa thử trình đọc màn hình thật**, chưa thử người dùng chỉ dùng bàn phím. Kịch bản Quan sát của audit cũ không mở bảng; đã sửa.

## 6. Bố cục

Tủ hóa chất vẫn mở sẵn trên desktop. Nút Tập trung có biểu tượng, viền nhấn, tô đặc khi đang bật, tooltip đổi theo trạng thái; thoát bằng nút, phím T hoặc Esc và khôi phục đúng bố cục cũ.

Quét 3 cỡ màn × sáng/tối × reduced motion, mỗi lượt đóng/mở bảng 20 lần ([desktop](acceptance/desktop.jpg), [điện thoại](acceptance/mobile.jpg)): bàn rộng từ 788→1366 px (1366), 1006→1920 px (1920), 356→390 px (điện thoại, cao 557→739 px).

## 7. Kiểm thử trên mã cuối

| Bộ kiểm thử | Chromium | Firefox | WebKit |
|---|---|---|---|
| E2E toàn bộ | 152/152 | 148/148 | 148/148 |
| Đóng/mở bảng, Tập trung | 10/10 | 10/10 | 10/10 |
| Quét bố cục | 12/12 | 12/12 | 12/12 |
| Vòng đời 3D | 10/10 | 10/10 | 10/10 |
| Ảnh hiệu ứng, camera, hồi quy | PASS | PASS | PASS |

Chạy một lần: `npm run check` (42 thí nghiệm, 78 bài học, unit 163/163, hóa 43/43 và 6/6, audit tự do còn 10 KNOWN), build, smoke 448/448, guided walk, a11y.

**P01, đồ họa cao, đo xen kẽ ba lần với 7.1.1 đang production:** WebKit cũ 40,3 / 40,6 / 40,2 fps, mới 40,4 / 40,7 / 41,0 fps; Chromium 60 fps cả hai. Không hạ ngưỡng nào.

## 8. Ai làm gì

**Antigravity (Gemini, bản sao cách ly):** bộ 43 ca hóa học viết từ đặc tả; phản biện diff mới, tìm 6 lỗi thật trong bản sửa đầu của Claude (quyền xác nhận Cl₂ sống qua file lưu; cô cạn NH₄Cl làm mất chất hoặc khóa nhầm Cl của BaCl₂; thông báo sai cho SCN⁻, pH nóng, NaHCO₃).

**Claude:** khóa liên động, ghi chú giới hạn, sửa 6 lỗi trên và thêm test, nút Tập trung, audit a11y, quét bố cục, báo cáo.

## 9. Trước khi phát hành

Tăng số phiên bản, duyệt `CHEMAI_PUBLIC_APPROVAL` mới, ghi vào ghi chú phát hành thay đổi hành vi ở mục 2. gstack `/verify` là `NOT_READY` vì lệnh của repo chưa được đánh dấu tin cậy. Chưa thử trên điện thoại thật, máy chiếu.
