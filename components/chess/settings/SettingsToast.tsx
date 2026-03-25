"use client";

import clsx from "clsx";

export interface SettingsToastState {
  id: number;
  tone: "success" | "error";
  message: string;
}

interface SettingsToastProps {
  toast: SettingsToastState | null;
}

export function SettingsToast({ toast }: SettingsToastProps) {
  if (!toast) {
    return null;
  }

  return (
    <div className={clsx("settings-toast", toast.tone === "success" ? "settings-toast-success" : "settings-toast-error")} role="status" aria-live="polite">
      {toast.message}
    </div>
  );
}

