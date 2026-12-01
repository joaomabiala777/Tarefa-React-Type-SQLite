import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import Database from "better-sqlite3";
import jwt from "jsonwebtoken";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

// ---------- Configuração ----------
const JWT_SECRET =
  process.env.JWT_SECRET ?? "segredo-so-para-desenvolvimento-mude-isto";
if (!process.env.JWT_SECRET) {
  console.warn("⚠ JWT_SECRET não definido: a usar segredo de desenvolvimento.");
}
const TOKEN_VALIDADE = "7d";

// ---------- Banco ----------
const db = new Database("tarefas.db");
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    nome       TEXT NOT NULL,
    email      TEXT NOT NULL UNIQUE,
    senha_hash TEXT NOT NULL,
    criado_em  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tarefas (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo    TEXT    NOT NULL,
    descricao TEXT    NOT NULL DEFAULT '',
    concluida INTEGER NOT NULL DEFAULT 0,
    criada_em TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// Migração: bases antigas não têm a coluna usuario_id nas tarefas
const colunas = db.prepare("PRAGMA table_info(tarefas)").all() as { name: string }[];
if (!colunas.some((c) => c.name === "usuario_id")) {
  db.exec("ALTER TABLE tarefas ADD COLUMN usuario_id INTEGER REFERENCES usuarios(id)");
}

interface TarefaRow {
  id: number;
  titulo: string;
  descricao: string;
  concluida: number;
  criada_em: string;
}

interface UsuarioRow {
  id: number;
  nome: string;
  email: string;
  senha_hash: string;
}

// SQLite não tem boolean: converte 0/1 e snake_case para o formato da API
const toApi = (r: TarefaRow) => ({
  id: r.id,
  titulo: r.titulo,
  descricao: r.descricao,
  concluida: r.concluida === 1,
  criadaEm: r.criada_em,
});

const usuarioApi = (u: Pick<UsuarioRow, "id" | "nome" | "email">) => ({
  id: u.id,
  nome: u.nome,
  email: u.email,
});

// Statements preparados (rápidos e protegidos contra SQL injection)
// Todas as consultas de tarefas filtram por usuario_id: cada pessoa só vê as suas.
const stmts = {
  listar: db.prepare<[number], TarefaRow>(
    "SELECT * FROM tarefas WHERE usuario_id = ? ORDER BY id DESC"
  ),
  buscar: db.prepare<[number, number], TarefaRow>(
    "SELECT * FROM tarefas WHERE id = ? AND usuario_id = ?"
  ),
  criar: db.prepare(
    "INSERT INTO tarefas (titulo, descricao, concluida, usuario_id) VALUES (@titulo, @descricao, @concluida, @usuarioId)"
  ),
  atualizar: db.prepare(
    "UPDATE tarefas SET titulo = @titulo, descricao = @descricao, concluida = @concluida WHERE id = @id AND usuario_id = @usuarioId"
  ),
  remover: db.prepare("DELETE FROM tarefas WHERE id = ? AND usuario_id = ?"),

  usuarioPorEmail: db.prepare<[string], UsuarioRow>(
    "SELECT * FROM usuarios WHERE email = ?"
  ),
  usuarioPorId: db.prepare<[number], UsuarioRow>(
    "SELECT * FROM usuarios WHERE id = ?"
  ),
  criarUsuario: db.prepare(
    "INSERT INTO usuarios (nome, email, senha_hash) VALUES (@nome, @email, @senhaHash)"
  ),
  contarUsuarios: db.prepare<[], { n: number }>("SELECT COUNT(*) AS n FROM usuarios"),
  adotarTarefasSemDono: db.prepare(
    "UPDATE tarefas SET usuario_id = ? WHERE usuario_id IS NULL"
  ),
};

// ---------- Senhas (scrypt, já vem com o Node: sem dependências nativas extra) ----------
function gerarHash(senha: string): string {
  const sal = randomBytes(16);
  const hash = scryptSync(senha, sal, 64);
  return `${sal.toString("hex")}:${hash.toString("hex")}`;
}

function verificarSenha(senha: string, guardado: string): boolean {
  const [salHex, hashHex] = guardado.split(":");
  if (!salHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, "hex");
  const calculado = scryptSync(senha, Buffer.from(salHex, "hex"), esperado.length);
  return timingSafeEqual(esperado, calculado);
}

// Hash falso usado quando o email não existe, para o tempo de resposta
// ser semelhante e não revelar quais emails estão registados.
const HASH_FALSO = gerarHash("senha-falsa");

// ---------- Autenticação ----------
function criarToken(usuarioId: number): string {
  return jwt.sign({ sub: String(usuarioId) }, JWT_SECRET, { expiresIn: TOKEN_VALIDADE });
}

// Middleware: exige "Authorization: Bearer <token>" e guarda o id em res.locals
function autenticar(req: Request, res: Response, next: NextFunction) {
  const cabecalho = req.headers.authorization ?? "";
  const token = cabecalho.startsWith("Bearer ") ? cabecalho.slice(7) : "";
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const id = Number(typeof payload === "string" ? NaN : payload.sub);
    // Garante que o utilizador ainda existe
    if (!Number.isInteger(id) || !stmts.usuarioPorId.get(id)) throw new Error();
    res.locals.usuarioId = id;
    next();
  } catch {
    res.status(401).json({ erro: "Sessão inválida ou expirada. Inicia sessão novamente." });
  }
}

// ---------- Validação ----------
function lerCorpo(body: any): { titulo: string; descricao: string; concluida: number } | null {
  const titulo = typeof body?.titulo === "string" ? body.titulo.trim() : "";
  if (!titulo) return null;
  return {
    titulo,
    descricao: typeof body?.descricao === "string" ? body.descricao.trim() : "",
    concluida: body?.concluida ? 1 : 0,
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- API ----------
const app = express();
app.use(cors());
app.use(express.json());

// REGISTAR
app.post("/api/auth/registar", (req: Request, res: Response) => {
  const nome = typeof req.body?.nome === "string" ? req.body.nome.trim() : "";
  const email =
    typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const senha = typeof req.body?.senha === "string" ? req.body.senha : "";

  if (!nome) return res.status(400).json({ erro: "O nome é obrigatório" });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ erro: "Email inválido" });
  if (senha.length < 6)
    return res.status(400).json({ erro: "A senha deve ter pelo menos 6 caracteres" });
  if (stmts.usuarioPorEmail.get(email))
    return res.status(409).json({ erro: "Este email já está registado" });

  const eraOPrimeiro = stmts.contarUsuarios.get()!.n === 0;
  const info = stmts.criarUsuario.run({ nome, email, senhaHash: gerarHash(senha) });
  const id = Number(info.lastInsertRowid);

  // As tarefas criadas antes de existir login passam a pertencer ao primeiro utilizador
  if (eraOPrimeiro) stmts.adotarTarefasSemDono.run(id);

  res.status(201).json({ token: criarToken(id), usuario: usuarioApi({ id, nome, email }) });
});

// LOGIN
app.post("/api/auth/login", (req: Request, res: Response) => {
  const email =
    typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const senha = typeof req.body?.senha === "string" ? req.body.senha : "";

  const usuario = stmts.usuarioPorEmail.get(email);
  const ok = verificarSenha(senha, usuario?.senha_hash ?? HASH_FALSO);
  if (!usuario || !ok) {
    // Mesma mensagem para email inexistente e senha errada
    return res.status(401).json({ erro: "Email ou senha incorretos" });
  }
  res.json({ token: criarToken(usuario.id), usuario: usuarioApi(usuario) });
});

// QUEM SOU EU (usado pelo cliente para validar o token guardado)
app.get("/api/auth/eu", autenticar, (_req: Request, res: Response) => {
  const usuario = stmts.usuarioPorId.get(res.locals.usuarioId)!;
  res.json(usuarioApi(usuario));
});

// Tudo o que vem a seguir exige sessão iniciada
app.use("/api/tarefas", autenticar);

// READ (lista)
app.get("/api/tarefas", (_req: Request, res: Response) => {
  res.json(stmts.listar.all(res.locals.usuarioId).map(toApi));
});

// READ (uma)
app.get("/api/tarefas/:id", (req: Request, res: Response) => {
  const row = stmts.buscar.get(Number(req.params.id), res.locals.usuarioId);
  if (!row) return res.status(404).json({ erro: "Tarefa não encontrada" });
  res.json(toApi(row));
});

// CREATE
app.post("/api/tarefas", (req: Request, res: Response) => {
  const dados = lerCorpo(req.body);
  if (!dados) return res.status(400).json({ erro: "O título é obrigatório" });
  const usuarioId: number = res.locals.usuarioId;
  const info = stmts.criar.run({ ...dados, usuarioId });
  const row = stmts.buscar.get(Number(info.lastInsertRowid), usuarioId)!;
  res.status(201).json(toApi(row));
});

// UPDATE
app.put("/api/tarefas/:id", (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const usuarioId: number = res.locals.usuarioId;
  const dados = lerCorpo(req.body);
  if (!dados) return res.status(400).json({ erro: "O título é obrigatório" });
  const info = stmts.atualizar.run({ ...dados, id, usuarioId });
  if (info.changes === 0) return res.status(404).json({ erro: "Tarefa não encontrada" });
  res.json(toApi(stmts.buscar.get(id, usuarioId)!));
});

// DELETE
app.delete("/api/tarefas/:id", (req: Request, res: Response) => {
  const info = stmts.remover.run(Number(req.params.id), res.locals.usuarioId);
  if (info.changes === 0) return res.status(404).json({ erro: "Tarefa não encontrada" });
  res.status(204).end();
});

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => console.log(`API em http://localhost:${PORT}`));
