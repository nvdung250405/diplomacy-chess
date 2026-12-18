import { CORE_VERSION, GENERATOR_VERSION } from "@diplomacy-chess/game-core";

export function App() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center text-slate-100">
      <h1 className="text-3xl font-bold tracking-tight text-amber-300">Đại Việt Cổ Đồ</h1>
      <p className="mt-2 text-sm text-slate-300">
        Cờ Ngoại Giao: Loạn 12 Sứ Quân · Core v{CORE_VERSION} · Generator v{GENERATOR_VERSION}
      </p>
    </main>
  );
}

export default App;
