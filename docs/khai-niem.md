# Khái niệm trong Mực

Mực sắp xếp mọi thứ theo **một cây thư mục**. Mỗi thứ chỉ nằm ở **một chỗ**. Không gian và liên kết là **nhãn** gắn lên cây đó: chúng không sao chép gì.

| Khái niệm | Là gì | Biểu tượng | Dùng khi |
| --- | --- | --- | --- |
| **Trang** | Ghi chú gõ phím: chữ, bảng, công thức, thẻ ghi nhớ | `FileText` | Ghi bài, viết tóm tắt, soạn thẻ |
| **Sổ viết tay** | Trang viết bằng bút trên giấy (có thể là PDF để chú thích) | `NotebookPen` | Viết tay, vẽ, chú thích giáo trình |
| **Thư mục** | Chứa trang, sổ và thư mục khác | `FolderClosed` | Gom các thứ liên quan |
| **Không gian** | Một thư mục được gắn nhãn "không gian": có trang tổng quan, danh sách việc, lịch và màu riêng | `LayoutDashboard` | Mỗi môn học, dự án, kỳ thi |
| **Bộ thẻ** | Trang (hoặc thư mục) có thẻ ghi nhớ trong nó; trang con là bộ con | `Layers` | Ôn tập ở mục Ôn tập |
| **Liên kết** | Cho một bộ thẻ được tính thêm ở nơi khác mà **không di chuyển** nó | `Link2` | Một bộ từ vựng dùng cho nhiều không gian |

Tên và biểu tượng nằm ở `src/components/concepts.tsx`. `GraduationCap` chỉ dùng cho **thi / kiểm tra** (lịch), không dùng cho không gian.

## Khác nhau ra sao

- **Thư mục và không gian**: không gian *chính là* thư mục đó, thêm trang tổng quan. Đổi tên không gian là đổi tên thư mục. Bỏ nhãn (menu "…" → *Bỏ khỏi mục Không gian*) thì thư mục và ghi chú vẫn còn nguyên.
- **Không gian nằm trong thư mục khác** (ví dụ "Family" trong "IELTS SPEAKING"): vẫn là *một* thư mục. Thanh bên và trang không gian ghi "nằm trong IELTS SPEAKING"; trang thư mục cha hiện nhãn "Không gian" trên thẻ. Khi biến thư mục con thành không gian, Mực hỏi: *Chuyển ra ngoài làm không gian* (đưa lên ngoài cùng) hay *Giữ chỗ cũ*.
- **Chuyển đến và Liên kết vào**: *Chuyển đến…* đổi chỗ thật (trang chỉ ở một nơi). *Liên kết vào…* giữ trang ở chỗ cũ, chỉ cho thẻ của nó được ôn thêm ở nơi khác. Mỗi thẻ vẫn chỉ ôn một lần dù tới bằng nhiều đường. Chi tiết: [lien-ket.md](lien-ket.md).
- **Bộ thẻ**: không phải một loại trang riêng. Trang nào có thẻ ghi nhớ thì là bộ thẻ. Nhập từ Anki (.apkg, .txt) hay CSV sẽ tạo trang chứa thẻ.

## Thao tác trên mọi mục

Mục nào cũng có menu "…", mở được bằng **chuột phải** hoặc **Shift+F10** (phím Menu). Gồm ít nhất: Mở, Đổi tên, Yêu thích, Chuyển đến, Chia sẻ (khi bật đồng bộ), Chuyển vào thùng rác (có Hoàn tác). Áp dụng ở: dòng trang, thư mục, không gian và Yêu thích ở thanh bên; thẻ trong trang thư mục; dòng bộ thẻ ở Ôn tập; menu "…" ở thanh trên của trang.

Mã dùng chung: `src/components/ItemActions.tsx` (đổi tên, chuyển đến, chia sẻ, thùng rác, mở menu bằng chuột phải / Shift+F10), `src/subjects/MakeSpace.tsx` (biến thư mục thành không gian).

## Lần đầu dùng

Kho mới (khách mới hoặc tài khoản mới) thấy một thẻ chào trên trang chủ với 3 bước: tạo không gian, nhập bộ thẻ, mở sổ viết tay. Bước nào xong thì tự tích; bấm ✕ để ẩn, ẩn rồi không hiện lại. Logic: `src/components/welcome.ts`.
