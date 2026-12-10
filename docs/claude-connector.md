# Claude custom connector cho Mực (thiết kế, chưa làm)

Bước hiện tại ("Hỏi ChatGPT / Claude", `src/ask/`) chỉ mở trang chat kèm lời nhắc. Bước sau: để Claude **đọc và ghi
thẳng vào ghi chú** qua một *custom connector* (remote MCP server). Người dùng thêm URL connector trong
Claude → Settings → Connectors, đăng nhập bằng tài khoản Mực, rồi hỏi kiểu "tạo bộ thẻ từ trang Sinh học tuần này".

Ràng buộc giữ nguyên: miễn phí (Supabase free tier), không khoá API của người dùng, không lộ ghi chú của người khác.

## 1. Kiến trúc

```
Claude (web/desktop/mobile) ──HTTPS, MCP Streamable HTTP──▶ Supabase Edge Function `mcp`
                                                              │  JWT của người dùng (OAuth)
                                                              ▼
                                                   Postgres (RLS theo user_id): pages, page_contents,
                                                   page_updates (Yjs), items, files (Storage)
```

- **Một Edge Function** `supabase/functions/mcp/index.ts` (Deno). Dùng `@modelcontextprotocol/sdk` (MIT) với
  transport *Streamable HTTP*, chế độ không trạng thái (mỗi request tự đủ) — hợp với Edge Functions.
- Gọi Postgres bằng `supabase-js` **với JWT của người dùng** (không dùng service role) → RLS sẵn có lo phân quyền.
- Giới hạn free tier: 500k lượt gọi/tháng, thời gian chạy ngắn → công cụ phải nhẹ, phân trang kết quả.

## 2. Đăng nhập (OAuth)

Claude yêu cầu connector hỗ trợ OAuth 2.1 (PKCE, đăng ký client động).

- Dùng **Supabase Auth làm máy chủ OAuth** (tính năng OAuth 2.1 server của Supabase Auth): Supabase cấp
  `authorization_endpoint`, `token_endpoint`, đăng ký client động.
- Edge Function phục vụ `/.well-known/oauth-protected-resource` trỏ tới Supabase Auth làm *authorization server*,
  và trả `401` kèm `WWW-Authenticate: Bearer resource_metadata=…` khi thiếu token.
- Trang đồng ý (consent) là một route của Mực: `/oauth/consent` — hiện "Claude muốn đọc và sửa ghi chú của bạn",
  nút Cho phép / Từ chối. Phạm vi (scope): `notes:read`, `notes:write`.
- Token là JWT của Supabase → Edge Function chuyển thẳng vào `createClient(url, anonKey, { global: { headers: { Authorization } } })`.
- Thu hồi: mục "Ứng dụng đã kết nối" trong Cài đặt → Tài khoản (xoá grant).

Phương án dự phòng nếu OAuth server của Supabase chưa dùng được trên gói miễn phí: tự viết luồng OAuth tối thiểu
trong chính Edge Function (bảng `oauth_codes`, `oauth_clients`), cấp token = phiên Supabase của người dùng.

## 3. Công cụ (tools)

Kết quả trả về dạng Markdown gọn (Claude đọc tốt, tốn ít token), kèm `id` để gọi tiếp.

| Công cụ | Đầu vào | Việc làm |
|---|---|---|
| `search_pages` | `query`, `limit?` | Tìm theo tên + nội dung (Postgres `ilike` trên `title` và cột chữ thuần; sau này `tsvector`) |
| `list_pages` | `parentId?` | Cây trang một cấp (tên, kiểu, số thẻ) |
| `read_page` | `id`, `offset?` | Nội dung trang dạng Markdown (dựng từ `page_contents.doc`), phân trang theo khối |
| `create_page` | `title`, `markdown`, `parentId?` | Tạo trang văn bản mới |
| `append_to_page` | `id`, `markdown` | Thêm khối vào cuối trang |
| `list_cards` | `pageId?`, `due?` | Thẻ ghi nhớ (mặt trước/sau, hạn ôn) |
| `create_cards` | `pageId`, `cards: [{front, back, kind?}]` | Thêm thẻ (cơ bản / hai chiều / cloze `{{c1::…}}`) |
| `list_tasks` | `listId?`, `due?` | Việc cần làm (bảng `items`, kind `task`) |
| `create_task` | `title`, `due?`, `listId?`, `pageId?` | Thêm việc |
| `complete_task` | `id` | Đánh dấu xong |

Không có công cụ xoá ở bản đầu (tránh mất dữ liệu do lời nhắc độc trong nội dung trang). Mọi công cụ ghi đặt
`annotations: { destructiveHint: false }`; Claude vẫn hỏi người dùng trước khi gọi.

## 4. Ghi nội dung an toàn với Yjs

Nội dung trang văn bản sống trong Y.Doc (`docs/yjs.md`). Edge Function **không** dựng Y.Doc (tốn CPU, dễ lệch phiên bản).
Thay vào đó dùng đúng lưới an toàn của §6.1 "máy chạy bản cũ":

- Tạo trang: ghi `pages` + `page_contents.doc` (JSON) với `rev` mới, **không** đặt `y_rev`. Máy Mực đầu tiên kéo về
  thấy `y_rev ≠ rev` → tự tạo seed / so khác vào Y.Doc đúng một lần.
- Thêm khối / thêm thẻ: đọc `doc` hiện tại, nối khối, ghi lại với `rev` mới (cùng cơ chế). Giới hạn đã biết: chữ gõ
  trên máy khác trong vài giây đó có thể bị đẩy vào Lịch sử phiên bản thay vì giữ trong trang — chấp nhận được cho
  bản đầu; bản sau có thể ghi một update Yjs thật vào `page_updates` bằng `yjs` chạy trong Deno.
- Markdown → JSON: dùng `@tiptap/markdown` + cùng bộ extension "headless" của Mực (tách `buildExtensions` khỏi React
  thành gói dùng chung) để kết quả giống hệt khi dán Markdown trong app.

## 5. Bảo mật

- RLS là hàng rào chính; Edge Function không bao giờ dùng service role cho dữ liệu người dùng.
- Nội dung trang là **dữ liệu không tin cậy** với Claude: trả về trong khối có nhãn, không kèm chỉ dẫn.
- Giới hạn tần suất theo người dùng (bảng đếm trong Postgres, 60 lượt/phút).
- Nhật ký: ghi `user_id, tool, page_id, at` (không ghi nội dung) để người dùng xem trong Cài đặt.

## 6. Việc cần làm khi bắt tay

1. Migration: bảng `mcp_audit`, (dự phòng) `oauth_clients`, `oauth_codes`; cột chữ thuần `page_contents.plain` cho tìm kiếm.
2. `supabase/functions/mcp/`: máy chủ MCP + metadata OAuth; test bằng MCP Inspector.
3. Route `/oauth/consent` trong Mực + mục "Ứng dụng đã kết nối".
4. Tách bộ extension TipTap không phụ thuộc React để dùng ở Deno.
5. Hướng dẫn trong Mực: "Kết nối với Claude" → copy URL connector.
