# API de administração do cardápio

As alterações exigem `Authorization: Bearer <token>`. **Equipe** (`canteen`)
e **administração** (`admin`) podem manter produtos; só a administração
pode criar e renomear categorias. As [consultas](catalog.md) são públicas.

## Produtos

| Rota | Ação |
| --- | --- |
| `POST /api/v1/products` | Cria um produto. Retorna `201`, o produto e o cabeçalho `Location`. |
| `PATCH /api/v1/products/{product_id}` | Atualiza os campos enviados. Retorna `200` com o produto. |
| `PATCH /api/v1/products/{product_id}/availability` | Recebe `{"available":false}` ou `true` e retorna o produto atualizado. |

Exemplo de criação:

```json
{
  "name": "Sanduíche natural",
  "description": "Pão integral, frango e salada",
  "price": 1200,
  "category_id": "category_snacks",
  "available": true
}
```

O servidor gera o ID. `available` é `true` se omitido; `price` é inteiro
em centavos, então `1200` significa R$ 12,00. O PATCH de edição aceita
`name`, `description`, `price` e `category_id`. Envie pelo menos um deles;
um texto vazio em `description` limpa a descrição. Produto ou categoria
inexistente retorna `404`.

Para tirar um produto do cardápio, marque-o como indisponível. Não há rota
de exclusão. Repetir a mesma alteração de disponibilidade não gera conflito.

### Foto do produto

No painel, escolha JPG, PNG ou WebP e clique em **Salvar foto**. O navegador
converte e reduz a imagem para JPEG. A API aceita JPEG de até 512 KiB:

- `PUT /api/v1/products/{id}/photo`: envie os bytes com
  `Content-Type: image/jpeg`, autenticado. Retorna o produto atualizado.
- `GET /api/v1/products/{id}/photo`: consulta pública da imagem. O campo
  `has_photo` sinaliza a presença da foto na resposta de produto.

## Categorias

- `POST /api/v1/categories`: envie `{"name":"Combos"}`. Retorna `201`,
  a categoria criada e o cabeçalho `Location`.
- `PATCH /api/v1/categories/{category_id}`: envie o novo `name`.
  Retorna `200` ou `404` se a categoria não existir.

Nomes de categorias são únicos, sem distinguir maiúsculas e ignorando
espaços nas pontas. Renomear para o próprio nome é permitido; usar nome de
outra categoria retorna `409 CATEGORY_NAME_CONFLICT`.

## Erros e armazenamento

| HTTP | Exemplos |
| --- | --- |
| `400` | `INVALID_REQUEST_BODY`: corpo inválido. |
| `401` | Token ausente, inválido ou expirado. |
| `403` | `FORBIDDEN` ou `ACCOUNT_INACTIVE`. |
| `404` | `NOT_FOUND`: produto ou categoria inexistente. |
| `409` | `CATEGORY_NAME_CONFLICT`. |
| `422` | `EMPTY_UPDATE`, `INVALID_PRODUCT_PRICE` ou outra falha de validação. |
| `500` | `INTERNAL_ERROR`: falha interna ou no armazenamento. |

A API iniciada normalmente guarda as alterações no diretório de dados local.
Veja [armazenamento e cópias de segurança](../operacao.md#dados-e-cópias-de-segurança).

## Exemplos pela CLI

Com `CANTINA_ACCESS_TOKEN` definido conforme o [guia de operação](../operacao.md#operar-pela-cli):

```bash
cargo run -p cantina-cli -- products create --name "Sanduíche natural" \
  --price-cents 1200 --category-id category_snacks
cargo run -p cantina-cli -- products update product_123 --price-cents 1300
cargo run -p cantina-cli -- products disable product_123
cargo run -p cantina-cli -- products enable product_123
cargo run -p cantina-cli -- categories create --name "Combos"
cargo run -p cantina-cli -- categories update category_123 --name "Lanches e combos"
```
