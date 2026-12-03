# Orders V1 — student checkout and canteen board

This slice is the operational core: a student sends an order, the cafeteria
staff sees it on the live board, advances its status, and the student tracks
the same order. The formal contract lives in the OpenAPI document served at
`GET /api/openapi.json`.

All order endpoints require a bearer token (`docs/api/authentication.md`).
Prices and totals are integers in **minor units (centavos)**: `1800` is
R$ 18,00.

## Status machine

Orders move through a small, explicit state machine. Anything else is
rejected with `409 INVALID_STATUS_TRANSITION`.

| From | Allowed next states |
| --- | --- |
| `pending` | `confirmed`, `cancelled` |
| `confirmed` | `preparing`, `cancelled` |
| `preparing` | `ready` |
| `ready` | `delivered` |
| `delivered` | — |
| `cancelled` | — |

Only `pending`, `confirmed`, `preparing` and `ready` are active; delivered and
cancelled orders leave the canteen board.

## `POST /api/v1/orders`

Creates an order for the authenticated student. The server resolves product
names and prices from the catalog; the client only sends identifiers and
quantities, so prices cannot be tampered with.

Request:

```json
{
  "items": [
    { "product_id": "product_hamburgao_duplo", "quantity": 2 }
  ],
  "payment_method": "canteen"
}
```

`payment_method` accepts `canteen` (the default for existing clients and orders),
`pix` (copy and paste), `pix_qr` (scan), `pix_demo` (fake key), and
`pix_qr_demo` (non-payable QR). It records the selected instructions. The demo
methods never record payment as received.
The canteen checks receipt of Pix before confirming the order.

Response `201 Created` (with a `Location` header):

```json
{
  "id": "order_1796137602988_0",
  "status": "pending",
  "total": 1800,
  "pickup_code": "WQ86",
  "student_id": "user_student_1",
  "items": [
    {
      "product_id": "product_hamburgao_duplo",
      "product_name": "Hamburgão duplo",
      "unit_price": 900,
      "quantity": 2
    }
  ]
}
```

Errors: `403` for non-student roles, `409 PRODUCT_UNAVAILABLE` for an unknown
or disabled product, `422 EMPTY_ORDER` / `422 INVALID_QUANTITY` for an invalid
payload.

## `GET /api/v1/orders/popular-products`

Public catalog ranking. Returns `{ "product_ids": [...] }` with up to eight
available products ordered by units sold in delivered orders.

## `GET /api/v1/orders/{id}`

Returns one order. Students may only read their own orders; canteen staff and
admins may read any order. The student app polls this endpoint while tracking
the current order.

## `GET /api/v1/orders`

Students list their own orders, newest first. Canteen staff and admins use the
canteen board instead and receive `403` here.

```json
{
  "items": [
    {
      "id": "order_1796137602988_0",
      "status": "pending",
      "total": 1800,
      "pickup_code": "WQ86",
      "student_id": "user_student_1",
      "items": [
        {
          "product_id": "product_hamburgao_duplo",
          "product_name": "Hamburgão duplo",
          "unit_price": 900,
          "quantity": 2
        }
      ]
    }
  ]
}
```

The response never contains another student's orders: the student identity is
taken from the bearer token, not from a query parameter.

## `GET /api/v1/canteen/orders`

Canteen staff and admins only. Lists active orders (pending through ready),
oldest first. Pass `closed_since_ms` (Unix timestamp in milliseconds) to also
include delivered and cancelled orders closed since that instant. Each order
includes `created_at_ms`, `payment_verified`, and `closed_at_ms` when available.

```json
{
  "items": [
    {
      "id": "order_1796137602988_0",
      "status": "ready",
      "total": 1800,
      "pickup_code": "WQ86",
      "student_id": "user_student_1",
      "student_name": "Ana Souza",
      "items": [
        {
          "product_id": "product_hamburgao_duplo",
          "product_name": "Hamburgão duplo",
          "unit_price": 900,
          "quantity": 2
        }
      ]
    }
  ]
}
```

`student_name` is omitted when the account cannot be resolved; a missing name
never hides the order from the staff.

## `PATCH /api/v1/canteen/orders/{id}/status`

Canteen staff and admins only. Advances an order along the state machine:

```json
{ "status": "preparing" }
```

Staff can send `"payment_verified": true` when moving to `confirmed` or
`delivered` after checking receipt. The transition and verification are saved
together.

Response `200` with the updated order. Errors: `404 NOT_FOUND`,
`409 INVALID_STATUS_TRANSITION`, `422 INVALID_ORDER_STATUS` for an unknown
value.

## Example

```bash
TOKEN=$(curl -s -X POST http://127.0.0.1:8080/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"ana@example.com","password":"StudentDemo!2026"}' \
  | jq -r .access_token)

curl -s http://127.0.0.1:8080/api/v1/orders \
  -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"items":[{"product_id":"product_hamburgao_duplo","quantity":2}]}'
```

Canteen staff use the same login with the `cantina@example.com` demo account
(or a real canteen account) and then call `/api/v1/canteen/orders`.

## Frontend

* Student checkout: `frontend/pages/cart.js`.
* Order tracking and history: `frontend/pages/orders.js` (real sessions read
  `GET /api/v1/orders`; demo sessions keep everything in `localStorage`).
* Canteen board and catalog editor: `frontend/pages/canteen.js`.
* Demo accounts (token prefixed with `local:`) still keep orders in
  `localStorage`; real sessions always use the API.

### Retirada no balcão

A equipe autenticada pode buscar pedidos prontos pelo código ou pelo nome do
aluno no painel da cantina. A busca por nome não é pública. Confirme a
identidade e confira os itens antes de registrar a entrega, especialmente
quando houver nomes parecidos. Pedidos feitos pelo responsável aparecem
no nome do aluno vinculado.
