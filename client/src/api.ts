import { invoke } from "@tauri-apps/api/core";

export interface Tarefa {
  id: number;
  titulo: string;
  descricao: string;
  concluida: boolean;
  criadaEm: string;
}

export type TarefaInput = Pick<Tarefa, "titulo" | "descricao" | "concluida">;

export interface Usuario {
  id: number;
  nome: string;
  email: string;
}

interface RespostaAuth {
  token: string;
  usuario: Usuario;
}

interface Api {
  login: (email: string, senha: string) => Promise<RespostaAuth>;
  registar: (nome: string, email: string, senha: string) => Promise<RespostaAuth>;
  eu: () => Promise<Usuario>;
  listar: () => Promise<Tarefa[]>;
  criar: (dados: TarefaInput) => Promise<Tarefa>;
  atualizar: (id: number, dados: TarefaInput) => Promise<Tarefa>;
  remover: (id: number) => Promise<void>;
}

// ---------- Sessão ----------
// O token fica no localStorage para a sessão sobreviver ao refresh/reinício.
const CHAVE_TOKEN = "token";

export const sessao = {
  obter: () => localStorage.getItem(CHAVE_TOKEN),
  guardar: (token: string) => localStorage.setItem(CHAVE_TOKEN, token),
  limpar: () => localStorage.removeItem(CHAVE_TOKEN),
};

// Chamado quando o backend responde 401 a um pedido autenticado (token expirado, etc.)
let aoExpirar: () => void = () => {};
export const definirAoExpirar = (fn: () => void) => {
  aoExpirar = fn;
};

// 401 num pedido que levava token = sessão caducou. (No login, 401 = senha errada.)
function sessaoCaducou(status: number, tinhaToken: boolean) {
  if (status === 401 && tinhaToken) {
    sessao.limpar();
    aoExpirar();
  }
}

// ---------- Modo web: HTTP para o servidor Express ----------

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = sessao.obter();
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) {
    const corpo = await res.json().catch(() => ({}));
    sessaoCaducou(res.status, token !== null);
    throw new Error(corpo.erro ?? `Erro ${res.status}`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

const apiHttp: Api = {
  login: (email, senha) =>
    request("/api/auth/login", { method: "POST", body: JSON.stringify({ email, senha }) }),
  registar: (nome, email, senha) =>
    request("/api/auth/registar", {
      method: "POST",
      body: JSON.stringify({ nome, email, senha }),
    }),
  eu: () => request("/api/auth/eu"),
  listar: () => request("/api/tarefas"),
  criar: (dados) =>
    request("/api/tarefas", { method: "POST", body: JSON.stringify(dados) }),
  atualizar: (id, dados) =>
    request(`/api/tarefas/${id}`, { method: "PUT", body: JSON.stringify(dados) }),
  remover: (id) => request(`/api/tarefas/${id}`, { method: "DELETE" }),
};

// ---------- Modo desktop: comandos Rust do Tauri (sem servidor, sem rede) ----------

async function comando<T>(
  nome: string,
  args: Record<string, unknown> = {},
  autenticado = true
): Promise<T> {
  const token = sessao.obter();
  try {
    return await invoke<T>(nome, autenticado ? { ...args, token: token ?? "" } : args);
  } catch (e) {
    // O Rust devolve { erro, status }, igual ao servidor Express
    const err = e as { erro?: string; status?: number };
    sessaoCaducou(err?.status ?? 0, autenticado && token !== null);
    throw new Error(err?.erro ?? String(e));
  }
}

const apiTauri: Api = {
  login: (email, senha) => comando("login", { email, senha }, false),
  registar: (nome, email, senha) => comando("registar", { nome, email, senha }, false),
  eu: () => comando("eu"),
  listar: () => comando("listar_tarefas"),
  criar: (dados) => comando("criar_tarefa", { dados }),
  atualizar: (id, dados) => comando("atualizar_tarefa", { id, dados }),
  remover: (id) => comando("remover_tarefa", { id }),
};

// Dentro da janela do Tauri existe window.__TAURI_INTERNALS__
const emTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const api: Api = emTauri ? apiTauri : apiHttp;
