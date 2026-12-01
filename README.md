# CRUD de Tarefas — React + TypeScript + SQLite

O SQLite não corre diretamente no browser, por isso o projeto tem duas partes:

- `server/`: API REST com Express + better-sqlite3 (cria o ficheiro `tarefas.db` sozinho)
- `client/`: interface React + Vite + Tailwind CSS v4 + react-icons (Feather), que fala com a API via `/api/tarefas`

## Como correr

Requer Node 20 ou superior (testado com Node 22 e 24).


Em dois terminais:

```bash
# Terminal 1 — API (porta 3001)
cd server
npm install
npm run dev

# Terminal 2 — React (porta 5173)
cd client
npm install
npm run dev
```

Abre http://localhost:5173.

## Autenticação

- Registo e login com email + senha (mínimo 6 caracteres). A senha é guardada com hash (scrypt), nunca em texto simples.
- O login devolve um token JWT (válido 7 dias) que o cliente envia em `Authorization: Bearer <token>`.
- Cada utilizador só vê e altera as suas próprias tarefas.
- Se já tinhas tarefas antes do login existir, elas passam para o **primeiro utilizador que se registar**.
- Em produção, define um segredo próprio: `JWT_SECRET=uma-frase-longa-e-aleatoria npm run dev`

## Endpoints

| Método | Rota                | Ação                          |
|--------|---------------------|-------------------------------|
| POST   | /api/auth/registar  | Criar conta (devolve token)   |
| POST   | /api/auth/login     | Iniciar sessão (devolve token)|
| GET    | /api/auth/eu        | Utilizador da sessão atual    |

As rotas de tarefas abaixo exigem sessão iniciada:

| Método | Rota               | Ação              |
|--------|--------------------|-------------------|
| GET    | /api/tarefas       | Listar            |
| GET    | /api/tarefas/:id   | Obter uma         |
| POST   | /api/tarefas       | Criar             |
| PUT    | /api/tarefas/:id   | Atualizar         |
| DELETE | /api/tarefas/:id   | Apagar            |
