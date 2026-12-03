# API de autenticação e contas

O login emite um token opaco. Para chamar uma rota protegida, inclua
`Authorization: Bearer <token>`. O servidor consulta a sessão e verifica o
perfil; o cliente não escolhe seu próprio perfil.

| Perfil | Acesso |
| --- | --- |
| `student` | Pedidos atribuídos ao aluno e convite para o responsável. |
| `guardian` | Pedidos feitos pela própria conta para o aluno vinculado. |
| `canteen` | Busca e entrega no balcão e manutenção de produtos. |
| `admin` | Administração de alunos, categorias e pedidos, além das funções da equipe. |

## Cadastro e sessão

| Rota | Acesso | Resposta |
| --- | --- | --- |
| `POST /api/v1/auth/register` | Público | `201` com a conta do aluno criada. |
| `POST /api/v1/auth/login` | Público | `200` com token, vencimento e perfil. |
| `POST /api/v1/auth/refresh` | Sessão válida | `200` no mesmo formato que o login, com novo token. |
| `POST /api/v1/auth/logout` | Sessão válida | `204`; revoga o token apresentado. |
| `GET /api/v1/auth/me` | Sessão válida | `200` com os dados da conta. |

O cadastro de aluno aceita `name`, `email`, `student_id` (matrícula),
`password` e `student_kind` opcional: `"child"` permite retirada pelo nome;
`"teen"` é o padrão. E-mail ou matrícula em uso retornam `409`; campos
inválidos, `422`. Para entrar, faça login depois do cadastro.

Exemplo com uma conta de [demonstração local](../operacao.md#acessos-de-demonstração):

```bash
curl -s http://127.0.0.1:8080/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ana@example.com","password":"StudentDemo!2026"}'
```

Resposta:

```json
{
  "access_token": "<token opaco>",
  "token_type": "Bearer",
  "expires_at_epoch_seconds": 1796137602,
  "user": {
    "id": "user_student_1",
    "name": "Ana Silva",
    "email": "ana@example.com",
    "role": "student",
    "status": "active"
  }
}
```

`auth/me` devolve só o objeto da conta. O e-mail de login é normalizado
(removem-se espaços nas pontas e converte-se para minúsculas). Senha errada e
e-mail desconhecido retornam o mesmo `401 INVALID_CREDENTIALS`. As respostas
que contêm o token não devem ser guardadas em cache.

## Vínculo de responsável

- `POST /api/v1/auth/guardian-invite`: exige aluno com matrícula cadastrada.
  Retorna `code` e `expires_in_seconds`. O código vale por 15 minutos, é de
  uso único e é invalidado quando o aluno gera outro.
- `POST /api/v1/auth/register-guardian`: rota pública de cadastro. Envie
  `name`, `email`, `password`, `student_id` (matrícula) e `invite_code`.
  A matrícula deve ser da conta que emitiu o convite. Retorna `201`.
  Vínculo inválido retorna `422 INVALID_GUARDIAN_LINK`; se já houver
  responsável vinculado ao aluno, retorna `409 GUARDIAN_ALREADY_LINKED`.
- `GET /api/v1/auth/guardian-child`: retorna `name` e `student_id` do aluno
  vinculado à conta de responsável.
- `GET /api/v1/auth/guardian`: como aluno, consulta `name` e `email` do
  responsável vinculado, ou recebe `204` se não houver.

A conta vinculada determina o aluno do pedido; a API de pedidos não aceita
escolher outro aluno por parâmetro. Não compartilhe o código de vínculo em
público.

## Matrícula e turma

A matrícula pode ser informada no cadastro inicial. Depois disso, apenas
a administração pode alterar matrícula e turma, pela aba **Alunos** ou pela
API: `GET /api/v1/admin/students` e `PATCH /api/v1/admin/students/{id}`.
O PATCH aceita `student_id` (matrícula) e `class_name` (pode ser nulo).
O ID interno da conta não muda, preservando pedidos e vínculos.

## Validade e revogação

As senhas são protegidas com Argon2id. A sessão fica em memória e armazena
apenas a impressão digital SHA-256 do token aleatório, não o token original.
A renovação é atômica e de uso único: assim que o novo token é emitido, o
anterior deixa de funcionar. Em duas renovações simultâneas com o mesmo token,
só uma pode ser concluída. Reiniciar a API encerra as sessões existentes.

| Variável | Padrão | Significado |
| --- | --- | --- |
| `CANTINA_SESSION_IDLE_TTL_SECONDS` | `1800` (30 min) | Inatividade máxima. |
| `CANTINA_SESSION_ABSOLUTE_TTL_SECONDS` | `28800` (8 h) | Duração máxima da sessão, mesmo em uso. |

Os valores devem ser positivos; o limite absoluto deve ser maior ou igual
ao de inatividade.

## Erros e CLI

| Código | HTTP | Significado |
| --- | --- | --- |
| `INVALID_REQUEST_BODY` | `400` | Corpo inválido ou ausente. |
| `AUTHENTICATION_REQUIRED` | `401` | Cabeçalho Bearer ausente ou malformado. |
| `INVALID_ACCESS_TOKEN` | `401` | Token inválido, revogado ou substituído. |
| `SESSION_EXPIRED` | `401` | Sessão expirada. |
| `ACCOUNT_INACTIVE` | `403` | Conta desativada. |
| `FORBIDDEN` | `403` | Perfil sem permissão. |

A API usa o [formato de erro compartilhado](catalog.md#erros). A resposta
`401` de uma rota protegida solicita autenticação com
`WWW-Authenticate: Bearer`.

A CLI aceita a senha pelo prompt (sem exibi-la) ou pela entrada padrão com
`--password-stdin`. Para as rotas seguintes, passe `--token "$TOKEN"` ou
defina `CANTINA_ACCESS_TOKEN` no terminal. Se executar `auth refresh`,
substitua o token que estava usando. Veja [exemplos da CLI](../operacao.md#operar-pela-cli).
