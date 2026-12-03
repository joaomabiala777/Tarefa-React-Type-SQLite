use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use rand::RngCore;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::{Manager, State};

const SESSAO_SEGUNDOS: i64 = 7 * 24 * 60 * 60; // 7 dias

// ---------- Estado e erros ----------

struct Db(Mutex<Connection>);

// Mesmo formato do servidor Express ({ erro, status }) para o cliente tratar os dois igual
#[derive(Serialize)]
struct ApiError {
    erro: String,
    status: u16,
}

impl ApiError {
    fn novo(status: u16, erro: &str) -> Self {
        ApiError { erro: erro.to_string(), status }
    }
    fn interno() -> Self {
        Self::novo(500, "Erro interno")
    }
    fn nao_autorizado() -> Self {
        Self::novo(401, "Sessão inválida ou expirada. Inicia sessão novamente.")
    }
}

impl From<rusqlite::Error> for ApiError {
    fn from(e: rusqlite::Error) -> Self {
        eprintln!("Erro SQLite: {e}");
        Self::novo(500, "Erro na base de dados")
    }
}

type Res<T> = Result<T, ApiError>;

// ---------- Tipos trocados com o React ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Tarefa {
    id: i64,
    titulo: String,
    descricao: String,
    concluida: bool,
    criada_em: String, // vira "criadaEm" no JSON
}

#[derive(Deserialize)]
struct TarefaInput {
    titulo: String,
    #[serde(default)]
    descricao: String,
    #[serde(default)]
    concluida: bool,
}

#[derive(Serialize)]
struct Usuario {
    id: i64,
    nome: String,
    email: String,
}

#[derive(Serialize)]
struct RespostaAuth {
    token: String,
    usuario: Usuario,
}

// ---------- Utilitários ----------

fn agora() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn gerar_hash(senha: &str) -> Res<String> {
    let sal = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(senha.as_bytes(), &sal)
        .map(|h| h.to_string())
        .map_err(|_| ApiError::interno())
}

fn verificar_senha(senha: &str, guardado: &str) -> bool {
    match PasswordHash::new(guardado) {
        Ok(h) => Argon2::default().verify_password(senha.as_bytes(), &h).is_ok(),
        Err(_) => false,
    }
}

fn novo_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn email_valido(email: &str) -> bool {
    match email.split_once('@') {
        Some((local, dominio)) => {
            !local.is_empty()
                && dominio.contains('.')
                && !dominio.starts_with('.')
                && !dominio.ends_with('.')
                && !email.chars().any(char::is_whitespace)
        }
        None => false,
    }
}

fn criar_sessao(conn: &Connection, usuario_id: i64) -> Res<String> {
    let token = novo_token();
    conn.execute("DELETE FROM sessoes WHERE expira_em <= ?1", params![agora()])?;
    conn.execute(
        "INSERT INTO sessoes (token, usuario_id, expira_em) VALUES (?1, ?2, ?3)",
        params![token, usuario_id, agora() + SESSAO_SEGUNDOS],
    )?;
    Ok(token)
}

// Devolve o id do utilizador dono do token, ou 401
fn usuario_da_sessao(conn: &Connection, token: &str) -> Res<i64> {
    conn.query_row(
        "SELECT usuario_id FROM sessoes WHERE token = ?1 AND expira_em > ?2",
        params![token, agora()],
        |r| r.get(0),
    )
    .optional()?
    .ok_or_else(ApiError::nao_autorizado)
}

fn mapear_tarefa(r: &rusqlite::Row) -> rusqlite::Result<Tarefa> {
    Ok(Tarefa {
        id: r.get(0)?,
        titulo: r.get(1)?,
        descricao: r.get(2)?,
        concluida: r.get::<_, i64>(3)? == 1,
        criada_em: r.get(4)?,
    })
}

const COLUNAS: &str = "id, titulo, descricao, concluida, criada_em";

fn buscar_tarefa(conn: &Connection, id: i64, usuario_id: i64) -> Res<Tarefa> {
    conn.query_row(
        &format!("SELECT {COLUNAS} FROM tarefas WHERE id = ?1 AND usuario_id = ?2"),
        params![id, usuario_id],
        mapear_tarefa,
    )
    .optional()?
    .ok_or_else(|| ApiError::novo(404, "Tarefa não encontrada"))
}

fn limpar_input(dados: TarefaInput) -> Res<TarefaInput> {
    let titulo = dados.titulo.trim().to_string();
    if titulo.is_empty() {
        return Err(ApiError::novo(400, "O título é obrigatório"));
    }
    Ok(TarefaInput {
        titulo,
        descricao: dados.descricao.trim().to_string(),
        concluida: dados.concluida,
    })
}

fn iniciar_base(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;

         CREATE TABLE IF NOT EXISTS usuarios (
           id         INTEGER PRIMARY KEY AUTOINCREMENT,
           nome       TEXT NOT NULL,
           email      TEXT NOT NULL UNIQUE,
           senha_hash TEXT NOT NULL,
           criado_em  TEXT NOT NULL DEFAULT (datetime('now'))
         );

         CREATE TABLE IF NOT EXISTS tarefas (
           id         INTEGER PRIMARY KEY AUTOINCREMENT,
           titulo     TEXT NOT NULL,
           descricao  TEXT NOT NULL DEFAULT '',
           concluida  INTEGER NOT NULL DEFAULT 0,
           criada_em  TEXT NOT NULL DEFAULT (datetime('now')),
           usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE
         );

         CREATE TABLE IF NOT EXISTS sessoes (
           token      TEXT PRIMARY KEY,
           usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
           expira_em  INTEGER NOT NULL
         );",
    )
}

// ---------- Comandos de autenticação ----------
// (async: o Argon2 é lento de propósito e assim não congela a janela)

#[tauri::command]
async fn registar(
    db: State<'_, Db>,
    nome: String,
    email: String,
    senha: String,
) -> Res<RespostaAuth> {
    let nome = nome.trim().to_string();
    let email = email.trim().to_lowercase();

    if nome.is_empty() {
        return Err(ApiError::novo(400, "O nome é obrigatório"));
    }
    if !email_valido(&email) {
        return Err(ApiError::novo(400, "Email inválido"));
    }
    if senha.chars().count() < 6 {
        return Err(ApiError::novo(400, "A senha deve ter pelo menos 6 caracteres"));
    }

    let hash = gerar_hash(&senha)?; // fora do lock da base
    let conn = db.0.lock().map_err(|_| ApiError::interno())?;

    let existe: Option<i64> = conn
        .query_row("SELECT id FROM usuarios WHERE email = ?1", params![email], |r| r.get(0))
        .optional()?;
    if existe.is_some() {
        return Err(ApiError::novo(409, "Este email já está registado"));
    }

    conn.execute(
        "INSERT INTO usuarios (nome, email, senha_hash) VALUES (?1, ?2, ?3)",
        params![nome, email, hash],
    )?;
    let id = conn.last_insert_rowid();
    let token = criar_sessao(&conn, id)?;
    Ok(RespostaAuth { token, usuario: Usuario { id, nome, email } })
}

#[tauri::command]
async fn login(db: State<'_, Db>, email: String, senha: String) -> Res<RespostaAuth> {
    let email = email.trim().to_lowercase();

    let encontrado: Option<(i64, String, String)> = {
        let conn = db.0.lock().map_err(|_| ApiError::interno())?;
        conn.query_row(
            "SELECT id, nome, senha_hash FROM usuarios WHERE email = ?1",
            params![email],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?
    };

    match encontrado {
        Some((id, nome, hash)) if verificar_senha(&senha, &hash) => {
            let conn = db.0.lock().map_err(|_| ApiError::interno())?;
            let token = criar_sessao(&conn, id)?;
            Ok(RespostaAuth { token, usuario: Usuario { id, nome, email } })
        }
        other => {
            // Email inexistente: gasta o mesmo tempo, para não revelar quais emails existem
            if other.is_none() {
                let _ = gerar_hash(&senha);
            }
            Err(ApiError::novo(401, "Email ou senha incorretos"))
        }
    }
}

#[tauri::command]
fn eu(db: State<Db>, token: String) -> Res<Usuario> {
    let conn = db.0.lock().map_err(|_| ApiError::interno())?;
    let id = usuario_da_sessao(&conn, &token)?;
    let usuario = conn.query_row(
        "SELECT id, nome, email FROM usuarios WHERE id = ?1",
        params![id],
        |r| Ok(Usuario { id: r.get(0)?, nome: r.get(1)?, email: r.get(2)? }),
    )?;
    Ok(usuario)
}

// ---------- Comandos de tarefas (todos exigem token) ----------

#[tauri::command]
fn listar_tarefas(db: State<Db>, token: String) -> Res<Vec<Tarefa>> {
    let conn = db.0.lock().map_err(|_| ApiError::interno())?;
    let uid = usuario_da_sessao(&conn, &token)?;
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLUNAS} FROM tarefas WHERE usuario_id = ?1 ORDER BY id DESC"
    ))?;
    let linhas = stmt.query_map(params![uid], mapear_tarefa)?;
    let tarefas = linhas.collect::<Result<Vec<_>, _>>()?;
    Ok(tarefas)
}

#[tauri::command]
fn criar_tarefa(db: State<Db>, token: String, dados: TarefaInput) -> Res<Tarefa> {
    let conn = db.0.lock().map_err(|_| ApiError::interno())?;
    let uid = usuario_da_sessao(&conn, &token)?;
    let d = limpar_input(dados)?;
    conn.execute(
        "INSERT INTO tarefas (titulo, descricao, concluida, usuario_id) VALUES (?1, ?2, ?3, ?4)",
        params![d.titulo, d.descricao, d.concluida as i64, uid],
    )?;
    buscar_tarefa(&conn, conn.last_insert_rowid(), uid)
}

#[tauri::command]
fn atualizar_tarefa(db: State<Db>, token: String, id: i64, dados: TarefaInput) -> Res<Tarefa> {
    let conn = db.0.lock().map_err(|_| ApiError::interno())?;
    let uid = usuario_da_sessao(&conn, &token)?;
    let d = limpar_input(dados)?;
    let alteradas = conn.execute(
        "UPDATE tarefas SET titulo = ?1, descricao = ?2, concluida = ?3
         WHERE id = ?4 AND usuario_id = ?5",
        params![d.titulo, d.descricao, d.concluida as i64, id, uid],
    )?;
    if alteradas == 0 {
        return Err(ApiError::novo(404, "Tarefa não encontrada"));
    }
    buscar_tarefa(&conn, id, uid)
}

#[tauri::command]
fn remover_tarefa(db: State<Db>, token: String, id: i64) -> Res<()> {
    let conn = db.0.lock().map_err(|_| ApiError::interno())?;
    let uid = usuario_da_sessao(&conn, &token)?;
    let apagadas = conn.execute(
        "DELETE FROM tarefas WHERE id = ?1 AND usuario_id = ?2",
        params![id, uid],
    )?;
    if apagadas == 0 {
        return Err(ApiError::novo(404, "Tarefa não encontrada"));
    }
    Ok(())
}

// ---------- Arranque ----------

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            // Pasta de dados do utilizador, ex.: ~/.local/share/com.exemplo.tarefas
            let pasta = app.path().app_data_dir()?;
            std::fs::create_dir_all(&pasta)?;
            let conn = Connection::open(pasta.join("tarefas.db"))?;
            iniciar_base(&conn)?;
            app.manage(Db(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            registar,
            login,
            eu,
            listar_tarefas,
            criar_tarefa,
            atualizar_tarefa,
            remover_tarefa
        ])
        .run(tauri::generate_context!())
        .expect("erro ao executar a aplicação");
}
