import { FormEvent, useState } from "react";
import { FiAlertCircle, FiClipboard, FiLoader, FiLogIn, FiUserPlus } from "react-icons/fi";
import { api, sessao, Usuario } from "./api";
import { btnPrimario, campo, focus } from "./estilos";

interface Props {
  aoEntrar: (usuario: Usuario) => void;
}

export default function Login({ aoEntrar }: Props) {
  const [modoRegisto, setModoRegisto] = useState(false);
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aEnviar, setAEnviar] = useState(false);

  function trocarModo() {
    setModoRegisto((m) => !m);
    setErro(null);
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setAEnviar(true);
    try {
      const { token, usuario } = modoRegisto
        ? await api.registar(nome, email, senha)
        : await api.login(email, senha);
      sessao.guardar(token);
      aoEntrar(usuario);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Algo correu mal");
    } finally {
      setAEnviar(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center px-4 py-8">
      <h1 className="mb-6 flex items-center justify-center gap-2 text-2xl font-bold">
        <FiClipboard aria-hidden /> Tarefas
      </h1>

      <form
        onSubmit={enviar}
        className="grid gap-3 rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800"
      >
        <h2 className="text-lg font-semibold">
          {modoRegisto ? "Criar conta" : "Iniciar sessão"}
        </h2>

        {modoRegisto && (
          <label className="grid gap-1 text-sm font-semibold">
            Nome
            <input
              className={campo}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              autoComplete="name"
              required
            />
          </label>
        )}

        <label className="grid gap-1 text-sm font-semibold">
          Email
          <input
            type="email"
            className={campo}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </label>

        <label className="grid gap-1 text-sm font-semibold">
          Senha
          <input
            type="password"
            className={campo}
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            autoComplete={modoRegisto ? "new-password" : "current-password"}
            minLength={modoRegisto ? 6 : undefined}
            required
          />
          {modoRegisto && (
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
              Mínimo de 6 caracteres.
            </span>
          )}
        </label>

        {erro && (
          <p
            role="alert"
            className="flex items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
          >
            <FiAlertCircle aria-hidden /> {erro}
          </p>
        )}

        <button
          type="submit"
          disabled={aEnviar}
          className={`${btnPrimario} justify-center disabled:opacity-60`}
        >
          {aEnviar ? (
            <FiLoader className="animate-spin" aria-hidden />
          ) : modoRegisto ? (
            <FiUserPlus aria-hidden />
          ) : (
            <FiLogIn aria-hidden />
          )}
          {modoRegisto ? "Registar" : "Entrar"}
        </button>
      </form>

      <p className="mt-4 text-center text-sm text-slate-600 dark:text-slate-300">
        {modoRegisto ? "Já tens conta?" : "Ainda não tens conta?"}{" "}
        <button
          type="button"
          onClick={trocarModo}
          className={`cursor-pointer font-semibold text-blue-600 underline dark:text-blue-400 ${focus}`}
        >
          {modoRegisto ? "Iniciar sessão" : "Criar conta"}
        </button>
      </p>
    </main>
  );
}
