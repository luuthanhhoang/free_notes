# Mực — sổ ghi chú miễn phí

Gộp hai cách ghi chú vào một nơi:

- **Soạn văn bản theo khối** (kiểu Notion): tiêu đề, danh sách, việc cần làm, trích dẫn, khung ghi chú, đoạn mã, hình ảnh, trang con lồng nhau. Gõ `/` để chèn khối, bôi đen để định dạng, gõ tắt kiểu Markdown (`#`, `-`, `[ ]`, `>`…).
- **Viết tay** (kiểu GoodNotes/Notability): sổ nhiều trang với giấy trơn / kẻ ngang / ô vuông / chấm, bút mực theo lực nhấn (Apple Pencil, S Pen), bút dạ quang, tẩy theo nét, hoàn tác/làm lại, thu phóng (⌘ + cuộn hoặc chụm trên trackpad).
- **Chú thích PDF**: nhập PDF thành sổ, viết và tô sáng trực tiếp lên từng trang.
- **Khung vẽ tay nhúng ngay trong trang văn bản** — điểm khác biệt chính so với từng ứng dụng riêng lẻ.

Không cần tài khoản: mọi dữ liệu nằm trong trình duyệt (IndexedDB). Có sao lưu/khôi phục ra tệp JSON.

## Chạy trên máy

```bash
npm install
npm run dev
```

Mở http://localhost:5173. Build bản chạy thật: `npm run build` → thư mục `dist/`.

## Đưa lên mạng miễn phí

`dist/` là trang tĩnh, dùng định tuyến bằng `#` nên chạy được trên mọi hosting tĩnh, không cần cấu hình:

- **Cloudflare Pages** (khuyên dùng): build command `npm run build`, output `dist`.
- **Vercel / Netlify**: tương tự.
- **GitHub Pages**: đẩy nội dung `dist/` lên nhánh `gh-pages`.

## Kiến trúc

| Phần | Công nghệ | Ghi chú hiệu năng |
| --- | --- | --- |
| Giao diện | React 19, Tailwind CSS v4, shadcn/ui (Radix) | Trình soạn thảo, sổ tay, pdf.js tách gói, chỉ tải khi mở |
| Soạn văn bản | TipTap v3 (ProseMirror) | Lưu sau 450 ms ngừng gõ, lưu ngay khi rời trang |
| Viết tay | Canvas 2D + perfect-freehand | Nét đã vẽ cache thành `Path2D`; nét mới chỉ vẽ thêm, không vẽ lại cả trang; lớp vẽ tạm độ trễ thấp (`desynchronized`, coalesced + predicted events); chỉ cấp phát canvas cho trang gần khung nhìn |
| PDF | pdf.js (worker) | Chỉ render trang đang thấy, huỷ khi cuộn qua, render lại sắc nét khi thu phóng |
| Dữ liệu | Dexie (IndexedDB) | Siêu dữ liệu trang tách khỏi nội dung nặng → thanh bên luôn nhẹ |

Mã nguồn chính:

- `src/db.ts` — mô hình dữ liệu, thao tác trang, sao lưu
- `src/ink/` — bộ máy vẽ mực (`render.ts`, `InkSurface.tsx`), hộp bút (`tools.tsx`), PDF (`pdf.tsx`)
- `src/editor/` — trình soạn thảo, menu `/`, khối vẽ tay & liên kết trang
- `src/components/` — thanh bên, sổ tay, tìm kiếm ⌘K, trang chủ, thùng rác

## Phím tắt

| Phím | Tác dụng |
| --- | --- |
| ⌘/Ctrl K | Tìm trang theo tên và nội dung (gõ không dấu được) |
| ⌘/Ctrl \\ | Ẩn/hiện thanh bên |
| P / H / E | Bút mực / dạ quang / tẩy (trong sổ) |
| ⌘/Ctrl Z, ⇧⌘Z | Hoàn tác / làm lại |
| ⌘/Ctrl + / − / 0 | Phóng to / thu nhỏ / về 100% |

## Lộ trình tiếp theo

1. Chạy offline hoàn toàn (service worker) để dùng như ứng dụng trên iPad.
2. Công cụ lasso: chọn, di chuyển, đổi màu nét; hình học tự nắn (vẽ tay → đường thẳng, hình tròn).
3. Gõ chữ và chèn ảnh lên trang sổ; xuất sổ/PDF đã chú thích ra tệp PDF.
4. Đồng bộ nhiều thiết bị (tài khoản tuỳ chọn, ví dụ Supabase/PocketBase) và chia sẻ trang.
5. Cơ sở dữ liệu kiểu Notion (bảng, bảng Kanban, lịch).
6. Mẫu trang (lịch học, Cornell notes, kế hoạch tuần).
