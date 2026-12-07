import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { ChannelInfo } from "../../api/client";
import { channelColor } from "../../channelColors";
import { ChannelIcon } from "../../channelIcons";
import type { HomeSlotProps } from "./types";

/** Filas visibles por página. Las columnas salen del breakpoint (3/2). */
const PAGE_ROWS = 3;

function columnsForViewport(): number {
  if (window.matchMedia("(max-width: 640px)").matches) return 2;
  return 3;
}

/**
 * Columnas efectivas de la grilla, sincronizadas con los `@media` de
 * styles.css. La página se arma como `columnas × 3 filas` para que nunca
 * quede una fila colgando fuera de la pantalla.
 */
function useGridColumns(): number {
  const [columns, setColumns] = useState(columnsForViewport);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 640px)");
    const update = () => setColumns(columnsForViewport());
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return columns;
}

/**
 * Grilla de canales con cards hover/morph. Cada card muestra ícono, nombre
 * y CH NN. El `hovered` es estado local (no se comparte).
 *
 * Con más canales que una página (12 en desktop) aparece el paginador:
 * números de canal y atajos Alt+C + N siguen siendo globales.
 */
export function ChannelGrid({ channels, onPick }: Pick<HomeSlotProps, "channels" | "onPick">) {
  const [hovered, setHovered] = useState<string | null>(null);
  const columns = useGridColumns();
  const pageSize = columns * PAGE_ROWS;
  const pageCount = Math.max(1, Math.ceil(channels.length / pageSize));
  const [page, setPage] = useState(0);
  const safePage = Math.min(page, pageCount - 1);
  const start = safePage * pageSize;
  const visible = channels.slice(start, start + pageSize);
  const [focused, setFocused] = useState(0);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pendingFocus = useRef<number | null>(null);

  useEffect(() => {
    if (channels.length > 0) cardRefs.current[0]?.focus();
  }, []);

  useEffect(() => {
    if (channels.length === 0) return;
    if (focused >= channels.length) {
      const next = channels.length - 1;
      setFocused(next);
      cardRefs.current[next]?.focus();
      return;
    }
    if (!document.activeElement?.closest(".home-grid")) {
      cardRefs.current[focused]?.focus();
    }
  }, [channels.length]);

  useEffect(() => {
    const pending = pendingFocus.current;
    if (pending === null) return;
    pendingFocus.current = null;
    cardRefs.current[pending]?.focus();
  }, [safePage]);

  const focusAt = (index: number) => {
    const bounded = Math.max(0, Math.min(channels.length - 1, index));
    setFocused(bounded);
    const targetPage = Math.floor(bounded / pageSize);
    if (targetPage !== safePage) {
      pendingFocus.current = bounded;
      setPage(targetPage);
    } else {
      cardRefs.current[bounded]?.focus();
    }
  };

  const goTo = (next: number) => {
    const bounded = Math.max(0, Math.min(pageCount - 1, next));
    const first = bounded * pageSize;
    setFocused(first);
    setHovered(null);
    if (bounded !== safePage) {
      pendingFocus.current = first;
      setPage(bounded);
    }
  };

  const onGridKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const key = event.key;
    if (
      key !== "ArrowLeft" &&
      key !== "ArrowRight" &&
      key !== "ArrowUp" &&
      key !== "ArrowDown" &&
      key !== "Home" &&
      key !== "End"
    ) {
      return;
    }
    if (channels.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    let next = focused;
    if (key === "ArrowRight") next += 1;
    else if (key === "ArrowLeft") next -= 1;
    else if (key === "ArrowDown") next += columns;
    else if (key === "ArrowUp") next -= columns;
    else if (key === "Home") next = 0;
    else if (key === "End") next = channels.length - 1;
    focusAt(next);
  };

  return (
    <div className={`home-channels${pageCount > 1 ? " is-paged" : ""}`}>
      <div
        className="home-grid"
        role="group"
        aria-label="Canales"
        onKeyDown={onGridKeyDown}
      >
        {visible.map((c: ChannelInfo, i) => {
          const order = start + i;
          const color = channelColor(c);
          const isHover = hovered === c.id;
          const isFocused = focused === order;
          const tint = (percent: number) =>
            `color-mix(in srgb, ${color} ${percent}%, transparent)`;
          return (
            <button
              key={c.id}
              type="button"
              ref={(element) => {
                cardRefs.current[order] = element;
              }}
              tabIndex={isFocused ? 0 : -1}
              aria-label={`Abrir ${c.name}, canal ${order + 1}`}
              className={`home-card${isFocused ? " is-focused" : ""}`}
              onClick={() => onPick(c.id)}
              onMouseEnter={() => setHovered(c.id)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => {
                setHovered(c.id);
                setFocused(order);
              }}
              onBlur={() => setHovered(null)}
              style={{
                background: isHover
                  ? "color-mix(in srgb, var(--text) 8%, transparent)"
                  : "color-mix(in srgb, var(--text) 4%, transparent)",
                border: `1px solid ${isHover || isFocused ? tint(45) : "color-mix(in srgb, var(--text) 10%, transparent)"}`,
                outline: isFocused ? `3px solid ${color}` : undefined,
                boxShadow: isFocused ? `0 0 28px ${tint(35)}` : undefined,
                transform: isHover || isFocused ? "translateY(-6px)" : "translateY(0)",
                transition: "transform 0.15s ease, background 0.15s ease, border 0.15s ease",
              }}
            >
              <div
                className="home-card-icon"
                style={{
                  background: tint(18),
                  color,
                  border: `1px solid ${tint(45)}`,
                  boxShadow: `0 0 18px ${tint(28)}`,
                }}
              >
                <ChannelIcon
                  channelId={c.id}
                  icon={c.icon}
                  channelType={c.type}
                  morphTo={isHover || isFocused ? "play" : undefined}
                  size={30}
                  strokeWidth={2}
                  color={color}
                />
              </div>
              <div className="home-card-name">{c.name}</div>
              <div className="home-card-ch">CH {String(order + 1).padStart(2, "0")}</div>
            </button>
          );
        })}

        {/* Slots vacíos: mantienen las 3 filas (y el paginador en su lugar)
            cuando la última página no está completa. */}
        {pageCount > 1 &&
          Array.from({ length: pageSize - visible.length }, (_, i) => (
            <div
              key={`placeholder-${i}`}
              className="home-card home-card-placeholder"
              aria-hidden="true"
            >
              <div className="home-card-icon" />
              <div className="home-card-name">—</div>
              <div className="home-card-ch">CH 00</div>
            </div>
          ))}
      </div>

      {pageCount > 1 && (
        <nav className="home-pager" aria-label="Páginas de canales">
          <button
            type="button"
            className="home-pager-btn"
            onClick={() => goTo(safePage - 1)}
            disabled={safePage === 0}
            aria-label="Página anterior de canales"
          >
            ANTERIOR
          </button>
          <span className="home-pager-label" aria-live="polite">
            {String(safePage + 1).padStart(2, "0")} / {String(pageCount).padStart(2, "0")}
          </span>
          <button
            type="button"
            className="home-pager-btn"
            onClick={() => goTo(safePage + 1)}
            disabled={safePage === pageCount - 1}
            aria-label="Página siguiente de canales"
          >
            SIGUIENTE
          </button>
        </nav>
      )}
    </div>
  );
}
