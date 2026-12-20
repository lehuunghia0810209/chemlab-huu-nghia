# ChemLab — nâng cấp thị giác phòng thí nghiệm (nhánh `feature/visual-chemistry`)

Gốc: 7.1.1. Chưa đổi số phiên bản, chưa push, chưa deploy. Không sửa ChemAI, quiz, bài học.

## Đã làm
- **Burette 25 mL** (mới): model Blender có vạch 0–25 mL tuyến tính, khóa xoay khi đang nhỏ, kẹp; nạp từ chai dung dịch, nhỏ từng giọt một, xả theo mL; vạch đọc = 25 − thể tích đang chứa. Hai bài chuẩn độ (phenolphtalein, axit yếu) chuyển sang burette + bình tam giác.
- **Pipet 10 mL**: model Blender thay hình dựng sẵn.
- **Hiệu ứng dùng chung 2D/3D** (`fxLiquid.js`, `fxParticles.js`), là hàm thuần theo thời gian mô phỏng: gợn sóng, vòng lan, giọt bắn, giọt kéo dài, dòng rót thuôn; kết tủa nở ra khi mới sinh, tan dần thay vì biến mất, làm đục dung dịch, lắng thành lớp; bọt lắc, lớn dần, vỡ ở mặt thoáng.
- **Dữ liệu engine phục vụ hình ảnh**: giờ sinh hạt, hạt đang tan, bọt xuất phát từ viên cacbonat, đồng chỉ phủ tới độ cao dung dịch đã phản ứng (`coatTop`).

## Đợt hoàn thiện (sau 9ef7107)
- **Nhìn vật chọn** (3D): phóng tới cốc thí nghiệm kể cả khi đang chọn chai, kẹp hoặc chưa chọn gì; chừa chỗ cho bảng bên và thanh dưới. Chỉ chạy khi bấm nút hoặc phím F, không chạy khi đang kéo.
- **Khung 3D** tự vừa lại khi bày thí nghiệm, đặt lại, nạp bản lưu (khung 2D vốn đã làm vậy).
- **Hiển thị**: đồng màu đỏ nâu sẫm và chất lỏng trong hơn khi có vật rắn bên trong; giá burette chuyển sang cạnh bình. Dữ liệu hóa học không đổi.
- **Lỗi có từ 7.1.1 đã sửa**: toàn màn hình làm đứng mô phỏng.
- **Từ phản biện Antigravity**: hết dòng rót và gợn sóng ảo trên cốc bày sẵn; đặt lại thì bỏ trạng thái đang cầm; burette không dựng lại hình khi nạp; dải đồng không co khi nhấc đinh; viền focus của khung vẽ không bị cắt; chữ trắng trên nút nhấn đạt tương phản 4,5:1.

## Hiệu quả trên lớp học
Ảnh: `compare-before-after.jpg` (khung mặc định), `compare-closeup.jpg` (sau khi bấm Nhìn vật chọn), `sheet-dark.jpg` (1920×1080, tối), `sheet-reduce.jpg` (giảm chuyển động). Hai bản chụp ở 1366×768, cùng lệnh, cùng thời điểm mô phỏng.

| Thí nghiệm | Khung mặc định, nhìn từ xa | Sau Nhìn vật chọn |
|---|---|---|
| Chuẩn độ | Thấy burette và giọt; bình nhỏ vì phải chứa cả burette | Rõ vòng hồng và giọt rơi |
| AgNO₃ + NaCl | Rõ: đục trắng | Rõ |
| Đá vôi + axit | Thấy bọt, còn nhạt trên nền sáng | Rõ: cột bọt |
| CuSO₄ + NH₃ | Kết tủa đục hơn 7.1.1; phức xanh thẫm **gần như 7.1.1** | Rõ cả hai giai đoạn |
| Fe + CuSO₄ | Đinh đỏ hơn nhưng **vẫn nhỏ** | Rõ lớp đồng |

Khi trình chiếu Fe + CuSO₄ và CuSO₄ + NH₃, giáo viên cần bấm "Nhìn vật chọn". Khung mặc định không tự phóng. Đánh giá này dựa trên ảnh chụp màn hình, chưa thử trên máy chiếu.

## Kiểm thử trên mã cuối
| Hạng mục | Chromium | Firefox | WebKit |
|---|---|---|---|
| E2E phòng lab | 152/152 | 148/148 | 148/148 |
| Vòng đời 3D | 10/10 ở 3 lượt chạy lại; lượt đầu 9/10 (mục 9) | 10/10 | 10/10 |
| Cảnh ảnh + trạng thái | 5/5 | 5/5 | 5/5 |
| `camera-focus.mjs` | 5/5 | 5/5 | 5/5 |
| `fix-regressions.mjs` (toàn màn hình, bày sẵn, khung 3D) | PASS | PASS | PASS |

`npm run check` (gồm 42 thí nghiệm, 78 bài học), build, browser smoke 448/448, guided walk 5/5: PASS.

- **a11y-audit: PASS**, 104 lượt quét. Sáu mục FAIL trước đây gồm: nút "Nhãn" sai tên truy cập; chip mất viền focus (biến `--focus-ring` là box-shadow mà dùng trong `outline`); và 4 lượt của một kịch bản treo do bộ chọn cũ, nên màn hình đang có phản ứng trước đây chưa từng được quét.
- **Vòng đời mục 9 (lỗi vẽ 3D phải về 2D): FLAKY**, trượt 1 trong 4 lượt Chromium, chưa rõ nguyên nhân.
- **gstack `/verify`: NOT_READY**, lệnh của repo chưa được đánh dấu tin cậy, không chạy.

## Antigravity
Đợt đầu: script Blender, hai module hiệu ứng kèm test, script ảnh, một lượt phản biện. Đợt này: `camera-focus.mjs` (tôi sửa trạng thái so sánh trong test, giữ nguyên ngưỡng) và phản biện 21 mục.

## Còn tồn (chưa sửa)
- Lúc tạm dừng vẫn vẽ lại mỗi khung và cấp phát mảng màu chất lỏng (có từ trước, chưa đo ảnh hưởng). Dòng rót chỉ cập nhật 132 đỉnh trên lưới có sẵn; vòng gợn chỉ tốn draw call khi đang hiện.
- GLB tải lỗi một lần thì không tải lại cho đến khi đóng 3D; đinh dạng dự phòng không nghiêng theo cốc.
- Lỗi 3D xảy ra đúng lúc đang kéo có thể để giao diện mờ đến khi bấm vào khung 2D (đọc mã, chưa tái hiện).
- Trạng thái đóng kính lúp giữ qua lần đặt lại; 2D vẽ đinh đã lấy ra phủ đồng toàn thân.
- Vị trí hạt, bọt, đồng là minh họa. Chưa thử trên điện thoại thật; chưa so hiệu năng với 7.1.1.

## Quay lại
Bỏ nhánh là đủ: `main` và production vẫn ở 7.1.1.
