# Mực — sổ ghi chú miễn phí

Gộp hai cách ghi chú vào một nơi:

- **Soạn văn bản theo khối** (kiểu Notion): tiêu đề, danh sách, việc cần làm, trích dẫn, khung ghi chú, bảng, khối thu gọn, đoạn mã có tô màu (20 ngôn ngữ), công thức LaTeX (KaTeX), hình ảnh, trang con lồng nhau, `@` nhắc tới trang khác. Gõ `/` để chèn khối, bôi đen để định dạng (đậm, nghiêng, màu chữ, màu nền, liên kết), gõ tắt kiểu Markdown (`#`, `-`, `[ ]`, `>`, `$$…$$`…). Nhập/xuất tệp Markdown.
- **Viết tay** (kiểu GoodNotes/Notability): sổ nhiều trang với giấy trơn / kẻ ngang / ô vuông / chấm / Cornell / kế hoạch tuần, bút mực theo lực nhấn (Apple Pencil, S Pen), bút dạ quang, tẩy theo nét, tự nắn hình, lasso (kéo, co giãn, đổi màu, chép/dán sang trang khác), hộp chữ, chèn ảnh, danh sách trang thu nhỏ, xuất PDF, thu phóng (⌘ + cuộn hoặc chụm trên trackpad).
- **Chú thích PDF**: nhập PDF thành sổ, viết và tô sáng trực tiếp lên từng trang.
- **Thư mục & mẫu ghi chú**: sắp xếp trang và sổ vào thư mục lồng nhau (xem dạng lưới thẻ có ảnh xem trước, kéo thẻ thả vào thư mục con); thư viện mẫu dựng sẵn — ghi chú bài giảng, đề cương ôn thi, đọc sách, biên bản họp, kế hoạch dự án/tuần, việc cần làm, nhật ký, chuyến đi, sổ Cornell / kế hoạch tuần / kẻ ngang / ô vuông / chấm / phác thảo, và thư mục môn học / dự án tạo sẵn các trang bên trong.
- **Khung vẽ tay nhúng ngay trong trang văn bản** — điểm khác biệt chính so với từng ứng dụng riêng lẻ.

- **Tài khoản & đồng bộ**: đăng ký bằng email/mật khẩu, liên kết qua email hoặc Google; ghi chú đồng bộ giữa mọi thiết bị gần như tức thì, vẫn dùng được khi mất mạng (lưu trên máy trước, đẩy lên sau).
- **Chia sẻ**: bật đường dẫn công khai chỉ xem cho từng trang.
- **Cài như ứng dụng** (PWA) trên iPad, điện thoại, máy tính; mở được khi không có mạng.

Không bắt buộc tài khoản: chế độ khách lưu mọi thứ trong trình duyệt (IndexedDB), khi đăng ký có thể đưa ghi chú khách vào tài khoản. Có sao lưu/khôi phục ra tệp JSON.

## Chạy trên máy

```bash
npm install
npm run dev        # http://localhost:5173 — chế độ khách, chưa có đồng bộ
```

Bật đồng bộ khi phát triển (cần Docker):

```bash
npx supabase start                 # chạy Supabase ở máy, tự áp migration trong supabase/migrations
cp .env.example .env.local         # điền VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY từ `npx supabase status`
```

Thư xác nhận / đặt lại mật khẩu khi chạy local xem ở Mailpit: http://127.0.0.1:54324.

## Đưa lên mạng (Supabase + Cloudflare Pages, đều miễn phí)

Mực là ứng dụng tĩnh (không có hàm phía máy chủ), nên chạy được trên bất kỳ dịch vụ trang tĩnh nào. Khuyên dùng **Cloudflare Pages**: gói miễn phí không giới hạn băng thông và lượt truy cập cho trang tĩnh.

1. **Supabase** → tạo project mới (chọn vùng Singapore cho nhanh ở Việt Nam).
   - *SQL Editor* → lần lượt dán và chạy từng tệp trong `supabase/migrations/` theo thứ tự tên. (Hoặc `npx supabase link --project-ref <ref> && npx supabase db push`.) Đã cài từ trước thì chỉ cần chạy các tệp mới — vd `20261210000000_items.sql` để đồng bộ việc cần làm, lịch học và phiên tập trung (chưa chạy thì các dữ liệu này chỉ lưu trên từng máy), hay `20261219000000_share_tree.sql` để chia sẻ được cả thư mục / không gian / bộ thẻ.
   - *Authentication → Sign In / Providers*: bật Email (nên bật *Confirm email*). Muốn đăng nhập Google: bật Google, dán Client ID/Secret tạo ở Google Cloud Console (redirect URI: `https://<ref>.supabase.co/auth/v1/callback`).
   - *Project Settings → API*: chép **Project URL** và **anon / publishable key** (KHÔNG dùng service_role).
2. **Cloudflare Pages** → *Workers & Pages → Create → Pages → Connect to Git* → chọn repo này.
   - *Framework preset*: Vite (hoặc để None). *Build command*: `npm run build`. *Build output directory*: `dist`.
   - *Environment variables*: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_AUTH_PROVIDERS` (vd `google`, bỏ trống nếu không dùng), `NODE_VERSION` = `22`.
   - Save and Deploy. Mỗi lần push lên `main`, Cloudflare tự build lại; mỗi nhánh khác có đường dẫn xem thử riêng.
   - Định tuyến SPA (`/p/…`, `/s/…`) hoạt động sẵn vì dự án không có `404.html`; bộ nhớ đệm cấu hình trong `public/_headers`.
3. Quay lại Supabase → *Authentication → URL Configuration*: **Site URL** = `https://<tên-dự-án>.pages.dev` (hoặc tên miền riêng); **Redirect URLs** thêm `https://<tên-dự-án>.pages.dev/**`. Thiếu bước này thì liên kết xác nhận email sẽ mở sai địa chỉ.

Vẫn dùng được Vercel (gói Hobby): `vercel.json` đã cấu hình định tuyến SPA và bộ nhớ đệm, các bước tương tự mục 2.

Gói miễn phí Supabase: 500 MB cơ sở dữ liệu, 1 GB lưu tệp (PDF, ảnh trong sổ — ảnh lớn được tự thu nhỏ còn tối đa 2000px), 50.000 người dùng/tháng.

## Kiến trúc

| Phần | Công nghệ | Ghi chú hiệu năng |
| --- | --- | --- |
| Giao diện | React 19, Tailwind CSS v4, shadcn/ui (Radix) | Trình soạn thảo, sổ tay, pdf.js tách gói, chỉ tải khi mở |
| Soạn văn bản | TipTap v3 (ProseMirror), lowlight, KaTeX | Lưu sau 450 ms ngừng gõ, lưu ngay khi rời trang; KaTeX và bộ đọc/ghi Markdown chỉ tải khi trang có công thức / khi nhập-xuất |
| Viết tay | Canvas 2D + perfect-freehand | Nét đã vẽ cache thành `Path2D`; nét mới chỉ vẽ thêm, không vẽ lại cả trang; lớp vẽ tạm độ trễ thấp (`desynchronized`, coalesced + predicted events); chỉ cấp phát canvas cho trang gần khung nhìn |
| PDF | pdf.js (worker) | Chỉ render trang đang thấy, huỷ khi cuộn qua, render lại sắc nét khi thu phóng |
| Dữ liệu | Dexie (IndexedDB) | Siêu dữ liệu trang tách khỏi nội dung nặng → thanh bên luôn nhẹ |
| Đồng bộ | Supabase (Postgres + RLS, Storage, Realtime, Auth) | Lưu trên máy trước; đẩy theo lô các bản ghi `dirty`, kéo theo con trỏ `server_updated_at`; xung đột: bản sửa sau thắng (`rev`), trigger chặn ghi đè bản cũ |

Mã nguồn chính:

- `src/db.ts` — mô hình dữ liệu, thao tác trang, sao lưu
- `src/sync/` — đăng nhập (`auth.tsx`), bộ máy đồng bộ (`engine.ts`)
- `supabase/migrations/` — lược đồ, phân quyền RLS, Storage, hàm xoá tài khoản
- `src/ink/` — bộ máy vẽ mực (`render.ts`, `InkSurface.tsx`), hộp bút (`tools.tsx`), PDF (`pdf.tsx`)
- `src/editor/` — trình soạn thảo, menu `/`, khối vẽ tay & liên kết trang
- `src/components/` — thanh bên, sổ tay, tìm kiếm ⌘K, trang chủ, thùng rác

## Phím tắt

| Phím | Tác dụng |
| --- | --- |
| ⌘/Ctrl K | Tìm trang theo tên và nội dung (gõ không dấu được) |
| ⌘/Ctrl \\ | Ẩn/hiện thanh bên |
| ⌘/Ctrl , | Cài đặt |
| P / H / E / L / T | Bút mực / dạ quang / tẩy / chọn vùng / hộp chữ (trong sổ) |
| ⌘/Ctrl V, kéo thả | Chèn ảnh vào trang sổ đang xem |
| Giữ yên bút ~0,5 giây | Tự nắn nét thành đường thẳng, tam giác, chữ nhật, tròn, elip |
| Delete, ⌘/Ctrl D, Esc | Xoá / nhân bản / bỏ chọn vùng đã khoanh |
| ⌘/Ctrl C, X, V | Chép / cắt / dán vùng đã khoanh (dán được sang trang khác) |
| `/` · `@` · `$$…$$` | Chèn khối · nhắc tới trang · công thức trong dòng (trong trang văn bản) |
| ⌘/Ctrl Z, ⇧⌘Z | Hoàn tác / làm lại |
| ⌘/Ctrl + / − / 0 | Phóng to / thu nhỏ / về 100% |

## Lộ trình tiếp theo

1. Lịch sử phiên bản trang.
2. Thư mục: nhân bản cả thư mục kèm nội dung bên trong. Sổ viết tay: dọn ảnh không còn dùng, thêm mẫu giấy (lịch học, khuông nhạc), chụm hai ngón để thu phóng trên điện thoại.
3. Văn bản: kéo thả sắp xếp khối, mục lục tự động.
4. Cơ sở dữ liệu kiểu Notion (bảng, Kanban, lịch).
