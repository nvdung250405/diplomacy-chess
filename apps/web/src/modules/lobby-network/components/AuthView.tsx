import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useAuthStore } from "../stores/auth-store.js";

export function AuthView() {
  const { login, register, playAsGuest, loading, error, clearError } = useAuthStore();
  const [tab, setTab] = useState<"login" | "register">("login");
  const [guestName, setGuestName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const guestNameId = useId();
  const emailId = useId();
  const usernameId = useId();
  const passwordId = useId();
  const loginTabId = useId();
  const registerTabId = useId();
  const authPanelId = useId();

  const handleGuest = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault();
    clearError();
    await playAsGuest(guestName.trim() || undefined);
  };

  const handleSubmit = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault();
    clearError();
    if (tab === "login") {
      await login(email.trim(), password);
    } else {
      await register(email.trim(), username.trim(), password);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950/40 p-4">
      <div className="w-full max-w-md rounded-2xl border border-amber-700/40 bg-slate-900/90 p-6 shadow-2xl backdrop-blur">
        <div className="mb-6 text-center">
          <div className="text-xs font-semibold tracking-[0.22em] text-amber-400 uppercase">
            Đại Việt Cổ Đồ
          </div>
          <h1 className="mt-1 text-2xl font-bold text-amber-50">
            Cờ Ngoại Giao: Loạn 12 Sứ Quân
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Chiến thuật đồng thời 2 pha • Bảo vật Huyền sử • 2–12 người chơi
          </p>
        </div>

        {/* Guest Quick Play */}
        <form onSubmit={handleGuest} className="mb-5 rounded-xl border border-amber-600/40 bg-amber-950/25 p-4">
          <label htmlFor={guestNameId} className="mb-2 block text-xs font-medium text-amber-200">
            Vào trận nhanh (Khách)
          </label>
          <div className="flex gap-2">
            <input
              id={guestNameId}
              type="text"
              autoComplete="nickname"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              placeholder="Biệt danh (tùy chọn)"
              maxLength={24}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              Chơi ngay
            </button>
          </div>
        </form>

        <div className="mb-4 flex items-center gap-3 text-[11px] text-slate-400">
          <div className="h-px flex-1 bg-slate-700/70" />
          <span>hoặc tài khoản chính thức</span>
          <div className="h-px flex-1 bg-slate-700/70" />
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Chọn đăng nhập hoặc đăng ký"
          className="mb-4 grid grid-cols-2 rounded-lg bg-slate-950/70 p-1 text-sm"
        >
          <button
            id={loginTabId}
            type="button"
            role="tab"
            aria-selected={tab === "login"}
            aria-controls={authPanelId}
            onClick={() => {
              setTab("login");
              clearError();
            }}
            className={`rounded-md py-1.5 font-medium transition ${
              tab === "login" ? "bg-slate-800 text-amber-200" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Đăng nhập
          </button>
          <button
            id={registerTabId}
            type="button"
            role="tab"
            aria-selected={tab === "register"}
            aria-controls={authPanelId}
            onClick={() => {
              setTab("register");
              clearError();
            }}
            className={`rounded-md py-1.5 font-medium transition ${
              tab === "register" ? "bg-slate-800 text-amber-200" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Đăng ký
          </button>
        </div>

        <form
          id={authPanelId}
          role="tabpanel"
          aria-labelledby={tab === "login" ? loginTabId : registerTabId}
          onSubmit={handleSubmit}
          className="space-y-3"
        >
          <div>
            <label htmlFor={emailId} className="mb-1 block text-xs text-slate-300">
              Email
            </label>
            <input
              id={emailId}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="suquan@daiviet.vn"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
            />
          </div>
          {tab === "register" && (
            <div>
              <label htmlFor={usernameId} className="mb-1 block text-xs text-slate-300">
                Tên hiển thị
              </label>
              <input
                id={usernameId}
                type="text"
                autoComplete="username"
                required
                minLength={3}
                maxLength={24}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="DinhBoLinh"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
              />
            </div>
          )}
          <div>
            <label htmlFor={passwordId} className="mb-1 block text-xs text-slate-300">
              Mật khẩu
            </label>
            <input
              id={passwordId}
              type="password"
              autoComplete={tab === "login" ? "current-password" : "new-password"}
              required
              minLength={tab === "register" ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg border border-amber-500/60 bg-slate-800 py-2 text-sm font-semibold text-amber-200 transition hover:bg-slate-700 disabled:opacity-50"
          >
            {tab === "login" ? "Đăng nhập" : "Tạo tài khoản"}
          </button>
        </form>
      </div>
    </div>
  );
}

export interface UpgradeGuestModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function UpgradeGuestModal({ open, onClose }: UpgradeGuestModalProps) {
  const { upgradeGuest, loading, error, clearError } = useAuthStore();
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const titleId = useId();
  const upgradeEmailId = useId();
  const upgradeUsernameId = useId();
  const upgradePasswordId = useId();
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    emailInputRef.current?.focus();
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault();
    clearError();
    const ok = await upgradeGuest(email.trim(), username.trim(), password);
    if (ok) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="w-full max-w-sm rounded-2xl border border-amber-700/50 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 id={titleId} className="text-base font-bold text-amber-200">Nâng cấp tài khoản</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại nâng cấp tài khoản"
            className="flex min-h-8 min-w-8 items-center justify-center rounded text-sm text-slate-400 hover:bg-slate-800 hover:text-white max-lg:min-h-10 max-lg:min-w-10"
          >
            ✕
          </button>
        </div>
        <p className="mb-4 text-xs text-slate-400">
          Giữ nguyên toàn bộ lịch sử trận đấu và nâng cấp phiên Khách thành tài khoản chính thức.
        </p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor={upgradeEmailId} className="mb-1 block text-xs text-slate-300">
              Email
            </label>
            <input
              id={upgradeEmailId}
              ref={emailInputRef}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="suquan@daiviet.vn"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
            />
          </div>
          <div>
            <label htmlFor={upgradeUsernameId} className="mb-1 block text-xs text-slate-300">
              Tên hiển thị (3–24 ký tự)
            </label>
            <input
              id={upgradeUsernameId}
              type="text"
              autoComplete="username"
              required
              minLength={3}
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="DinhBoLinh"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
            />
          </div>
          <div>
            <label htmlFor={upgradePasswordId} className="mb-1 block text-xs text-slate-300">
              Mật khẩu (tối thiểu 8 ký tự)
            </label>
            <input
              id={upgradePasswordId}
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/80"
            />
          </div>
          {error && (
            <div className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              Nâng cấp
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
