import { useEffect, useMemo, useState } from "react";
import { Icon } from "../icons";
import type { WallpaperMix, WallpaperSettings as WallpaperConfig } from "../api/client";
import type { SharedHomeState } from "./home/types";

const ROTATIONS = [12, 30, 60, 300];

function categoryLabel(id: string, state: SharedHomeState): string {
  return state.wallpaperCategories.find((category) => category.id === id)?.label ?? id;
}

function mixCount(mix: WallpaperMix, state: SharedHomeState): number {
  return state.wallpaperItems.filter(
    (item) =>
      mix.categories.includes(item.category) && state.ratings[item.id] !== "down",
  ).length;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function WallpaperSettings({
  homeState,
}: {
  homeState: SharedHomeState;
}) {
  const {
    wallpapers,
    wallpaperItems,
    wallpaperCategories,
    wallpaperSettings,
    wallpaperFallback,
    ratings,
    wpIndex,
    loadingWp,
    importingWp,
    artistWp,
    showSpotifyBg,
    onRate,
    requestWallpapers,
    importWallpapers,
    deleteWallpaper,
    saveWallpaperSettings,
    restoreWallpapers,
  } = homeState;

  const activeMix =
    wallpaperSettings.mixes.find((mix) => mix.id === wallpaperSettings.active_mix) ??
    wallpaperSettings.mixes[0];
  const activeItems = useMemo(
    () => wallpaperItems.filter((item) => wallpapers.includes(item.url)),
    [wallpaperItems, wallpapers],
  );
  const usingArtist = showSpotifyBg && artistWp.length > 0;
  const currentItem = activeItems.length > 0 ? activeItems[wpIndex % activeItems.length] : null;
  const currentArtist = usingArtist ? artistWp[wpIndex % artistWp.length] : null;
  const currentUrl = usingArtist ? currentArtist : currentItem?.url ?? null;
  const currentId = usingArtist
    ? currentArtist?.split("/").pop()?.split(".")[0] ?? null
    : currentItem?.id ?? null;
  const currentRating = currentId ? ratings[currentId] : undefined;
  const downCount = Object.values(ratings).filter((rating) => rating === "down").length;

  const [editor, setEditor] = useState<{
    id: string;
    name: string;
    categories: string[];
    isNew: boolean;
  } | null>(null);
  const [filter, setFilter] = useState("todas");
  const [downloadCategories, setDownloadCategories] = useState<string[]>(
    activeMix?.categories ?? [],
  );
  const [downloadCount, setDownloadCount] = useState(8);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mixCategories = wallpaperCategories.filter(
    (category) => category.id !== "anteriores",
  );
  const downloadableCategories = useMemo(
    () => wallpaperCategories.filter((category) => category.downloadable),
    [wallpaperCategories],
  );
  const rotationOptions = useMemo(
    () =>
      Array.from(
        new Set([...ROTATIONS, wallpaperSettings.rotation_seconds]),
      ).sort((left, right) => left - right),
    [wallpaperSettings.rotation_seconds],
  );
  const activeCategoryKey = activeMix?.categories.join(",") ?? "";

  useEffect(() => {
    const allowed = new Set(downloadableCategories.map((category) => category.id));
    setDownloadCategories(
      (activeMix?.categories ?? []).filter((id) => allowed.has(id)),
    );
  }, [activeMix?.id, activeCategoryKey, downloadableCategories]);
  const visibleCount = wallpaperItems.filter((item) => ratings[item.id] !== "down").length;
  const filtered = wallpaperItems.filter((item) => {
    if (filter === "descartados") return ratings[item.id] === "down";
    if (filter === "todas") return true;
    return item.category === filter;
  });

  const save = async (next: WallpaperConfig, message?: string) => {
    setBusy(true);
    setError(null);
    try {
      await saveWallpaperSettings(next);
      if (message) setStatus(message);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const activateMix = (id: string) => {
    if (id === wallpaperSettings.active_mix) return;
    void save({ ...wallpaperSettings, active_mix: id }, `Mezcla activa: ${wallpaperSettings.mixes.find((mix) => mix.id === id)?.name ?? id}`);
  };

  const startNewMix = () => {
    setEditor({
      id: `mix-${Date.now().toString(36)}`,
      name: "",
      categories: activeMix?.categories ?? [],
      isNew: true,
    });
    setError(null);
  };

  const startEditMix = (mix: WallpaperMix) => {
    setEditor({ id: mix.id, name: mix.name, categories: mix.categories, isNew: false });
    setError(null);
  };

  const saveEditor = async () => {
    if (!editor) return;
    if (!editor.name.trim()) {
      setError("Poné un nombre a la mezcla.");
      return;
    }
    if (editor.categories.length === 0) {
      setError("Elegí al menos una categoría.");
      return;
    }
    const mix: WallpaperMix = {
      id: editor.id,
      name: editor.name.trim(),
      categories: editor.categories,
    };
    const mixes = editor.isNew
      ? [...wallpaperSettings.mixes, mix]
      : wallpaperSettings.mixes.map((current) => (current.id === mix.id ? mix : current));
    await save(
      {
        ...wallpaperSettings,
        active_mix: editor.isNew ? mix.id : wallpaperSettings.active_mix,
        mixes,
      },
      editor.isNew ? `Mezcla “${mix.name}” creada.` : `Mezcla “${mix.name}” actualizada.`,
    );
    setEditor(null);
  };

  const removeMix = async (mix: WallpaperMix) => {
    if (wallpaperSettings.mixes.length <= 1) {
      setError("Necesitás al menos una mezcla.");
      return;
    }
    if (
      typeof window.confirm === "function" &&
      !window.confirm(`¿Borrar la mezcla “${mix.name}”? Los fondos no se borran.`)
    ) {
      return;
    }
    const mixes = wallpaperSettings.mixes.filter((current) => current.id !== mix.id);
    await save(
      {
        ...wallpaperSettings,
        active_mix:
          wallpaperSettings.active_mix === mix.id ? mixes[0].id : wallpaperSettings.active_mix,
        mixes,
      },
      `Mezcla “${mix.name}” borrada.`,
    );
    if (editor?.id === mix.id) setEditor(null);
  };

  const toggleDownloadCategory = (id: string) => {
    setDownloadCategories((previous) =>
      previous.includes(id)
        ? previous.filter((value) => value !== id)
        : [...previous, id],
    );
    setStatus(null);
  };

  const includeInActiveMix = async (ids: string[]) => {
    if (!activeMix) return;
    const missing = ids.filter((id) => !activeMix.categories.includes(id));
    if (missing.length === 0) return;
    await saveWallpaperSettings({
      ...wallpaperSettings,
      mixes: wallpaperSettings.mixes.map((mix) =>
        mix.id === activeMix.id
          ? { ...mix, categories: [...mix.categories, ...missing] }
          : mix,
      ),
    });
  };

  const download = async () => {
    const selected = downloadCategories.filter((id) =>
      downloadableCategories.some((category) => category.id === id),
    );
    if (selected.length === 0) {
      setError("Elegí al menos una categoría para descargar.");
      return;
    }
    setBusy(true);
    setError(null);
    setStatus("Buscando y descargando fondos…");
    try {
      await requestWallpapers(selected, downloadCount);
      await includeInActiveMix(selected);
      setStatus("Descarga terminada. Los fondos nuevos ya están en la biblioteca.");
    } catch (cause) {
      setError(errorText(cause));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  };

  const importFolder = async () => {
    const picker = window.catodo?.pickDirectory;
    if (!picker) {
      setError("El selector de carpetas sólo está disponible en la app de escritorio.");
      return;
    }
    setError(null);
    try {
      const path = await picker({ title: "Elegir carpeta de fondos" });
      if (!path) return;
      setBusy(true);
      setStatus("Importando imágenes…");
      const result = await importWallpapers(path);
      if (result.imported > 0) await includeInActiveMix(["mias"]);
      setStatus(
        `Importadas ${result.imported} imágenes${result.skipped ? ` · ${result.skipped} omitidas` : ""}.`,
      );
    } catch (cause) {
      setError(errorText(cause));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  };

  const removeWallpaper = async (file: string, id: string) => {
    if (
      typeof window.confirm === "function" &&
      !window.confirm("¿Eliminar este fondo de la biblioteca? No se puede deshacer.")
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await deleteWallpaper(file);
      setStatus(`Se eliminó ${id}.`);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wallpaper-manager">
      <section className="wallpaper-section">
        <div className="wallpaper-section-head">
          <h3 className="wallpaper-section-title">Ahora</h3>
          <span className="wallpaper-meta">
            {usingArtist
              ? "Portada del artista"
              : wallpaperFallback
                ? "Mezcla vacía · mostrando biblioteca"
                : `${activeItems.length} fondos en rotación · ${wallpaperSettings.rotation_seconds} s`}
          </span>
        </div>

        {currentUrl ? (
          <>
            <div className="wallpaper-hero">
              <img src={currentUrl} alt="Fondo actual" />
              <span className="wallpaper-badge">
                {usingArtist
                  ? "SPOTIFY"
                  : activeMix
                    ? categoryLabel(currentItem?.category ?? "", homeState)
                    : "FONDO"}
              </span>
            </div>
            <div className="wallpaper-actions">
              <button
                type="button"
                className={`wallpaper-button${currentRating === "up" ? " active" : ""}`}
                aria-pressed={currentRating === "up"}
                onClick={() => currentId && onRate(currentId, currentRating === "up" ? "none" : "up")}
              >
                <Icon name="thumbs-up" size={14} strokeWidth={2} color="currentColor" />
                Me gusta
              </button>
              <button
                type="button"
                className={`wallpaper-button${currentRating === "down" ? " danger" : ""}`}
                aria-pressed={currentRating === "down"}
                onClick={() =>
                  currentId && onRate(currentId, currentRating === "down" ? "none" : "down")
                }
              >
                <Icon name="thumbs-down" size={14} strokeWidth={2} color="currentColor" />
                No me gusta
              </button>
              {!usingArtist && currentItem && (
                <button
                  type="button"
                  className="wallpaper-button danger"
                  disabled={busy}
                  onClick={() => void removeWallpaper(currentItem.file, currentItem.id)}
                >
                  <Icon name="x" size={14} strokeWidth={2} color="currentColor" />
                  Eliminar
                </button>
              )}
              {!usingArtist && currentItem && (
                <span className="wallpaper-meta wallpaper-now-name">{currentItem.id}</span>
              )}
            </div>
          </>
        ) : (
          <div className="wallpaper-empty">
            <strong>{usingArtist ? "Sin portada disponible" : "No hay fondos"}</strong>
            {!usingArtist && (
              <span>Elegí categorías para descargar o importá una carpeta.</span>
            )}
          </div>
        )}
      </section>

      <section className="wallpaper-section">
        <div className="wallpaper-section-head">
          <h3 className="wallpaper-section-title">Mezcla activa</h3>
          <span className="wallpaper-meta">
            {activeMix ? `${mixCount(activeMix, homeState)} fondos visibles` : "Sin mezcla"}
          </span>
        </div>

        <div className="wallpaper-mix-list">
          {wallpaperSettings.mixes.map((mix) => {
            const active = mix.id === wallpaperSettings.active_mix;
            return (
              <div className={`wallpaper-mix-row${active ? " active" : ""}`} key={mix.id}>
                <button
                  type="button"
                  className="wallpaper-mix-main"
                  aria-pressed={active}
                  onClick={() => activateMix(mix.id)}
                >
                  <span className="wallpaper-radio" aria-hidden="true" />
                  <span>
                    <strong>{mix.name}</strong>
                    <small>
                      {mix.categories.map((id) => categoryLabel(id, homeState)).join(" · ")}
                    </small>
                  </span>
                </button>
                <span className="wallpaper-mix-count">
                  {mixCount(mix, homeState)}{" "}
                  {mixCount(mix, homeState) === 1 ? "fondo" : "fondos"}
                </span>
                <button
                  type="button"
                  className="wallpaper-mini"
                  onClick={() => startEditMix(mix)}
                >
                  Editar
                </button>
                {wallpaperSettings.mixes.length > 1 && (
                  <button
                    type="button"
                    className="wallpaper-mini danger"
                    onClick={() => void removeMix(mix)}
                  >
                    Borrar
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {editor ? (
          <div className="wallpaper-editor">
            <label className="wallpaper-field">
              <span>Nombre de la mezcla</span>
              <input
                className="wallpaper-input"
                value={editor.name}
                autoFocus
                maxLength={48}
                placeholder="Ej. Noche, Espacio + ciudad"
                onChange={(event) =>
                  setEditor((previous) =>
                    previous ? { ...previous, name: event.target.value } : previous,
                  )
                }
              />
            </label>
            <div className="wallpaper-field">
              <span>Categorías incluidas</span>
              <div className="wallpaper-chip-wrap">
                {mixCategories.map((category) => {
                  const selected = editor.categories.includes(category.id);
                  return (
                    <button
                      type="button"
                      key={category.id}
                      className={`wallpaper-chip${selected ? " active" : ""}`}
                      aria-pressed={selected}
                      onClick={() =>
                        setEditor((previous) =>
                          previous
                            ? {
                                ...previous,
                                categories: selected
                                  ? previous.categories.filter((id) => id !== category.id)
                                  : [...previous.categories, category.id],
                              }
                            : previous,
                        )
                      }
                    >
                      {category.label}
                      <span className="wallpaper-chip-count">{category.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="wallpaper-actions">
              <button
                type="button"
                className="wallpaper-button primary"
                disabled={busy}
                onClick={() => void saveEditor()}
              >
                {editor.isNew ? "Crear mezcla" : "Guardar cambios"}
              </button>
              <button
                type="button"
                className="wallpaper-button"
                onClick={() => setEditor(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="wallpaper-actions">
            <button type="button" className="wallpaper-button" onClick={startNewMix}>
              Nueva mezcla
            </button>
            <label className="wallpaper-inline-field">
              <span>Rota cada</span>
              <select
                className="wallpaper-select"
                value={wallpaperSettings.rotation_seconds}
                onChange={(event) =>
                  void save(
                    { ...wallpaperSettings, rotation_seconds: Number(event.target.value) },
                    "Velocidad de rotación actualizada.",
                  )
                }
              >
                {rotationOptions.map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {seconds < 60 ? `${seconds} s` : `${seconds / 60} min`}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </section>

      <section className="wallpaper-section">
        <div className="wallpaper-section-head">
          <h3 className="wallpaper-section-title">Agregar fondos</h3>
          <span className="wallpaper-meta">
            {downloadCategories.length} de {downloadableCategories.length} categorías
          </span>
        </div>
        <div className="wallpaper-chip-wrap">
          {downloadableCategories.map((category) => {
            const selected = downloadCategories.includes(category.id);
            return (
              <button
                type="button"
                key={category.id}
                className={`wallpaper-chip${selected ? " active" : ""}`}
                aria-pressed={selected}
                onClick={() => toggleDownloadCategory(category.id)}
              >
                {category.label}
                <span className="wallpaper-chip-count">{category.count}</span>
              </button>
            );
          })}
        </div>
        <div className="wallpaper-actions">
          <button
            type="button"
            className="wallpaper-button primary"
            disabled={busy || loadingWp}
            onClick={() => void download()}
          >
            {loadingWp ? "Descargando…" : `Descargar ${downloadCount} fondos`}
          </button>
          <label className="wallpaper-inline-field">
            <span>Cantidad</span>
            <select
              className="wallpaper-select"
              value={downloadCount}
              onChange={(event) => setDownloadCount(Number(event.target.value))}
            >
              {[4, 8, 12, 24].map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="wallpaper-button"
            disabled={busy || importingWp}
            onClick={() => void importFolder()}
          >
            {importingWp ? "Importando…" : "Importar carpeta"}
          </button>
        </div>
        {status && <p className="wallpaper-note">{status}</p>}
        {error && (
          <p className="wallpaper-note error" role="alert">
            {error}
          </p>
        )}
      </section>

      <section className="wallpaper-section">
        <div className="wallpaper-section-head">
          <h3 className="wallpaper-section-title">Biblioteca</h3>
          <span className="wallpaper-meta">
            {visibleCount} visibles · {downCount}{" "}
            {downCount === 1 ? "descartado" : "descartados"}
          </span>
        </div>
        <div className="wallpaper-chip-wrap">
          <button
            type="button"
            className={`wallpaper-chip${filter === "todas" ? " active" : ""}`}
            aria-pressed={filter === "todas"}
            onClick={() => setFilter("todas")}
          >
            Todas
            <span className="wallpaper-chip-count">{wallpaperItems.length}</span>
          </button>
          {wallpaperCategories
            .filter((category) => category.count > 0)
            .map((category) => (
              <button
                type="button"
                key={category.id}
                className={`wallpaper-chip${filter === category.id ? " active" : ""}`}
                aria-pressed={filter === category.id}
                onClick={() => setFilter(category.id)}
              >
                {category.label}
                <span className="wallpaper-chip-count">{category.count}</span>
              </button>
            ))}
          {downCount > 0 && (
            <button
              type="button"
              className={`wallpaper-chip${filter === "descartados" ? " active" : ""}`}
              aria-pressed={filter === "descartados"}
              onClick={() => setFilter("descartados")}
            >
              Descartados
              <span className="wallpaper-chip-count">{downCount}</span>
            </button>
          )}
        </div>

        {filtered.length === 0 ? (
          <div className="wallpaper-empty">
            <strong>No hay fondos en este filtro</strong>
            <span>Probá otra categoría o descargá una tanda nueva.</span>
          </div>
        ) : (
          <div className="wallpaper-grid">
            {filtered.map((item) => {
              const rating = ratings[item.id];
              return (
                <figure className="wallpaper-tile" key={item.id}>
                  <img
                    src={item.thumb}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                  <span className="wallpaper-badge">
                    {categoryLabel(item.category, homeState)}
                  </span>
                  {rating === "down" && (
                    <span className="wallpaper-badge down">Descartado</span>
                  )}
                  <div className="wallpaper-tile-actions">
                    <button
                      type="button"
                      className={`wallpaper-tile-button${rating === "up" ? " active" : ""}`}
                      aria-pressed={rating === "up"}
                      aria-label={`Me gusta ${item.id}`}
                      title="Me gusta"
                      onClick={() => onRate(item.id, rating === "up" ? "none" : "up")}
                    >
                      <Icon name="thumbs-up" size={14} strokeWidth={2} color="currentColor" />
                    </button>
                    <button
                      type="button"
                      className={`wallpaper-tile-button${rating === "down" ? " danger" : ""}`}
                      aria-pressed={rating === "down"}
                      aria-label={`No me gusta ${item.id}`}
                      title="No me gusta"
                      onClick={() => onRate(item.id, rating === "down" ? "none" : "down")}
                    >
                      <Icon name="thumbs-down" size={14} strokeWidth={2} color="currentColor" />
                    </button>
                    <button
                      type="button"
                      className="wallpaper-tile-button danger"
                      aria-label={`Eliminar ${item.id}`}
                      title="Eliminar"
                      disabled={busy}
                      onClick={() => void removeWallpaper(item.file, item.id)}
                    >
                      <Icon name="x" size={14} strokeWidth={2} color="currentColor" />
                    </button>
                  </div>
                </figure>
              );
            })}
          </div>
        )}

        <div className="wallpaper-actions">
          {downCount > 0 && (
            <button
              type="button"
              className="wallpaper-button"
              onClick={() => {
                restoreWallpapers();
                setStatus("Se restauraron los fondos descartados.");
              }}
            >
              Restaurar descartados
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
