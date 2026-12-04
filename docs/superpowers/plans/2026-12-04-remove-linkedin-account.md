# Remover conta do LinkedIn: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um item "Remover conta" no menu da conta do LinkedIn que apaga a conta na Unipile e no app, mantendo leads, conexões e buscas sem conta.

**Architecture:** Uma função de orquestração pura e testável (`removeAccount`) decide entre "removida", "removida só no app" e "erro da Unipile", recebendo as duas operações por injeção. Uma rota `DELETE` a chama com as operações reais (`deleteLinkedInAccount` e `db.delete`). O front chama a rota pelo menu da linha. As FKs do banco já limpam os vínculos.

**Tech Stack:** Next.js 16, Drizzle, next-intl, bun test (`bun test --conditions=react-server`), Docker `oven/bun:1.3.14-alpine` (o host não tem Bun).

**Spec:** `docs/superpowers/specs/2026-12-04-remove-linkedin-account-design.md`

## Global Constraints

- Trabalhar só em `worktrees/remover-conta-linkedin` (branch `feat/remove-linkedin-account`). Nada de push nem PR sem o OK do usuário.
- Toda consulta e exclusão com `inOrg(linkedInAccounts)`; conta de outra organização responde 404 (`accountNotFoundResponse()`).
- Texto de interface só por chave, nos dois idiomas, mesmo caminho e mesma ordem: `messages/en/settingsAccounts.json` e `messages/pt-BR/settingsAccounts.json`, namespace `settingsAccounts.linkedin.row`. pt-BR: "você", botão em infinitivo sem ponto final.
- Sem JavaScript novo: só `.ts`/`.tsx`. Comentários de código e commits em inglês; sem menção a IA além da linha `Co-Authored-By` exigida.
- Git: usuário `fabicarvano <fabio.carvano@gmail.com>`.
- Um `tsc` por vez, nunca durante um `docker build` (a VPS mata por memória).
- Novidades: item `new` em `content/releases.json` (en e pt-BR) e linha em "Unreleased" do `CHANGELOG.md`.
- Unipile com erro real **não apaga** a linha; sem credencial ou conta inexistente na Unipile apaga só no app.

## Review Focus

- Conta de outra organização: 404 e nada apagado (teste da rota não é viável sem banco; a função pura não vê organização, então a garantia é o `inOrg` na rota, conferida na revisão).
- Unipile responde erro (502) e ainda lista a conta: a linha **permanece** e a rota responde 502 (testado na Task 1).
- Unipile sem credencial (`PlatformNotConnectedError`): a linha é apagada e a resposta marca `localOnly: true` (testado na Task 1).
- Conta já DISCONNECTED ou expirada: o item de menu aparece e a remoção funciona (Task 3: o item não depende de `connected(account)`).
- Duplo clique no item: o botão fica desabilitado enquanto remove (Task 3), e uma segunda chamada recebe 404 sem efeito.

---

### Task 1: Orquestração da remoção (função pura)

**Files:**
- Create: `src/lib/linkedin/removeAccount.ts`
- Test: `src/lib/linkedin/removeAccount.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type RemoveAccountOutcome =
    | { kind: "removed" }
    | { kind: "removed_local_only" }
    | { kind: "unipile_error"; error: unknown };
  export async function removeAccount(deps: {
    deleteRemote: () => Promise<void>;
    deleteLocal: () => Promise<void>;
    isNotConnectedError: (error: unknown) => boolean;
  }): Promise<RemoveAccountOutcome>;
  ```

- [ ] **Step 1: Write the failing tests** em `removeAccount.test.ts` (importar de `bun:test`, como `staleAccounts.test.ts`). Com fakes que registram a ordem das chamadas:
  - `"deletes remotely, then locally"`: `deleteRemote` resolve → `deleteLocal` chamado depois; resultado `{ kind: "removed" }`.
  - `"deletes only locally when Unipile is not connected"`: `deleteRemote` lança `new Error("x")` e `isNotConnectedError` devolve `true` → `deleteLocal` chamado; `{ kind: "removed_local_only" }`.
  - `"keeps the row when Unipile fails"`: `deleteRemote` lança e `isNotConnectedError` devolve `false` → `deleteLocal` **não** chamado; `{ kind: "unipile_error", error }` com o mesmo erro.
  - `"propagates a local delete failure"`: `deleteLocal` lança → `removeAccount` rejeita com esse erro.
- [ ] **Step 2: Run to verify it fails**
  Run: `docker run --rm -v "$PWD":/app -w /app oven/bun:1.3.14-alpine sh -c 'bun install --frozen-lockfile && bun test --conditions=react-server src/lib/linkedin/removeAccount.test.ts'`
  Expected: FAIL (módulo inexistente).
- [ ] **Step 3: Implement `removeAccount`** conforme a interface. Um comentário em inglês explica por que um erro real da Unipile não apaga (a sincronização poderia recriar a conta).
- [ ] **Step 4: Run the test** (mesmo comando). Expected: PASS, 4 testes.
- [ ] **Step 5: Commit**
  ```bash
  git add src/lib/linkedin/removeAccount.ts src/lib/linkedin/removeAccount.test.ts
  git commit -m "feat(linkedin): add removeAccount orchestration"
  ```

### Task 2: Rota `DELETE /api/linkedin/accounts/[id]`

**Files:**
- Modify: `src/app/api/linkedin/accounts/[id]/route.ts` (hoje só tem `PATCH`; acrescentar `DELETE` no mesmo padrão `withLinkedinOrg`, sem mexer no `PATCH`)

**Interfaces:**
- Consumes: `removeAccount` (Task 1); `deleteLinkedInAccount(unipileAccountId: string)` de `@/services/unipile.service`; `isPlatformNotConnectedError` de `@/lib/platform/credentials`; `inOrg`, `linkedInAccounts`, `accountNotFoundResponse`, `serializeError` como no `disconnect/route.ts`.
- Produces: `DELETE` responde `{ ok: true, localOnly: boolean }` (200), `{ ok: false, error }` com 404 (via `accountNotFoundResponse`) ou 502 em `unipile_error` (log `[remove-account]` com `serializeError`, sem segredo), 500 em erro local.

- [ ] **Step 1: Implement `DELETE`**: buscar `{ id, linkedinId }` com `inOrg` + `eq(id)` (404 se não houver); chamar `removeAccount` com `deleteRemote: () => deleteLinkedInAccount(account.linkedinId)`, `deleteLocal: () => db.delete(linkedInAccounts).where(and(inOrg(linkedInAccounts), eq(linkedInAccounts.id, id)))` e `isNotConnectedError: isPlatformNotConnectedError`; mapear o resultado como descrito. O comentário no topo da rota explica o que é apagado e o que fica.
- [ ] **Step 2: Typecheck**
  Run: `docker run --rm -v "$PWD":/app -w /app oven/bun:1.3.14-alpine sh -c 'bun install --frozen-lockfile && bunx tsc --noEmit'`
  Expected: 0 erros.
- [ ] **Step 3: Conferir as FKs** lendo `db/schema.sql` (`CampaignAccount` e `linkedin_account_connections` com `ON DELETE CASCADE`; `Connection`, `Lead`, `SearchQuery` com `SET NULL`) e confirmar que nenhuma outra tabela referencia `"LinkedInAccount"` sem `ON DELETE` permissivo: `grep -n 'REFERENCES "LinkedInAccount"' db/schema.sql`. Se achar uma FK `NO ACTION`/`RESTRICT`, parar e avisar o usuário.
- [ ] **Step 4: Commit**
  ```bash
  git add "src/app/api/linkedin/accounts/[id]/route.ts"
  git commit -m "feat(linkedin): add DELETE route to remove an account"
  ```

### Task 3: Item "Remover conta" no front e textos

**Files:**
- Modify: `src/components/linkedin/AccountsClient.tsx` (componente da linha, perto de `disconnect`, linhas ~360-490)
- Modify: `messages/en/settingsAccounts.json`, `messages/pt-BR/settingsAccounts.json` (em `linkedin.row`, logo depois de `disconnectFailed`)

**Interfaces:**
- Consumes: `DELETE /api/linkedin/accounts/:id` → `{ ok: boolean; localOnly?: boolean }`.
- Produces: chaves `row.removeAccount`, `row.removeConfirm` (`{name}`), `row.removeFailed`, `row.removedLocalOnly`.

- [ ] **Step 1: Add the keys** nos dois idiomas, mesma ordem:
  - en: `"removeAccount": "Remove account"`; `"removeConfirm": "Remove {name}? The account is deleted from Unipile and from AgentSDR, and its campaign links and 1st-connection list are removed. Leads, connections and searches stay, with no account."`; `"removeFailed": "Could not remove the account. Try again."`; `"removedLocalOnly": "The account was removed from AgentSDR. Unipile could not be reached, so check that it is gone there."`
  - pt-BR: `"Remover conta"`; `"Remover {name}? A conta é apagada do Unipile e do AgentSDR, e os vínculos com campanhas e a lista de 1ª conexões são removidos. Leads, conexões e buscas ficam, sem conta."`; `"Não foi possível remover a conta. Tente de novo."`; `"A conta foi removida do AgentSDR. Não foi possível falar com o Unipile; confira se ela sumiu de lá."`
- [ ] **Step 2: Implement `remove`** no componente da linha, no molde de `disconnect` (confirm com `row.removeConfirm`, estado `removing` e `removeError`, `fetch(..., { method: "DELETE" })`). Em sucesso: se `localOnly`, `window.alert(t("row.removedLocalOnly"))`; depois chamar o mesmo callback que atualiza a lista (hoje `onDisconnected`; renomear para refletir os dois usos só se o diff ficar pequeno). Em falha, mostrar `row.removeFailed` no mesmo `span role="alert"` do erro de desconexão. Desabilitar o botão de ações enquanto `removing`.
- [ ] **Step 3: Add the menu item** `Dropdown.Item` com `t("row.removeAccount")` (ícone `RiDeleteBinLine` de `@remixicon/react`, se já importado no arquivo; senão `RiLinkUnlink` não, usar um ícone de lixeira do mesmo pacote), **fora** de `connected(account) && (...)`, para aparecer em qualquer status.
- [ ] **Step 4: Gate local**
  Run: `docker run --rm -v "$PWD":/app -w /app oven/bun:1.3.14-alpine sh -c 'bun install --frozen-lockfile && bunx tsc --noEmit && bun test --conditions=react-server src/i18n && bunx eslint src/components/linkedin/AccountsClient.tsx && bun run i18n:literals'`
  Expected: tsc 0 erros, testes de catálogo passam, eslint e `i18n:literals` sem achados novos.
- [ ] **Step 5: Commit**
  ```bash
  git add src/components/linkedin/AccountsClient.tsx messages/en/settingsAccounts.json messages/pt-BR/settingsAccounts.json
  git commit -m "feat(linkedin): add Remove account to the account menu"
  ```

### Task 4: Novidades, CHANGELOG e portão final

**Files:**
- Modify: `content/releases.json` (nova entrada no topo), `CHANGELOG.md` (seção `[Unreleased]`)

- [ ] **Step 1: Add the open entry** no topo de `content/releases.json`: `"version": "0.5.4"`, `"date": "2026-12-04"`, `"placeholder": true`, `title` en/pt-BR curto (ex.: "Remove LinkedIn accounts" / "Remover contas do LinkedIn"), com um item `new`: en "LinkedIn: Remove account in the account menu deletes the account from Unipile and AgentSDR, even when it has expired. Leads, connections and searches stay, with no account." / pt-BR equivalente. Se o `package.json` já estiver acima de 0.5.3, usar a próxima versão de patch.
- [ ] **Step 2: Add the line** em `## [Unreleased]` do `CHANGELOG.md` (seção `### Added`, texto em inglês).
- [ ] **Step 3: Full gate** (um `tsc` por vez)
  Run: `docker run --rm -v "$PWD":/app -w /app oven/bun:1.3.14-alpine sh -c 'bun install --frozen-lockfile && bunx tsc --noEmit && bun test --conditions=react-server src/i18n src/lib/releases src/lib/linkedin && bunx eslint && bun run i18n:literals'`
  Expected: tudo verde (o teste de `readiness.ts` aceita a entrada aberta 0.5.4). Se a suíte inteira marcar "1 error" sem env, olhar só os `fail` (nota em memória).
- [ ] **Step 4: Commit**
  ```bash
  git add content/releases.json CHANGELOG.md
  git commit -m "docs: release notes for removing LinkedIn accounts"
  ```
- [ ] **Step 5: Parar.** Não fazer push nem abrir PR: pedir o OK do usuário (regra 2 e 13 do CLAUDE.md da raiz).

## Fora desta entrega (Onda 2)
Vincular os leads e conexões sem conta a outra conta do LinkedIn, depois que a onda 1 for homologada (decisão do usuário, 04/12/2026).
