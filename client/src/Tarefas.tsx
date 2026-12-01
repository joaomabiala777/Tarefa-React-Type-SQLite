import { FormEvent, useEffect, useState } from "react";
import {
  FiAlertCircle,
  FiCheck,
  FiClipboard,
  FiEdit2,
  FiLoader,
  FiLogOut,
  FiPlus,
  FiSave,
  FiTrash2,
  FiX,
} from "react-icons/fi";
import { api, Tarefa, Usuario } from "./api";
import { btnIcone, btnNeutro, btnPrimario, campo, focus } from "./estilos";

interface Props {
  usuario: Usuario;
  aoSair: () => void;
}

export default function Tarefas({ usuario, aoSair }: Props) {
  const [tarefas, setTarefas] = useState<Tarefa[]>([]);
  const [titulo, setTitulo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [editandoId, setEditandoId] = useState<number | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  // Executa uma ação da API e trata o erro num só lugar
  async function executar(acao: () => Promise<unknown>) {
    try {
      setErro(null);
      await acao();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Algo correu mal");
    }
  }

  const recarregar = () => executar(async () => setTarefas(await api.listar()));

  useEffect(() => {
    recarregar().finally(() => setCarregando(false));
  }, []);

  function limparFormulario() {
    setTitulo("");
    setDescricao("");
    setEditandoId(null);
  }

  // CREATE e UPDATE usam o mesmo formulário
  async function guardar(e: FormEvent) {
    e.preventDefault();
    await executar(async () => {
      if (editandoId === null) {
        await api.criar({ titulo, descricao, concluida: false });
      } else {
        const atual = tarefas.find((t) => t.id === editandoId);
        await api.atualizar(editandoId, {
          titulo,
          descricao,
          concluida: atual?.concluida ?? false,
        });
      }
      limparFormulario();
      await recarregar();
    });
  }

  function editar(t: Tarefa) {
    setEditandoId(t.id);
    setTitulo(t.titulo);
    setDescricao(t.descricao);
  }

  const alternar = (t: Tarefa) =>
    executar(async () => {
      await api.atualizar(t.id, {
        titulo: t.titulo,
        descricao: t.descricao,
        concluida: !t.concluida,
      });
      await recarregar();
    });

  const apagar = (t: Tarefa) => {
    if (!confirm(`Apagar "${t.titulo}"?`)) return;
    return executar(async () => {
      await api.remover(t.id);
      if (editandoId === t.id) limparFormulario();
      await recarregar();
    });
  };

  const aEditar = editandoId !== null;

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-4 py-8">
      <header className="mb-6 flex items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <FiClipboard aria-hidden /> Tarefas
        </h1>
        <div className="flex items-center gap-3">
          <span className="text-sm text-slate-600 dark:text-slate-300">
            Olá, <strong>{usuario.nome}</strong>
          </span>
          <button type="button" className={btnNeutro} onClick={aoSair}>
            <FiLogOut aria-hidden /> Sair
          </button>
        </div>
      </header>

      <form
        onSubmit={guardar}
        className="mb-6 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800"
      >
        <label className="grid gap-1 text-sm font-semibold">
          Título
          <input
            className={campo}
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            required
          />
        </label>
        <label className="grid gap-1 text-sm font-semibold">
          Descrição
          <textarea
            className={campo}
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            rows={2}
          />
        </label>
        <div className="flex gap-2">
          <button type="submit" className={btnPrimario}>
            {aEditar ? <FiSave aria-hidden /> : <FiPlus aria-hidden />}
            {aEditar ? "Guardar alterações" : "Adicionar tarefa"}
          </button>
          {aEditar && (
            <button type="button" className={btnNeutro} onClick={limparFormulario}>
              <FiX aria-hidden /> Cancelar
            </button>
          )}
        </div>
      </form>

      {erro && (
        <p
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
        >
          <FiAlertCircle aria-hidden /> {erro}
        </p>
      )}

      {carregando ? (
        <p className="flex items-center gap-2 text-slate-500">
          <FiLoader className="animate-spin" aria-hidden /> A carregar…
        </p>
      ) : tarefas.length === 0 ? (
        <p className="text-slate-500 dark:text-slate-400">
          Ainda não há tarefas. Adiciona a primeira acima.
        </p>
      ) : (
        <ul className="grid gap-2">
          {tarefas.map((t) => (
            <li
              key={t.id}
              className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-3 dark:border-slate-700 dark:bg-slate-800"
            >
              <button
                type="button"
                onClick={() => alternar(t)}
                aria-pressed={t.concluida}
                aria-label={`Marcar "${t.titulo}" como ${t.concluida ? "pendente" : "concluída"}`}
                className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full border-2 cursor-pointer ${focus} ${
                  t.concluida
                    ? "border-green-600 bg-green-600 text-white"
                    : "border-slate-300 text-transparent hover:border-green-600 dark:border-slate-500"
                }`}
              >
                <FiCheck size={14} aria-hidden />
              </button>

              <div className="min-w-0 flex-1">
                <strong
                  className={t.concluida ? "text-slate-400 line-through" : ""}
                >
                  {t.titulo}
                </strong>
                {t.descricao && (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    {t.descricao}
                  </p>
                )}
              </div>

              <button
                type="button"
                className={btnIcone}
                onClick={() => editar(t)}
                aria-label={`Editar "${t.titulo}"`}
                title="Editar"
              >
                <FiEdit2 aria-hidden />
              </button>
              <button
                type="button"
                className={`${btnIcone} hover:text-red-600 dark:hover:text-red-400`}
                onClick={() => apagar(t)}
                aria-label={`Apagar "${t.titulo}"`}
                title="Apagar"
              >
                <FiTrash2 aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
