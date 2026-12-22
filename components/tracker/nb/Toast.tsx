"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

/**
 * Toast with Undo.
 *
 * Delete is deferred: the caller passes `onCommit`, which only runs once the
 * undo window closes. Undo cancels it, so no back-end work is needed to undo.
 */

interface ToastOptions {
  message: string;
  /** Shown as the action button. Omit for a plain message. */
  undoLabel?: string;
  /** Called when the user taps Undo, within the window. */
  onUndo?: () => void;
  /** Called when the window closes without Undo (this is where the real delete goes). */
  onCommit?: () => void;
  /** Undo window in ms. Default 5000. */
  durationMs?: number;
}

interface ToastApi {
  show: (opts: ToastOptions) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [current, setCurrent] = useState<ToastOptions | null>(null);
  const [visible, setVisible] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Pending commit of the toast on screen. Kept in a ref so a second toast (or
  // unmount) can flush it instead of silently dropping a delete.
  const pendingCommit = useRef<(() => void) | undefined>(undefined);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const commit = pendingCommit.current;
    pendingCommit.current = undefined;
    commit?.();
  }, []);

  const show = useCallback(
    (opts: ToastOptions) => {
      flush(); // a new toast commits the previous one straight away
      pendingCommit.current = opts.onCommit;
      setCurrent(opts);
      setVisible(true);
      timer.current = setTimeout(() => {
        setVisible(false);
        flush();
      }, opts.durationMs ?? 5000);
    },
    [flush]
  );

  function undo() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pendingCommit.current = undefined;
    setVisible(false);
    current?.onUndo?.();
  }

  // Leaving the page must not lose a pending delete.
  useEffect(() => {
    const onHide = () => flush();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      flush();
    };
  }, [flush]);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div className={`nb-toast${visible ? " show" : ""}`} role="status" aria-live="polite">
        <span>{current?.message}</span>
        {current?.undoLabel && (
          <button type="button" onClick={undo}>
            {current.undoLabel}
          </button>
        )}
      </div>
    </ToastContext.Provider>
  );
}
