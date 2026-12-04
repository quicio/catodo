import type { CSSProperties, ReactNode } from "react";
import { Icon } from "../icons";
import { UI, type MediaSkin } from "./skins";

// Chrome compartido de los players de Media y Flux: contenedor lateral con
// pestañas (Audio / Subtítulos / Velocidad) y opciones seleccionables.

export interface PlayerPanelTab {
  id: string;
  label: string;
}

export function PlayerPanelTabButton({
  skin,
  active,
  label,
  onClick,
}: {
  skin: MediaSkin;
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        flex: 1,
        padding: "8px 0",
        border: "none",
        borderBottom: `2px solid ${active ? skin.accent : "transparent"}`,
        background: "transparent",
        color: active ? skin.accent : skin.dim,
        fontFamily: skin.labelFont,
        fontSize: UI.smallFont,
        letterSpacing: skin.labelSpacing,
        textTransform: "uppercase",
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );
}

export function PlayerPanelOption({
  skin,
  label,
  meta,
  active,
  onClick,
}: {
  skin: MediaSkin;
  label: string;
  meta?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="media-menu-option"
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        padding: "9px 10px",
        border: "none",
        borderRadius: "var(--radius-md)",
        background: active ? skin.menu.active : "transparent",
        color: skin.text,
        fontSize: "clamp(11px, 1.3vh, 13px)",
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
        {label}
      </span>
      {meta && (
        <span
          style={{
            flexShrink: 0,
            fontFamily: "var(--font-mono)",
            fontSize: 9,
            color: skin.dim,
          }}
        >
          {meta}
        </span>
      )}
      {active && <Icon name="check" size={14} strokeWidth={2} color={skin.accent} />}
    </button>
  );
}

export function PlayerPanelEmpty({ skin, children }: { skin: MediaSkin; children: ReactNode }) {
  return (
    <div
      style={{
        padding: "12px 10px",
        color: skin.dim,
        fontFamily: "var(--font-mono)",
        fontSize: 11,
      }}
    >
      {children}
    </div>
  );
}

export function PlayerPanel({
  skin,
  tabs,
  activeTab,
  onTab,
  children,
  style,
}: {
  skin: MediaSkin;
  tabs: PlayerPanelTab[];
  activeTab: string;
  onTab: (id: string) => void;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        position: "absolute",
        right: 0,
        bottom: "calc(100% + 12px)",
        width: UI.menuWidth,
        maxHeight: "min(50vh, 420px)",
        display: "flex",
        flexDirection: "column",
        padding: 6,
        background: skin.menu.background,
        border: skin.menu.border,
        borderRadius: skin.panel.radius,
        boxShadow: "0 12px 40px rgba(0,0,0,0.65)",
        backdropFilter: skin.panel.backdrop,
        zIndex: 20,
        ...style,
      }}
    >
      <div
        style={{
          display: "flex",
          flexShrink: 0,
          borderBottom: `1px solid ${skin.menu.border}`,
          marginBottom: 6,
        }}
      >
        {tabs.map((tab) => (
          <PlayerPanelTabButton
            key={tab.id}
            skin={skin}
            label={tab.label}
            active={activeTab === tab.id}
            onClick={() => onTab(tab.id)}
          />
        ))}
      </div>
      <div
        className="media-episode-list-scroll"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 2,
          overflowY: "auto",
        }}
      >
        {children}
      </div>
    </div>
  );
}
