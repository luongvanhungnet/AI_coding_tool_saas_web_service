# TASK.md — TemplateForge E-Commerce & App Builder Checklist

## Phase 1: Core Engine & Command DSL (`packages/core`)
- [x] Central `ProjectSchema` & Zod validation + schema migration (`0.9.0` -> `1.0.0`)
- [x] Security validators (XSS, URL allowlist, prototype pollution, path traversal, packageId, CSV formula neutralization, `stripSecrets`)
- [x] Centralized `TemplateRegistry` with canonical IDs, alias resolution, semantic version tolerance (`@1.0.0`), `requires`/`incompatibleWith` compatibility checking, and `generateTemplateLock()`
- [x] Command text parser, serializer, and transactional interpreter supporting both explicit operations and Section 6 E-Commerce TXT shorthand (`CREATE_STORE`, `USE theme.<preset>`, `USE <template>`, `SET`, `REMOVE`, `MOVE`, `CONNECT`, `ENABLE`, `DISABLE`)
- [x] Local-first `DataEngine`, `LocalAuthEngine` (PBKDF2-SHA256), and `CommerceEngine` (integer minor-unit currency math, historical order item snapshots, idempotency duplicate protection, atomic stock deduction, and actual vs. pending vs. estimated profit analytics)
- [x] `@templateforge/core` unit tests (**11/11 passed**)

## Phase 2 & 3: E-Commerce & Business Template Library (`packages/templates`)
- [x] Shared `AppRuntimeProvider` wiring `DataEngine`, `LocalAuthEngine`, and `CommerceEngine`
- [x] **100 Registered Templates across 10 Categories**:
  - [x] Layout (12), UI (15), Data (13), Business (10), Visualization (4), Action (12), Device (5), Auth (4)
  - [x] Ecommerce (10 core templates + 45 Section 5/8 command aliases: `product.grid`, `product.detail`, `cart.standard`, `checkout.standard`, `checkout.cash_on_delivery`, `shipping.flat_rate`, `customer.login`, `admin.dashboard`, `marketing.discount_codes`, `analytics.revenue_chart`, `seo.meta`, etc.)
  - [x] Complete Project Templates (15 total: 10 E-Commerce Store Templates — `Full-Stack E-Commerce Store`, `Clothing & Fashion Store`, `Electronics Store`, `Online Bookstore`, `Grocery Store`, `Cosmetic Store`, `Furniture Store`, `Food Store`, `Handmade Store`, `Digital Product Store` — plus 5 Business/Productivity Templates)
- [x] `@templateforge/templates` registry & integration tests (**4/4 passed**)

## Phase 4: Visual Website Builder & Store Administration Dashboard (`apps/studio`)
- [x] Website Builder (`Design`, `Preview`, `Commands`, `Data`, `Publish`) with dnd-kit drag-and-drop, 100% schema-driven Property Inspector, responsive viewports, and mobile touch drawers
- [x] Separate **Store Administration Dashboard** (`Store Management` top toolbar tab) for managing products, variants/attributes, prices, inventory, orders, shipping statuses, customer records, promo coupons, CSV import/export, and revenue/profit analytics without opening the layout builder
- [x] Design modifications preserve operational store data (`tf_preview_<projectId>`)

## Phase 5: Full-Stack E-Commerce Generator & Backend (`packages/generator`, `apps/server`, `apps/build-agent`)
- [x] Tree-shaken Vite + React + TypeScript + Tailwind + Capacitor source generator
- [x] Full-stack Fastify + `node:sqlite` export (`server/index.mjs`, `backend/database/migrations/001_init.sql`, `template-lock.json`, `commands.txt`, `.env.example`, `start.bat`, `build.bat`, `backup.bat`) implementing all Section 12 endpoints (`/api/products`, `/api/admin/products`, `/api/categories`, `/api/cart`, `/api/checkout`, `/api/orders`, `/api/admin/orders`, `/api/admin/analytics`, `/api/auth/*`, `/api/admin/audit-logs`)
- [x] `@templateforge/generator` tests including live Fastify + SQLite server spawn, server-side price enforcement, idempotency check, stock deduction, RBAC auth, and analytics (**4/4 passed**)
- [x] `@templateforge/server` DeepSeek AES-256-GCM & rate-limit tests (**3/3 passed**)
- [x] `@templateforge/build-agent` pairing auth, sandboxing & local hosting tests (**2/2 passed**)

## Phase 6: End-to-End Verification & Documentation (`tests/e2e`)
- [x] Playwright E2E tests covering Desktop Business MVP, Mobile Editor, and Section 23 E-Commerce MVP workflow (**3/3 passed**)
- [x] All 12 required documentation files created and up to date


## Kế hoạch template ecommerce nâng cao

**Đích phát triển.** Nâng cấp tuyến tạo template trong Studio và bộ xuất React, Fastify, SQLite. Bản demo Việt Nam dùng VND và tái sử dụng module hiện có. Dữ liệu dự án cũ có giá trị mặc định tương thích. Tính năng cần backend hiển thị trạng thái phù hợp trong bản tĩnh.

| Gói | Hạng mục | Tiêu chí nghiệm thu |
| --- | --- | --- |
| 1 | Đồng bộ đồ họa của trang chủ, danh mục, chi tiết, checkout và tài khoản. Thu gọn điều hướng mobile, đưa CTA chính vào danh mục, hiển thị ảnh bìa, trạng thái trống và dữ liệu mẫu đúng ngữ cảnh. | Preview và bản xuất hoạt động ở 320, 390, 1440 px. Điều hướng bàn phím và reduced motion hoạt động. Có ảnh đối chiếu trước và sau. |
| 2 | Củng cố Fastify ở bản xuất. Phân quyền theo chủ sở hữu, thu hồi phiên khi đăng xuất, giới hạn đầu vào và tài nguyên, header bảo mật, nhật ký có kiểm soát và chống spam theo điểm vào. | Kiểm thử trạng thái xác thực và phân quyền, phiên hết hạn hoặc thu hồi, dữ liệu ngoài schema, giới hạn tần suất và quy tắc chống spam. Bảo vệ DDoS ở lớp hạ tầng thuộc cấu hình vận hành. |
| 3 | Trung tâm trợ giúp và chính sách. Nội dung giao hàng, đổi trả, thanh toán, quyền riêng tư, điều khoản và cam kết cấu hình được. Phiếu hỗ trợ, lịch sử, phản hồi quản trị theo quyền và trạng thái. | Khách xem được chính sách và phiếu của mình. Nhân viên có quyền quản lý phiếu. Nội dung mẫu có thể thay thế theo thông tin bên bán. |
| 4 | Cá nhân hóa và săn sale. Đã xem gần đây, đề xuất cùng danh mục, tùy chọn xóa hoặc tắt. Trang ưu đãi, bộ đếm, thời gian bắt đầu/kết thúc và hạn mức được quyết định tại máy chủ. | Giá, tồn kho và hạn mức nhất quán khi checkout, kể cả hai yêu cầu đồng thời, gửi lại và qua mốc hết hạn. Bản export cũ vẫn đọc được. |
| 5 | Chatbot RAG. Kho tài liệu vận hành công khai, truy xuất cục bộ, trả lời có nguồn và chuyển sang hỗ trợ khi thiếu căn cứ. DeepSeek Chat Completions cấu hình bằng .env phía server. | Kiểm thử tài liệu có/không liên quan, chống lạm dụng, tài liệu nhạy cảm đứng ngoài chỉ mục, timeout và provider lỗi. Không xuất khóa hoặc dữ liệu tài khoản sang client. |
| 6 | SEO Google. URL sản phẩm ổn định, liên kết HTML, nội dung có thể crawl, canonical, metadata, sitemap, robots, Product và BreadcrumbList JSON-LD. | HTML của URL sản phẩm có nội dung khi tải trực tiếp, sitemap chỉ chứa URL công khai và dữ liệu có cấu trúc khớp với giá, tiền tệ và tồn kho thực tế. |
| 7 | VNPay 2.1.0 và checkout VND. Tạo tham chiếu và URL ở server, lưu giao dịch, phân biệt Return URL với IPN, đối soát chữ ký HMACSHA512, merchant, số tiền và trạng thái. | Kiểm thử fixture ký độc lập, callback sai số tiền, trùng và ngoài thứ tự, xử lý tồn kho/ưu đãi và luồng COD. Chứng nhận sandbox thật cần thông tin merchant và URL callback do môi trường triển khai cấp. |
| 8 | Kiểm tra bản xuất và vận hành. Hướng dẫn cấu hình .env, sao lưu, cập nhật và triển khai. | Chạy build, typecheck, Vitest và Playwright. Xuất cửa hàng mẫu mới và chạy qua các luồng có backend. Ghi rõ kết quả thử thiết bị và tích hợp ngoài. |

**Cách thực hiện.** Giao từng gói cho Antigravity CLI trong bản sao nguồn riêng. Với mỗi thay đổi, tạo kiểm thử tái hiện, triển khai, rồi kiểm tra diff và chạy kiểm thử độc lập. Phản hồi cho Antigravity bằng bằng chứng khi có lỗi. Chỉ đưa thay đổi đã kiểm tra vào nguồn chính.

**Tài liệu tích hợp.** [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Denial_of_Service_Cheat_Sheet.html), [DeepSeek Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/), [Google Search Central](https://developers.google.com/search/docs/specialty/ecommerce/include-structured-data-relevant-to-ecommerce), [VNPay 2.1.0](https://sandbox.vnpayment.vn/apis/docs/chuyen-doi-thuat-toan/changeTypeHash.html), [Luật thương mại điện tử](https://chinhphu.vn/?classid=1&docid=216503&orggroupid=1&pageid=27160), [Luật bảo vệ dữ liệu cá nhân](https://congbao.chinhphu.vn/van-ban/luat-so-91-2025-qh15-45578.htm).


### Kết quả kiểm tra bản xuất

- `npm run build` thành công ở workspace chính và bản xuất full-stack. Vitest đạt **67/67** và Playwright đạt **8/8** trong bản sao kiểm thử cùng mã nguồn.
- Bản xuất Folio & Field Việt Nam mở trang chủ, chi tiết, giỏ hàng và bảng điều khiển hỗ trợ. Chromium kiểm tra ở 320, 390 và 1440 px. Menu tại 390 px giảm từ 206 xuống 53 px. [Kết quả đo](test-results/ecommerce-agy/final-visual.json)
- Lượt kiểm tra tích hợp xác nhận giỏ hàng hiển thị đúng giá flash sale, URL VNPay chứa đúng số tiền và hủy thanh toán hoàn lại tồn kho cùng hạn mức đúng một lần. Luồng VNPay sử dụng chữ ký fixture và trình duyệt chặn điều hướng ra cổng thật. Đối soát với sandbox VNPay cần thông tin merchant và IPN HTTPS.
- Lượt gọi DeepSeek qua chatbot của bản xuất trả HTTP 200 với hai nguồn. Kiểm thử mô phỏng bao gồm thiếu khóa, timeout, giới hạn tần suất, phản hồi sai cấu trúc và chuyển sang hỗ trợ.
- Sitemap, canonical và dữ liệu có cấu trúc đã qua kiểm tra HTTP cục bộ. Đăng ký và theo dõi lập chỉ mục Google dùng domain triển khai. Giới hạn lưu lượng lên máy chủ được cấu hình ở reverse proxy khi triển khai. [Hướng dẫn vận hành](DEPLOYMENT.md#4-vận-hành-template-ecommerce-nâng-cao)
