# Folio & Field Việt Nam

Cửa hàng sách mẫu bằng tiếng Việt. Giá và số tiền thanh toán được biểu thị bằng VND.

```dsl
START project.ecommerce_store "Folio & Field Việt Nam"
LOOK cinematic
DEMO books
SET_THEME mode=dark currency=VND locale=vi-VN primaryColor=#a38b60 accentColor=#e9ce94
SET ec_hero.badge "Bộ sưu tập chọn lọc"
SET ec_hero.headline "Tìm cuốn sách dành cho bạn"
SET ec_hero.subtitle "Truyện, tản văn và sổ tay cho những giờ đọc yên tĩnh."
SET ec_hero.ctaLabel "Khám phá sách"
SET ec_hero.ctaPage "Storefront"
SET ec_hero.promoHint "Mã SAVE10 giảm 10%"
SET ec_catalog.title "Sách chọn lọc"
SEED products [{"id":"folio_stories","sku":"FF-101","name":"Bờ biển yên tĩnh","price":189000,"stock":22,"description":"Tuyển tập truyện ngắn hư cấu lấy bối cảnh bên bờ biển."},{"id":"folio_journal","sku":"FF-102","name":"Sổ tay người đọc","price":139000,"stock":38,"description":"Sổ ghi chú để lưu những câu văn và ý tưởng đáng nhớ."},{"id":"folio_essay","sku":"FF-103","name":"Giữa những kệ sách","price":219000,"stock":15,"description":"Tản văn có minh họa về thư viện và những người gìn giữ chúng."}]
SEED coupons [{"id":"folio_welcome","code":"SAVE10","type":"percent","value":10,"minOrder":0,"active":true}]
SEED orders []
SEED reviews [{"id":"folio_reader_1","productId":"folio_stories","author":"An","rating":5,"comment":"Các truyện ngắn dễ đọc và có không khí rất riêng.","createdAt":"2026-11-20"}]
SET ec_cart.title "Giỏ hàng"
SET ec_checkout.title "Giao hàng và thanh toán"
SET ec_login.enableDemoAccount false
SET ec_login.demoPassword ""
SET ec_admin_gate.lockedMessage "Đăng nhập bằng tài khoản quản trị của cửa hàng."
```
