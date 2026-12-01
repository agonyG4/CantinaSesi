# Operação da Cantina SESI

## Preparar o servidor

Em um teste local, `cargo run -p cantina-api` inicia a API com o catálogo e as contas de demonstração. Use as contas descritas em [Autenticação](api/authentication.md) para testar nos dois lados do balcão. Para conectar a escola, configure uma conta própria de administração e um código de inscrição separado. Os campos estão em [.env.example](../.env.example).

Preencha `CANTINA_ADMIN_EMAIL`, `CANTINA_ADMIN_PASSWORD` e `CANTINA_STUDENT_SIGNUP_CODE` em um arquivo `.env` privado, usando aspas para valores especiais. A API lê essas variáveis do ambiente. Carregue o arquivo antes de iniciar pela primeira vez ou após um reinício.

```bash
set -a
source ./.env
set +a
./scripts/serve-lan.sh start
```

Distribua o código de cadastro aos alunos autorizados. O formulário em `/cadastro` pede nome, e-mail, matrícula, código e senha. A matrícula deve ser única e pode conter letras, números e hífens. O aluno entra por e-mail. A escola distribui o código de acesso, e o servidor verifica se o código corresponde e se a matrícula está disponível.

Dados de cardápio, pedidos e contas de aluno ficam em `.run/data` por padrão. Configure `CANTINA_DATA_DIR` com um caminho absoluto para manter o mesmo armazenamento ao mudar o diretório de execução. Uma instância da API usa esse diretório por vez. Após a primeira configuração de um administrador próprio, esse diretório exige a senha administrativa no ambiente em cada reinício. As senhas de alunos são armazenadas como hashes Argon2id. Sessões expiram ao reiniciar a API e os usuários entram novamente. Para acesso fora de um ambiente local de testes, configure HTTPS no proxy que serve o site.

## Operar no navegador

- O aluno escolhe os itens, envia o pedido e acompanha o status em **Meus pedidos**.
- A equipe abre **Equipe da cantina** no rodapé, entra em `/cantina` e acompanha a fila atualizada automaticamente.
- Em **Gerenciar cardápio**, a equipe cadastra produtos e altera nome, preço, descrição, categoria e disponibilidade.
- A equipe confirma o pedido, inicia o preparo, marca como pronto e registra a entrega quando o aluno mostra o código. O pagamento é feito no balcão.

## Operar pela CLI

Abra um shell e use o e-mail da conta de administração. O comando solicita a senha sem exibi-la. Os exemplos com extração de token usam `jq`.

```bash
export CANTINA_ACCESS_TOKEN="$(
  cargo run -q -p cantina-cli -- --format json auth login --email cantina@escola.example |
    jq -er .access_token
)"
cargo run -q -p cantina-cli -- categories list
cargo run -q -p cantina-cli -- categories create --name "Combos"
cargo run -q -p cantina-cli -- products create --name "Pão de mel" \
  --description "Coberto com chocolate" --price-cents 850 --category-id category_sweets
cargo run -q -p cantina-cli -- products list --all
cargo run -q -p cantina-cli -- orders list
```

Use o ID completo mostrado por `orders list` nos comandos `orders show ID`, `orders confirm ID`, `orders prepare ID`, `orders ready ID` e `orders deliver ID`. `orders cancel ID` se aplica a pedidos recebidos ou confirmados. Use `--format json` para ler as respostas em scripts e `--api-url` para conectar a outra instância.

```bash
cargo run -q -p cantina-cli -- auth logout
unset CANTINA_ACCESS_TOKEN
```
