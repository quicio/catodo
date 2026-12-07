import { useEffect, useRef, type CSSProperties } from "react";
import AppearanceSettings from "../AppearanceSettings";
import { channelColor } from "../../channelColors";
import { Icon } from "../../icons";
import { api } from "../../api/client";
import type { HomeSlotProps } from "./types";

/**
 * Popover de tema/overrides. Posicionado en la misma zona que el botón ⚙
 * (right: 24, top: 50% + offset). Se muestra cuando `homeState.showConfig`.
 *
 * El selector de Layout no está en homeState (es estado de App, no del Home) —
 * lo gestiona el orquestador vía props.
 */
export function AppearanceSettingsPopover({
  state,
  channels,
  homeState,
  layoutId,
  onLayoutChange,
}: HomeSlotProps) {
  const { showConfig, openPair, closePair, toggleConfig } = homeState;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const current = channels.find((channel) => channel.id === state.current_channel_id);
  const settingsAccent = current ? channelColor(current) : null;

  useEffect(() => {
    if (!showConfig) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusables = () =>
      Array.from(
        panel?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter((element) => element.offsetParent !== null);
    const initial =
      panel?.querySelector<HTMLElement>('[aria-current="true"]') ??
      focusables()[0];
    initial?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (!panel) return;
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      const isTextControl =
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (tag === "INPUT" &&
          !["checkbox", "radio", "button", "submit"].includes(
            (active as HTMLInputElement).type,
          ));
      if (event.key === "Tab") {
        const list = focusables();
        if (list.length === 0) return;
        const first = list[0];
        const last = list[list.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.key === "ArrowRight" && active?.classList.contains("settings-nav-item")) {
        const target = panel.querySelector<HTMLElement>(
          ".settings-content button, .settings-content input, .settings-content select, .settings-content textarea, .settings-content [tabindex]:not([tabindex='-1'])",
        );
        if (target) {
          event.preventDefault();
          target.focus();
        }
        return;
      }
      if (event.key === "ArrowLeft") {
        const content = panel.querySelector<HTMLElement>(".settings-content");
        if (content?.contains(active)) {
          const nav = panel.querySelector<HTMLElement>('.settings-nav-item[aria-current="true"]');
          if (nav) {
            event.preventDefault();
            nav.focus();
          }
          return;
        }
      }
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !isTextControl) {
        const list = focusables();
        if (list.length === 0) return;
        event.preventDefault();
        const index = active ? list.indexOf(active) : -1;
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const next = index < 0 ? 0 : (index + delta + list.length) % list.length;
        list[next]?.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      previousFocus.current?.focus();
    };
  }, [showConfig]);

  if (!showConfig) return null;

  return (
    <>
    <div
      className="settings-backdrop"
      aria-hidden="true"
      onClick={toggleConfig}
    />
    <div
      ref={panelRef}
      className="settings-panel"
      role="dialog"
      aria-modal="true"
      aria-label="Ajustes de Cátodo"
      style={
        {
          ...(settingsAccent
            ? { "--settings-accent": settingsAccent, "--accent": settingsAccent }
            : {}),
        } as CSSProperties
      }
      onClick={(e) => e.stopPropagation()}
    >
      <div className="settings-header">
        <span className="settings-title">AJUSTES</span>
        <button
          type="button"
          className="settings-close"
          aria-label="Cerrar ajustes"
          onClick={toggleConfig}
        >
          <Icon name="x" size={18} strokeWidth={2} color="currentColor" />
        </button>
      </div>
      <AppearanceSettings
        homeState={homeState}
        onPair={() => {
          closePair();
          openPair();
        }}
        layoutId={layoutId}
        onLayoutChange={(id) => {
          if (onLayoutChange) onLayoutChange(id);
          api.setConfig({ home_layout_id: id }).catch(console.warn);
        }}
      />
      <div className="settings-footer">
        ↑↓ mover · ←→ ajustar · Enter elegir · Esc cerrar
      </div>
    </div>
    </>
  );
}
