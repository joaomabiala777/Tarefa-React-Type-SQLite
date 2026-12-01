import { useEffect, useState } from "react";
import { FiLoader } from "react-icons/fi";
import { api, definirAoExpirar, sessao, Usuario } from "./api";
import Login from "./Login";
import Tarefas from "./Tarefas";

export default function App() {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  // Se existe token guardado, valida-o no servidor antes de mostrar qualquer ecrã
  const [aVerificar, setAVerificar] = useState(() => sessao.obter() !== null);

  useEffect(() => {
    // Se a sessão expirar a meio de uma ação, volta ao login
    definirAoExpirar(() => setUsuario(null));

    if (!sessao.obter()) return;
    api
      .eu()
      .then(setUsuario)
      .catch(() => sessao.limpar())
      .finally(() => setAVerificar(false));
  }, []);

  function sair() {
    sessao.limpar();
    setUsuario(null);
  }

  if (aVerificar) {
    return (
      <p className="flex min-h-screen items-center justify-center gap-2 text-slate-500">
        <FiLoader className="animate-spin" aria-hidden /> A carregar…
      </p>
    );
  }

  return usuario ? (
    // key garante que o estado das tarefas é reiniciado ao trocar de conta
    <Tarefas key={usuario.id} usuario={usuario} aoSair={sair} />
  ) : (
    <Login aoEntrar={setUsuario} />
  );
}
