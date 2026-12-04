# Site changes for the CNPJ provider (doc.agentsdr.ia.br)

A list only: nothing here is published. Apply it to the site pages when the CNPJ provider ships.

## Page: integracoes/enriquecimento

- Change "16 provedores" to "17 provedores" (description, intro and the table heading).
- Add a table row for **CNPJ** (no account, no credentials, no "Connect account" step).
- Add the section below.

Suggested text (pt-BR):

> ### CNPJ
>
> O provedor **CNPJ** consulta os dados públicos de uma empresa brasileira na Receita Federal. Ele não precisa de conta nem de chave: não há nada para conectar e não há cobrança. Escolha **CNPJ** no catálogo e depois **Consultar CNPJ**.
>
> A consulta vai primeiro à Minha Receita. A BrasilAPI só é consultada quando a Minha Receita demora demais, não responde, ou devolve erro 429 ou 5xx. Se a Minha Receita disser que o CNPJ não existe, essa resposta vale. As duas fontes são serviços públicos, sem garantia de disponibilidade.

## Page: leads/tabelas (Planilhas)

- Change "16 provedores" to "17 provedores" (enrichment text and the link card in the overview).
- Add to the provider list, under a "Cadastro de empresas brasileiras" group: **CNPJ** (sem conta): **Consultar CNPJ**.
- Add a row to the typical-outputs table: Consultar CNPJ | CNPJ | razão social, nome fantasia, situação cadastral, CNAE principal, endereço, telefones, e-mail, Simples e MEI, sócios.
- Add the section below.

Suggested text (pt-BR):

> ### Consultar CNPJ
>
> 1. Ligue a entrada **CNPJ** a uma coluna de texto ou número. Pode ter pontos, barra e traço ou não, e aceita letras (o CNPJ alfanumérico, em vigor desde julho de 2026).
> 2. Marque pelo menos um campo de saída, como nos outros provedores.
> 3. A célula mostra **Found** (encontrado) ou **Not found** (não encontrado). Se as duas fontes estiverem fora do ar, mostra um erro e você pode tentar de novo. Uma célula vazia é pulada. Um CNPJ com formato ou dígito verificador errado não é consultado e mostra o erro "Invalid CNPJ: wrong format or check digit".
>
> **Abrir a célula.** Ao abrir a célula, a aba **Response** mostra todos os 48 campos e as listas `socios` (sócios), `cnaes_secundarios` e `regime_tributario`. Qualquer linha da árvore pode virar coluna, inclusive uma linha dentro de uma lista: por exemplo, `socios` → `0` → `nome_socio` cria uma coluna com o nome do primeiro sócio.

## Page: leads/tabelas, section Funções (Normalizar CNPJ)

- Remove the sentence saying alphanumeric CNPJs are not supported.
- Suggested text (pt-BR): "A ação aceita também o CNPJ alfanumérico (letras nas 12 primeiras posições, em vigor desde julho de 2026) e confere os dígitos verificadores pela regra oficial. Um texto como `CNPJ 11.222...` continua sendo lido pelos dígitos."

## Page: configuration (self-hosting), if the site mirrors it

- Two optional variables: `CNPJ_PRIMARY_BASE_URL` (default `https://minhareceita.org`) and `CNPJ_FALLBACK_BASE_URL` (default `https://brasilapi.com.br`).
