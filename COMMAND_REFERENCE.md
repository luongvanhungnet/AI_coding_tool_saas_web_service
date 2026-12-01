# Command Reference — TemplateForge Studio

Both the E-Commerce TXT shorthand and explicit structured commands compile to the same Zod-validated `CommandSchema` and execute atomically with full rollback on error.

## 1. E-Commerce TXT Shorthand Commands (Section 6)

```text
CREATE_STORE "My Fashion Shop"
USE theme.modern
USE navigation.header
USE product.grid
USE product.search
USE product.filter
USE cart.standard
USE checkout.standard
USE checkout.cash_on_delivery
USE shipping.flat_rate
USE customer.login
USE admin.dashboard
SET currency "VND"
SET primary_color "#2563EB"
SET product.grid.columns 4
SET product.grid.show_price true
SET shipping.flat_rate.amount 30000
ENABLE guest_checkout
DISABLE product.wishlist
```

| Shorthand Command | Description |
|---|---|
| `CREATE_STORE "<name>"` | Initializes a store project with the given name |
| `USE theme.<preset>` | Applies one of 8 theme presets: `minimal`, `modern`, `luxury`, `classic`, `dark`, `colorful`, `professional`, `mobile_first` |
| `USE page.<slug>` | Adds and selects a page (e.g. `USE page.checkout`) |
| `USE <templateId>` | Adds a template (or alias) to the active page (`TO "<page>"` optional) |
| `REMOVE <idOrTemplate>` | Removes a component by ID or template alias |
| `SET currency "<code>"` | Updates store currency (`USD`, `VND`, `EUR`, `GBP`, `JPY`, `SGD`) |
| `SET primary_color "<hex>"` | Updates store primary brand color |
| `SET <target>.<prop> <val>` | Updates a component property by component ID or template alias (automatically maps `snake_case` -> `camelCase`) |
| `MOVE <id> BELOW <target>` | Reorders a component on the page |
| `CONNECT <src> TO <target>` | Connects a component to a data collection or target |
| `ENABLE <feature>` / `DISABLE <feature>` | Toggles store features (`guest_checkout`, `local_storage`, `export.csv`) |

## 2. Explicit Structured & Text Commands

| Operation | Text Syntax |
|---|---|
| `CREATE_APP` | `CREATE_APP "NovaStore E-Commerce"` |
| `ADD_PAGE` | `ADD_PAGE "Product Details" ICON "Tag"` |
| `REMOVE_PAGE` | `REMOVE_PAGE "Product Details"` |
| `RENAME_PAGE` | `RENAME_PAGE "Dashboard" TO "Storefront"` |
| `ADD_TEMPLATE` | `ADD_TEMPLATE "ecom.product_catalog" TO "Storefront" AS "catalog_1" WITH {"columns":3}` |
| `REMOVE_TEMPLATE` | `REMOVE_TEMPLATE "catalog_1"` |
| `MOVE_TEMPLATE` | `MOVE_TEMPLATE "catalog_1" TO "Storefront" INDEX 0` |
| `UPDATE_PROPERTY` | `UPDATE_PROPERTY "catalog_1" columns 4` |
| `CONNECT_DATA` | `CONNECT_DATA "rev_card" TO "orders" FIELD "total" AGG "sum"` |
| `CONNECT_ACTION` | `CONNECT_ACTION "btn_1" ON "onClick" DO "action.navigate" WITH {"page":"Cart & Checkout"}` |
| `SET_THEME` | `SET_THEME "dark"` / `SET_PRIMARY_COLOR "#2563EB"` / `SET_CURRENCY "VND"` |
| `COLLECTION` / `FIELD` | `COLLECTION products "Products"` followed by `FIELD price number REQUIRED` |
