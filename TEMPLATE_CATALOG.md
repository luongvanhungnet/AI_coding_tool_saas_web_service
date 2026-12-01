# Template Catalog — TemplateForge E-Commerce & Business Studio

TemplateForge Studio registers **100 tested templates across 10 categories** in `packages/templates`, plus **8 E-Commerce Theme Presets** (`USE theme.<name>`).

## 1. Complete E-Commerce Store Templates (10) & Productivity Templates (5)
Every Complete Store Template is assembled deterministically via `applyCommands()` from reusable templates:

| Template ID | Name | Product Category Attributes |
|---|---|---|
| `project.ecommerce_store` | Full-Stack E-Commerce Store | `sku`, `category`, `price`, `stock`, `description` |
| `project.clothing_store` | Clothing & Fashion Store | `size` (`XS..XL`), `color`, `material` |
| `project.electronics_store` | Electronics Store | `brand`, `model`, `warranty` |
| `project.bookstore` | Online Bookstore | `author`, `publisher`, `isbn` |
| `project.grocery_store` | Grocery & Mini Supermarket | `unitWeight`, `origin` |
| `project.cosmetic_store` | Cosmetic & Beauty Store | `skinType`, `volume` |
| `project.furniture_store` | Furniture & Home Decor Store | `dimensions`, `material` |
| `project.food_store` | Food & Restaurant Ordering Store | `prepTime`, `dietary` |
| `project.handmade_store` | Handmade & Craft Store | `artisan`, `technique` |
| `project.digital_store` | Digital Product Store | `fileFormat`, `licenseType` |
| `project.expense_manager` | Expense Manager | Expense ledger, categories, CSV export |
| `project.inventory_manager` | Inventory Manager | SKU catalog & low-stock alerts |
| `project.todo_manager` | Task Manager | Priority checklist & completion bar |
| `project.customer_manager` | Customer Manager | CRM directory & status filter |
| `project.personal_finance` | Personal Finance Dashboard | Income & expense cashflow charts |

## 2. Theme Presets (`USE theme.<preset>`)
- `theme.minimal` — Clean monochrome zinc palette (`#18181b`)
- `theme.modern` — Indigo & cyan modern SaaS/storefront (`#4f46e5`)
- `theme.luxury` — Dark obsidian surface with gold accent (`#d4af37`)
- `theme.classic` — Royal navy & warm amber (`#1e3a8a`)
- `theme.dark` — High-contrast slate dark mode (`#6366f1`)
- `theme.colorful` — Vibrant pink & violet retail theme (`#ec4899`)
- `theme.professional` — Sky blue & teal enterprise palette (`#0284c7`)
- `theme.mobile_first` — High-touch emerald mobile storefront (`#059669`)

## 3. E-Commerce Templates & Section 5/8 Command Aliases (10 Core Modules + 45 Aliases)
- **`ecom.store_navbar`** (`navigation.header`, `navigation.mega_menu`, `navigation.breadcrumb`, `ecommerce.navbar`, `shop.navbar`)
- **`ecom.hero_banner`** (`marketing.flash_sale`, `marketing.bundle_offer`, `marketing.countdown`, `ecommerce.hero`, `shop.hero`)
- **`ecom.product_catalog`** (`product.grid`, `product.card`, `product.list`, `product.featured`, `product.best_seller`, `product.new_arrival`, `product.related`, `product.search`, `product.filter`, `product.wishlist`, `ecommerce.catalog`)
- **`ecom.product_detail`** (`product.detail`, `product.gallery`, `product.variants`, `product.specifications`, `ecommerce.product_detail`)
- **`ecom.cart_panel`** (`cart.standard`, `cart.drawer`, `cart.mini`, `cart.summary`, `cart.coupon`, `ecommerce.cart`)
- **`ecom.checkout_form`** (`checkout.standard`, `checkout.one_page`, `checkout.multi_step`, `checkout.guest`, `checkout.cash_on_delivery`, `checkout.bank_transfer`, `checkout.card_placeholder`, `checkout.ewallet_placeholder`, `shipping.flat_rate`, `shipping.free_threshold`, `shipping.region_based`, `shipping.pickup`, `ecommerce.checkout`)
- **`ecom.order_history`** (`customer.orders`, `customer.order_tracking`, `ecommerce.orders`)
- **`ecom.admin_orders`** (`admin.orders`, `admin.dashboard`, `admin.products`, `admin.inventory`, `admin.customers`, `admin.analytics`, `analytics.revenue_chart`, `analytics.top_products`, `analytics.order_status`, `analytics.customer_growth`, `ecommerce.admin_orders`)
- **`ecom.coupon_bar`** (`marketing.discount_codes`, `marketing.newsletter`, `admin.discounts`, `seo.meta`, `seo.structured_data`, `seo.sitemap`, `ecommerce.coupons`)
- **`ecom.product_reviews`** (`product.reviews`, `ecommerce.reviews`)

## 4. Customer Authentication Templates (`Auth` — 4)
- `auth.login_form` (`customer.login`, `ui.login`, `form.login`, `business.login`)
- `auth.register_form` (`customer.register`, `form.register`, `auth.signup`)
- `auth.profile_bar` (`customer.profile`, `customer.addresses`, `auth.user_bar`, `auth.session`)
- `auth.protected_section` (`auth.gate`, `auth.guard`)

## 5. Layout (12), UI (15), Data (13), Business (10), Visualization (4), Action (12), Device (5)
- **Layout**: `layout.page`, `layout.container`, `layout.row`, `layout.column`, `layout.grid`, `layout.card`, `layout.header`, `layout.sidebar` (`navigation.sidebar`), `layout.bottom_nav`, `layout.tabs`, `layout.modal`, `layout.divider`
- **UI**: `ui.heading`, `ui.text`, `ui.button`, `ui.input`, `ui.number_input`, `ui.textarea`, `ui.select`, `ui.checkbox`, `ui.switch`, `ui.date_picker`, `ui.badge`, `ui.image`, `ui.icon`, `ui.alert`, `ui.progress_bar`
- **Data**: `data.table`, `data.list`, `data.card_list`, `data.detail_view`, `data.crud_form` (`form.expense`), `data.search`, `data.filter`, `data.sort`, `data.pagination`, `data.csv_import`, `data.csv_export`, `data.backup`, `data.restore`
- **Business**: `business.summary_card` (`dashboard.summary`), `business.kpi_metric`, `business.status_tracker`, `business.category_manager`, `business.expense_tracker`, `business.income_tracker`, `business.inventory_list`, `business.task_tracker`, `business.customer_info`, `business.notes_board`
- **Visualization**: `chart.bar`, `chart.line`, `chart.pie`, `chart.summary_counter`
- **Action**: `action.navigate`, `action.open_modal`, `action.close_modal`, `action.create_record`, `action.update_record`, `action.delete_record`, `action.filter_data`, `action.calculate_sum`, `action.export_csv`, `action.import_csv`, `action.show_notification`, `action.reset_form`
- **Device**: `device.local_storage`, `device.camera`, `device.file_picker`, `device.share`, `device.notification`
