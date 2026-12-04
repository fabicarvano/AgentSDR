# Remover conta do LinkedIn (design curto)

Branch `feat/remove-linkedin-account`, worktree `worktrees/remover-conta-linkedin`, a partir de `origin/main` (`c694b6b`, 0.5.3).

## Intenção e porquê
Hoje só existe "Desconectar conta": chama `account.delete` na Unipile e marca a linha como DISCONNECTED, mantendo-a. Não há como excluir uma conta, e uma conta com credencial expirada ou com a Unipile sem credencial no app fica presa (em produção, 01/12/2026, `fabiocarvano` ficou CONNECTED sem como sair). O usuário quer um botão "Remover conta" no front que desconecte na Unipile e apague a conta do app.

## Escopo (decisão do usuário)
Remover **a conta e os vínculos dela**. Leads, conexões, buscas e mensagens ficam, apenas sem conta associada (as FKs do banco já fazem isso).

## Abordagem escolhida (A, decisão do usuário)
Nova rota `DELETE /api/linkedin/accounts/[id]` + item de menu "Remover conta" em `AccountsClient.tsx`, disponível em qualquer status. Descartadas: estender `disconnect` (mistura duas ações) e remoção lógica (deixa a linha, conflita com `linkedinId` único ao reconectar).

## Comportamento
0. Só owner e admin (`requirePermission(ctx, { integrations: ["manage"] })`, decisão do usuário 04/12/2026); membro recebe 403.
1. Busca a linha por id no escopo da organização (`inOrg`); 404 se não existe.
2. Tenta apagar na Unipile (`deleteLinkedInAccount`, `account.delete`):
   - Sem credencial da Unipile no app (`PlatformNotConnectedError`), chave rejeitada (401/403), ou conta já inexistente na Unipile: segue e apaga só localmente, avisando.
   - Erro real da Unipile (ex.: 502) com a conta possivelmente viva: **não apaga**, devolve erro e pede nova tentativa (senão a sincronização poderia recriá-la).
3. Apaga a linha de `LinkedInAccount` numa transação. Efeitos pelo banco: `CampaignAccount` e `linkedin_account_connections` são apagados (CASCADE); `Connection`, `Lead` e `SearchQuery` ficam com a conta nula (SET NULL).
4. Front: confirmação dizendo o que será apagado e o que fica; ao concluir, a linha some da lista; se a remoção foi só local, mostra aviso para conferir na Unipile.

## Não objetivos
Apagar leads, conexões ou histórico do CRM; mudar `disconnect`; status próprio para credencial expirada; reconectar a Unipile.

## Ondas
- **Onda 1 (este design):** remover a conta. Os leads, conexões e buscas ficam com a conta nula.
- **Onda 2 (depois que a onda 1 for homologada, decisão do usuário 04/12/2026):** vincular esses leads sem conta a outra conta do LinkedIn. Fica fora desta entrega; será um design próprio (quais leads e conexões, em lote ou um a um, e o que fazer com o índice único `Connection_providerId_linkedinAccountId_key` ao mover). A onda 1 não apaga nada que impeça isso: só deixa `linkedinAccountId` nulo.

## Regras do projeto a cumprir
- Textos nos dois idiomas (`messages/{en,pt-BR}/settingsAccounts.json`, mesmo caminho e ordem); `AccountsClient.tsx` sem texto direto.
- Multi-tenancy: toda consulta e exclusão com `inOrg`/organizationId.
- Teste da rota (sucesso, 404, outra organização, Unipile sem credencial, Unipile com erro, conta já inexistente).
- `content/releases.json` (en e pt-BR) e `CHANGELOG.md` "Unreleased": item `new` na entrada em aberto, ou criar a próxima (0.5.4, `placeholder`).
- Portão: `tsc`, testes de catálogo, `eslint`, `i18n:literals`, via Docker, um `tsc` por vez.

## A definir pelo construtor
Nome exato das chaves i18n, formato do aviso de remoção local (toast ou texto na confirmação), e se a lista é atualizada por revalidação ou por remoção em memória.
