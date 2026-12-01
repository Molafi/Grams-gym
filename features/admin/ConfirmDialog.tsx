"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/Button";

/**
 * A confirmation window that asks for the admin's own password before an action runs. It holds
 * its own <form>: `hidden` values, anything in `children` (e.g. a months field) and the password
 * are what `action` receives. The server checks the password again (lib/auth/confirm.ts).
 */
export function ConfirmDialog({
  title,
  children,
  action,
  hidden,
  confirmLabel,
  pending,
  error,
  danger = false,
  onClose,
}: {
  title: string;
  children?: ReactNode;
  action: (fd: FormData) => void;
  hidden: Record<string, string>;
  confirmLabel: string;
  pending: boolean;
  /** Message from the last try (wrong password, too many tries…). */
  error?: string;
  danger?: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("admin.confirm");
  const tc = useTranslations("common");
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  // The Escape handler is set up once; it reads the latest props from here.
  const latest = useRef({ onClose, pending });
  useEffect(() => {
    latest.current = { onClose, pending };
  });

  useEffect(() => {
    // Once, on opening: the first field to fill in (a months field if there is one, else the password).
    box.current?.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !latest.current.pending) latest.current.onClose();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={titleId} className="card max-h-[90vh] w-full max-w-md overflow-y-auto p-6" data-testid="confirm-dialog">
        <form action={action}>
          {Object.entries(hidden).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <h2 id={titleId} className="display text-xl">
            {title}
          </h2>
          <div className="mt-4 space-y-3 text-sm">{children}</div>
          <label className="mt-5 block border-t border-hairline pt-5">
            <span className="mb-1 flex items-center gap-1.5 text-xs text-muted">
              <LockKeyhole className="h-3.5 w-3.5" aria-hidden /> {t("password")}
            </span>
            <input type="password" name="password" required maxLength={200} autoComplete="current-password" className="field" dir="ltr" data-testid="confirm-password" />
          </label>
          <p aria-live="polite" className="mt-2 min-h-5 text-sm text-danger" data-testid="confirm-error">
            {error}
          </p>
          <div className="mt-3 flex flex-wrap justify-end gap-3">
            <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
              {t("back")}
            </Button>
            <Button type="submit" variant={danger ? "danger" : "primary"} disabled={pending} data-testid="confirm-submit">
              {pending ? tc("loading") : confirmLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
