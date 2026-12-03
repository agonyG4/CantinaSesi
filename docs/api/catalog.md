# API de consulta ao cardápio

As consultas usam `GET` e não exigem login. Para criar ou alterar itens,
consulte a [administração do cardápio](catalog-administration.md).

## Produtos e categorias

| Rota | Resultado |
| --- | --- |
| `GET /api/v1/products` | Lista produtos disponíveis por padrão. |
| `GET /api/v1/products/{product_id}` | Retorna um produto ou `404 NOT_FOUND`. |
| `GET /api/v1/products/{id}/photo` | Retorna a foto em JPEG, se houver. |
| `GET /api/v1/categories` | Lista todas as categorias. |
| `GET /api/v1/categories/{category_id}` | Retorna uma categoria ou `404 NOT_FOUND`. |

Listas usam `{ "items": [...] }` e são ordenadas por nome, com o ID como
desempate. Uma categoria tem `id` e `name`.

Filtros opcionais de produtos:

| Parâmetro | Tipo | Efeito |
| --- | --- | --- |
| `category_id` | texto | Restringe os resultados a uma categoria. |
| `search` | texto | Busca por trecho do nome ou da descrição, sem diferenciar maiúsculas. |
| `include_unavailable` | booleano | Inclui produtos indisponíveis quando `true`. O padrão é `false`. |

```bash
curl 'http://127.0.0.1:8080/api/v1/products?category_id=category_snacks'
curl 'http://127.0.0.1:8080/api/v1/products?search=coxinha&include_unavailable=true'
```

Exemplo de resposta da listagem:

```json
{
  "items": [
    {
      "id": "product_brigadeiro",
      "name": "Brigadeiro",
      "description": "Doce de chocolate com granulado.",
      "price": 250,
      "category_id": "category_sweets",
      "available": true,
      "has_photo": false
    }
  ]
}
```

`price` é sempre um inteiro em centavos: `250` representa R$ 2,50.
`has_photo` indica se há uma imagem disponível na rota de foto.

A CLI usa os mesmos filtros. `products list --all` inclui indisponíveis
(`--include-unavailable` é um alias).

## Erros

Respostas de erro da API usam um código estável e uma mensagem.
`request_id`, quando presente, permite localizar a requisição nos registros.

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "the product with id 'product_missing' was not found",
    "request_id": "3b3..."
  }
}
```

| Código | HTTP | Significado |
| --- | --- | --- |
| `INVALID_QUERY` | `400` | Parâmetro inválido, como `include_unavailable=abc`. |
| `NOT_FOUND` | `404` | Recurso inexistente. |
| `INTERNAL_ERROR` | `500` | Falha interna. |

A API também serve a descrição OpenAPI 3.1 em `GET /api/openapi.json`,
sem interface interativa.
