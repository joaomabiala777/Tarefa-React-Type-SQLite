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

// ---------- Sessão ----------
// O token fica no localStorage para a sessão sobreviver ao refresh da página.
const CHAVE_TOKEN = "token";

export const sessao = {
  obter: () => localStorage.getItem(CHAVE_TOKEN),
  guardar: (token: string) => localStorage.setItem(CHAVE_TOKEN, token),
  limpar: () => localStorage.removeItem(CHAVE_TOKEN),
};

// Chamado quando o servidor responde 401 a um pedido autenticado (token expirado, etc.)
let aoExpirar: () => void = () => {};
export const definirAoExpirar = (fn: () => void) => {
  aoExpirar = fn;
};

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
    // 401 num pedido que levava token = sessão caducou. (No login, 401 = senha errada.)
    if (res.status === 401 && token) {
      sessao.limpar();
      aoExpirar();
    }
    throw new Error(corpo.erro ?? `Erro ${res.status}`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
  // Autenticação
  login: (email: string, senha: string) =>
    request<RespostaAuth>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, senha }),
    }),
  registar: (nome: string, email: string, senha: string) =>
    request<RespostaAuth>("/api/auth/registar", {
      method: "POST",
      body: JSON.stringify({ nome, email, senha }),
    }),
  eu: () => request<Usuario>("/api/auth/eu"),

  // Tarefas
  listar: () => request<Tarefa[]>("/api/tarefas"),
  criar: (dados: TarefaInput) =>
    request<Tarefa>("/api/tarefas", { method: "POST", body: JSON.stringify(dados) }),
  atualizar: (id: number, dados: TarefaInput) =>
    request<Tarefa>(`/api/tarefas/${id}`, { method: "PUT", body: JSON.stringify(dados) }),
  remover: (id: number) => request<void>(`/api/tarefas/${id}`, { method: "DELETE" }),
};
