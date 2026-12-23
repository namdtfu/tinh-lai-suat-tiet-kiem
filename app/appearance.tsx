"use client";

import { useEffect, useRef, useState } from "react";

const palettes = [
  ["fortune", "Golden Fortune", "#5C3D2E", "#D4AF37", "#FAF6ED"],
  ["imperial", "Imperial Wealth", "#800020", "#D4AF37", "#FFF9F0"],
  ["luxury", "Dark Gold Luxury", "#1A1510", "#A67C19", "#F6D87D"],
];
const modes = [["system","Hệ thống"],["light","Sáng"],["dark","Tối"]];
const defaults = { mode: "system", light: "fortune", dark: "luxury" };
const key = "moneymind.appearance.v1";
const media = "(prefers-color-scheme: dark)";

function readPreferences() {
  const prefs = {...defaults};
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "{}");
    if (modes.some(([id]) => id === saved.mode)) prefs.mode = saved.mode;
    for (const scheme of ["light", "dark"] as const) {
      if (palettes.some(([id]) => id === saved[scheme])) prefs[scheme] = saved[scheme];
    }
  } catch { /* Storage can be disabled. */ }
  return prefs;
}

function apply(prefs: typeof defaults) {
  const dark = prefs.mode === "dark" || (prefs.mode === "system" && matchMedia(media).matches);
  const scheme = dark ? "dark" : "light";
  document.documentElement.dataset.scheme = scheme;
  document.documentElement.dataset.palette = prefs[scheme];
  return scheme;
}

export default function Appearance() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [prefs, setPrefs] = useState(defaults);
  const [scheme, setScheme] = useState<"light" | "dark">("light");
  const [temporary, setTemporary] = useState(false);
  useEffect(() => {
    const sync = () => {
      const next = readPreferences();
      setPrefs(next);
      setScheme(apply(next));
    };
    sync();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    const match = matchMedia(media);
    const refresh = () => setScheme(apply(prefs));
    match.addEventListener("change", refresh);
    return () => match.removeEventListener("change", refresh);
  }, [prefs]);

  function change(next: typeof defaults) {
    setPrefs(next);
    setScheme(apply(next));
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setTemporary(false);
    } catch { setTemporary(true); }
  }

  return (
    <>
      <button type="button" className="theme-open" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5"/><path d="M12 2.5a9.5 9.5 0 0 0 0 19Z" fill="currentColor"/>
        </svg>
        Giao diện
      </button>
      <dialog ref={dialog} className="theme-dialog" aria-labelledby="theme-title"
        onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}>
        <div className="theme-content">
          <div className="theme-heading">
            <h2 id="theme-title">Giao diện</h2>
            <button type="button" aria-label="Đóng giao diện" onClick={() => dialog.current?.close()}>×</button>
          </div>
          <fieldset>
            <legend>Chế độ hiển thị</legend>
            <div className="mode-options">
              {modes.map(([id,title]) => <button type="button" key={id} aria-pressed={prefs.mode === id}
                onClick={() => change({...prefs, mode: id})}>{title}</button>)}
            </div>
          </fieldset>
          <fieldset>
            <legend>Tông màu cho chế độ {scheme === "dark" ? "tối" : "sáng"}</legend>
            {palettes.map(([id,title,...colors]) => (
              <button key={id} type="button" className="theme-choice" aria-pressed={prefs[scheme] === id}
                onClick={() => change({...prefs,[scheme]:id})}>
                <span aria-hidden="true" className="chips">{colors.map(color => <i key={color} style={{backgroundColor:color}}/>)}</span>
                {title}
                <span aria-hidden="true">{prefs[scheme] === id ? "✓" : ""}</span>
              </button>
            ))}
          </fieldset>
          <p role="status">{temporary ? "Trình duyệt đang chặn lưu cài đặt." : "Máy này ghi nhớ tông màu riêng cho chế độ sáng và tối."}</p>
          <div className="theme-bottom">
            <button type="button" onClick={() => change(defaults)}>Về mặc định</button>
            <button type="button" onClick={() => dialog.current?.close()}>Xong</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
