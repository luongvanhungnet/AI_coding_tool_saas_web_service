# Atelier North

A store for desk and workspace essentials. Includes sample inventory, product details, a cart, promo codes, cash-on-delivery checkout, customer accounts, order history and merchant administration.

```dsl
START project.ecommerce_store "Atelier North"
USE theme.modern
SET primary_color "#235347"
SET ec_hero.badge "The Workspace Collection"
SET ec_hero.headline "Make room for better work"
SET ec_hero.subtitle "Thoughtful tools for a more comfortable and organized desk."
SET ec_hero.ctaLabel "See your cart"
SET ec_catalog.title "Workspace essentials"
SEED products [{"id":"desk_mat","sku":"AN-101","name":"Felt Desk Mat","category":"Workspace","price":39,"stock":30,"description":"Dense recycled felt with a non-slip backing."},{"id":"task_light","sku":"AN-102","name":"Pivot Task Lamp","category":"Workspace","price":89,"stock":14,"description":"Adjustable aluminum lamp with warm and cool light settings."},{"id":"laptop_stand","sku":"AN-103","name":"Oak Laptop Stand","category":"Accessories","price":62,"stock":18,"description":"Solid oak riser with room for cable routing."},{"id":"cable_set","sku":"AN-104","name":"Cable Organizer Set","category":"Accessories","price":18,"stock":45,"description":"Reusable clips and ties for a tidy workspace."}]
SEED orders []
SEED reviews []
SET ec_checkout.title "Delivery details"
SET ec_checkout.codOnly true
SET ec_login.enableDemoAccount false
SET ec_login.demoPassword ""
SET ec_admin_gate.lockedMessage "Sign in with your store administrator account."
```
