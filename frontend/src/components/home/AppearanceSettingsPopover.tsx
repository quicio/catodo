import { useEffect, useRef } from "react";
import AppearanceSettings from "../AppearanceSettings";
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
  homeState,
  layoutId,
  onLayoutChange,
}: HomeSlotProps) {
  const { showConfig, openPair, closePair, toggleConfig } = homeState;
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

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
      if (event.key !== "Tab" || !panel) return;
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
          <Icon name="x" size={16} strokeWidth={2} color="currentColor" />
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
    </div>
    </>
  );
}
