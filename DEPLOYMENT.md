# Deployment & Self-Hosting Guide

Generated e-commerce websites and business applications are 100% standalone and require **zero dependency** on TemplateForge Studio or DeepSeek AI at runtime.

## 1. Exported Project Structure
Exporting a **Full-Stack ZIP** produces:
```text
exported-store/
  src/                     # React + TypeScript + Tailwind frontend source
  frontend/README.md       # Frontend layout overview
  backend/
    database/migrations/
      001_init.sql         # SQLite schema migration
    src/
      routes/commerce.mjs
      services/pricing.mjs
      middleware/auth.mjs
  server/
    index.mjs              # Fastify + node:sqlite full-stack server
    package.json
  public/assets/           # Exported project assets
  project.json             # Portable central project schema
  commands.txt             # Human-readable TXT command script
  template-lock.json       # Locked template versions
  .env.example             # Environment variable template (zero secrets)
  start.bat                # Windows 1-click full-stack startup script
  build.bat                # Windows production build script
  backup.bat               # Windows SQLite & project.json backup script
  README.md
  API_DOCS.md
  HOSTING_GUIDE.md
```

## 2. Running on Your Own Computer (Windows / macOS / Linux)
1. Unzip the exported Full-Stack ZIP.
2. On Windows, double-click `start.bat` (or run `npm install && npm run start:fullstack`).
3. Open `http://127.0.0.1:4000` in your browser.
4. To back up the SQLite database (`server/app-data.sqlite`) and `project.json`, run `backup.bat`.

## 3. Sharing on Local Wi-Fi (LAN) vs. Public Internet (CGNAT Notice)
- **Local Network (LAN)**: Set `HOST=0.0.0.0` before starting `node server/index.mjs` (or check **Allow LAN** in Studio's Publish -> Local Web Hosting panel). Devices on the same Wi-Fi can access `http://<your-lan-ip>:4000`.
- **Public Internet & CGNAT Limitation**: Many home ISPs use Carrier-Grade NAT (**CGNAT**), which blocks inbound router port-forwarding. For public e-commerce stores:
  - Deploy the exported folder to a lightweight Linux/Windows VPS (1 vCPU, 1–2 GB RAM) behind **Caddy** or **Nginx** with automatic Let's Encrypt HTTPS, OR
  - Use a secure outbound tunnel such as **Cloudflare Tunnel** (`cloudflared`) or **Tailscale Funnel**.

## 4. Vận hành template ecommerce nâng cao

Từ thư mục dự án, chạy `npm ci` và `npm run build` với Node.js 24. Sau đó xuất cửa hàng mẫu vào thư mục mới.

```powershell
npm run dsl:compile -- examples/ecommerce-advanced.dsl.md folio-vn fullstack
cd folio-vn
npm install
Copy-Item .env.example .env
npm run start:fullstack
```

Đặt `.env` ở thư mục gốc của bản xuất cạnh `package.json`. Máy chủ đọc tệp này khi khởi động và ưu tiên biến môi trường do dịch vụ cấp.

- **Quản trị.** Khi đưa cửa hàng lên môi trường phục vụ khách, đặt `NODE_ENV=production`, `AUTH_SECRET` ngẫu nhiên tối thiểu 32 ký tự, `STORE_ADMIN_EMAIL` và `STORE_ADMIN_PASSWORD` tối thiểu 12 ký tự cho lần khởi tạo. Một phiên bản xuất mới cần đăng nhập lại để tạo phiên có thể thu hồi.
- **VNPay.** Với cửa hàng VND, đặt `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET`, `VNPAY_PAYMENT_URL` và `VNPAY_RETURN_URL`. Đăng ký URL IPN công khai HTTPS tại `/api/payments/vnpay/ipn` với VNPay. IPN ký hợp lệ mới xác nhận thanh toán. Xử lý trạng thái cần đối soát trong cổng quản trị VNPay. [Đặc tả VNPay 2.1.0](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html)
- **Chatbot.** Đặt `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL` và `DEEPSEEK_BASE_URL` trên máy chủ. Cập nhật tài liệu công khai trong `server/support-docs/` và thông tin liên hệ trong `server/policies.json` trước khi chạy lại. [DeepSeek Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/)
- **SEO.** Đặt `SITE_URL` bằng origin chính thức, ví dụ `https://shop.example`. Kiểm tra `/sitemap.xml`, `/robots.txt` và đường dẫn sản phẩm trước khi gửi sitemap qua Search Console. [Google Search Central](https://developers.google.com/search/docs/specialty/ecommerce/designing-a-url-structure-for-ecommerce-sites)
- **Proxy và giới hạn.** Cho phép origin giao diện qua `STOREFRONT_ORIGIN` khi frontend và API dùng khác origin. Bật `TRUST_PROXY_LOOPBACK=true` khi có proxy TLS trên cùng máy và API chỉ nhận kết nối qua proxy đó. Áp dụng giới hạn yêu cầu ở reverse proxy cho các tuyến công khai và đăng nhập.
- **Sao lưu.** Dùng `backup.bat` sau khi dịch vụ dừng sạch và dữ liệu WAL được checkpoint. Để sao lưu trực tuyến, dùng SQLite `VACUUM INTO` với đích mới. Kiểm tra khả năng khôi phục trước khi dùng bản sao lưu.
- **Chính sách.** Điền thông tin bên bán, điều kiện giao nhận, đổi trả và kênh hỗ trợ thực tế trong cấu hình mẫu trước khi công bố.
