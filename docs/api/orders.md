# Orders V1 — student checkout and canteen board

This slice is the operational core: a student sends an order, the cafeteria
staff sees it in the pickup queue, records handoff, and the student tracks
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
| `ready` | `delivered`, `cancelled` |
| `delivered` | — |
| `cancelled` | — |

Orders are ready for pickup immediately. Existing open orders stored with
older preparation statuses are read as `ready`, with their codes preserved.

## `POST /api/v1/orders`

Creates an order for the authenticated student, administrator or guardian’s
linked student. The server resolves product names and prices from the catalog;
the client only sends identifiers and quantities, so prices cannot be tampered
with.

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
The canteen checks receipt of real payment at pickup.

Response `201 Created` (with a `Location` header):

```json
{
  "id": "order_1796137602988_0",
  "status": "ready",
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

Errors: `403` for roles without customer checkout access, `409 PRODUCT_UNAVAILABLE` for an unknown
or disabled product, `422 EMPTY_ORDER` / `422 INVALID_QUANTITY` for an invalid
payload.

## `GET /api/v1/orders/popular-products`

Public catalog ranking. Returns `{ "product_ids": [...] }` with up to eight
available products ordered by units sold in delivered orders.

## `GET /api/v1/orders/{id}`

Returns one order. Students may read orders for them; guardians may read orders they submitted.
Administrators may read any order. Counter staff use the pickup lookup instead.

## `GET /api/v1/orders`

Students and guardians list orders they can see, newest first. Canteen staff and admins use the
canteen board instead and receive `403` here.

```json
{
  "items": [
    {
      "id": "order_1796137602988_0",
      "status": "ready",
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

Administrators only. Lists orders awaiting pickup,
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

Administrators only. Records pickup or cancels an open order by internal ID:

```json
{ "status": "delivered", "payment_verified": true }
```

Staff can send `"payment_verified": true` when moving to `delivered` after checking receipt. The transition and verification are saved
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

## Retirada no balcão

O painel aceita o código exato do pedido ou o nome de uma criança.

- `POST /api/v1/canteen/pickup/lookup`: recebe `{"code":"WQ86"}` e retorna
  somente o pedido pronto correspondente. Não pesquisa nomes nem devolve resultados parciais.
- `POST /api/v1/canteen/pickup/search`: recebe `{"name":"Ana"}` e retorna até 20
  pedidos prontos de alunos marcados como **criança** cujo nome contenha o texto
  (sem diferenciar maiúsculas ou acentos). Pedidos de adolescentes não aparecem
  nessa busca.
- `POST /api/v1/canteen/pickup/deliver`: recebe o código do pedido escolhido e
  registra a entrega. Envie `payment_verified: true` somente após conferir um
  recebimento real. Pix de apresentação não registra recebimento.
- Todos exigem sessão de cantina ou administrador. Código inexistente, duplicado
  ou de pedido encerrado retorna `404`; tentativas têm limite por conta.
- A listagem e as operações por ID da CLI ficam restritas à administração.
