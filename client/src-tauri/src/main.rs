// Evita abrir uma janela de consola no Windows na versão final
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    crud_desktop_lib::run()
}
