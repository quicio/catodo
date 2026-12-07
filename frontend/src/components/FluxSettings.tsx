import { useCallback, useEffect, useState, type CSSProperties } from "react";
import {
  api,
  type FluxCatalogRef,
  type FluxHomeSettings,
  type FluxSource,
} from "../api/client";
import { Icon } from "../icons";
import { MEDIA_SKINS, useMediaSkin } from "../media/skins";

function catalogKey(catalog: FluxCatalogRef): string {
  return `${catalog.addon_id}|${catalog.type}|${catalog.id}`;
}

const sectionLabel: CSSProperties = {
  fontSize: 10,
  letterSpacing: 2,
  opacity: 0.6,
  padding: "12px 8px 4px",
  fontFamily: "var(--font-mono)",
};

const inputStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  padding: "7px 9px",
  fontSize: 11,
  fontFamily: "var(--font-mono)",
  color: "var(--text)",
  background: "color-mix(in srgb, var(--text) 4%, transparent)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-sm)",
};

const buttonStyle: CSSProperties = {
  padding: "6px 10px",
  fontSize: 10.5,
  fontFamily: "var(--font-mono)",
  background: "transparent",
  color: "var(--text-dim)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius-sm)",
  cursor: "pointer",
};

const primaryButtonStyle: CSSProperties = {
  ...buttonStyle,
  color: "var(--text)",
  borderColor: "var(--accent)",
  background: "color-mix(in srgb, var(--accent) 16%, transparent)",
};

const dangerButtonStyle: CSSProperties = {
  ...buttonStyle,
  color: "var(--danger)",
  borderColor: "color-mix(in srgb, var(--danger) 40%, var(--border))",
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function healthText(source: FluxSource): string {
  if (!source.enabled) return "Pausada";
  if (source.health.ok) {
    const latency = source.health.latency_ms;
    return latency !== null && latency !== undefined ? `En línea · ${latency} ms` : "En línea";
  }
  return source.health.detail || "Sin respuesta";
}

export default function FluxSettings() {
  const { skinId, setSkin } = useMediaSkin();
  const [autoNext, setAutoNext] = useState(() => {
    try {
      return window.localStorage.getItem("catodo:flux-auto-next") !== "0";
    } catch {
      return true;
    }
  });
  const [sources, setSources] = useState<FluxSource[]>([]);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cacheDir, setCacheDir] = useState("");
  const [cacheMaxGb, setCacheMaxGb] = useState("20");
  const [maxPeers, setMaxPeers] = useState("60");
  const [seedEnabled, setSeedEnabled] = useState(false);
  const [homeSettings, setHomeSettings] = useState<FluxHomeSettings | null>(null);
  const [catalogs, setCatalogs] = useState<FluxCatalogRef[]>([]);
  const [cache, setCache] = useState<{ used_gb: number; max_gb: number } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [result, config, home, fluxState] = await Promise.all([
        api.fluxSources(),
        api.config(),
        api.fluxHome(),
        api.fluxState(),
      ]);
      setSources(result.sources);
      setCacheDir(String(config.flux_cache_dir ?? ""));
      setCacheMaxGb(String(config.flux_cache_max_gb ?? 20));
      setMaxPeers(String(config.flux_max_peers ?? 60));
      setSeedEnabled(config.flux_seed_enabled === true);
      setHomeSettings(home.settings);
      setCatalogs(home.catalogs);
      setCache(fluxState.cache ?? null);
      setError(null);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const onChanged = () => refresh();
    window.addEventListener("catodo:flux_sources_changed", onChanged);
    window.addEventListener("catodo:flux_home_changed", onChanged);
    return () => {
      window.removeEventListener("catodo:flux_sources_changed", onChanged);
      window.removeEventListener("catodo:flux_home_changed", onChanged);
    };
  }, [refresh]);

  const run = async (
    key: string,
    action: () => Promise<unknown>,
    message?: string
  ): Promise<boolean> => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await action();
      await refresh();
      if (message) setNotice(message);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const add = () => {
    const value = url.trim();
    if (!value) {
      setError("Pegá la URL del manifest.");
      return;
    }
    run("add", () => api.addFluxSource(value), "Fuente agregada.").then((ok) => {
      if (ok) setUrl("");
    });
  };

  const saveLimits = () => {
    const cache = Number(cacheMaxGb);
    const peers = Number(maxPeers);
    if (!Number.isFinite(cache) || cache <= 0) {
      setError("El límite de caché debe ser un número mayor a 0.");
      return;
    }
    if (!Number.isInteger(peers) || peers <= 0) {
      setError("El máximo de peers debe ser un entero mayor a 0.");
      return;
    }
    run(
      "limits",
      () =>
        api.setConfig({
          flux_cache_max_gb: cache,
          flux_max_peers: peers,
          flux_seed_enabled: seedEnabled,
        }),
      "Límites guardados."
    );
  };

  const saveHome = (patch: Partial<FluxHomeSettings>) => {
    if (!homeSettings) return;
    const next = { ...homeSettings, ...patch };
    setHomeSettings(next);
    run("home", () => api.saveFluxHome(next), "Inicio actualizado.");
  };

  const toggleHomeCatalog = (catalog: FluxCatalogRef) => {
    if (!homeSettings) return;
    const key = catalogKey(catalog);
    const selected = homeSettings.catalog_keys.includes(key);
    if (!selected && homeSettings.catalog_keys.length >= 8) {
      setError("Podés elegir hasta 8 catálogos para el inicio.");
      return;
    }
    saveHome({
      catalog_keys: selected
        ? homeSettings.catalog_keys.filter((value) => value !== key)
        : [...homeSettings.catalog_keys, key],
    });
  };

  const move = (source: FluxSource, delta: number) => {
    const index = sources.findIndex((item) => item.id === source.id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= sources.length) return;
    const other = sources[target];
    run(`move-${source.id}`, async () => {
      await api.updateFluxSource(source.id, { order: other.order });
      await api.updateFluxSource(other.id, { order: source.order });
    });
  };

  return (
    <div style={{ padding: "4px 8px" }}>
      <div
        style={{
          paddingBottom: 12,
          marginBottom: 6,
          borderBottom: "1px solid var(--border)",
        }}
      >
        <div
          style={{
            fontFamily: "var(--font-display)",
            fontSize: 22,
            fontWeight: 700,
            letterSpacing: "-0.02em",
            color: "var(--text)",
          }}
        >
          CÁTODO FLUX
        </div>
        <div
          style={{
            marginTop: 3,
            fontSize: 11,
            lineHeight: 1.5,
            color: "var(--text-dim)",
          }}
        >
          Fuentes de contenido y motor P2P del canal Flux. Cátodo valida la
          fuente al agregarla; no ejecuta código de terceros.
        </div>
      </div>

      <div style={sectionLabel}>ESTILO DEL CANAL</div>
      <div style={{ padding: "0 4px 4px" }}>
        <label className="flux-skin">
          <span>ESTILO</span>
          <select value={skinId} onChange={(event) => setSkin(event.target.value)}>
            {MEDIA_SKINS.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div style={sectionLabel}>REPRODUCCIÓN</div>
      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "0 4px 6px",
          fontSize: 12,
          cursor: "pointer",
        }}
      >
        <input
          type="checkbox"
          checked={autoNext}
          onChange={(event) => {
            const next = event.target.checked;
            setAutoNext(next);
            try {
              window.localStorage.setItem("catodo:flux-auto-next", next ? "1" : "0");
            } catch {
              // Sin storage, la preferencia dura lo que dure la sesión.
            }
            window.dispatchEvent(new Event("catodo:flux-auto-next"));
          }}
        />
        <span>Reproducir el siguiente episodio automáticamente</span>
      </label>

      <div style={sectionLabel}>INICIO</div>
      <div style={{ display: "grid", gap: 8, padding: "0 4px 4px" }}>
        {catalogs.length === 0 ? (
          <div style={{ fontSize: 11, color: "var(--text-dim)", opacity: 0.8 }}>
            Las fuentes habilitadas no declaran catálogos.
          </div>
        ) : (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                gap: 6,
              }}
            >
              {catalogs.map((catalog) => {
                const key = catalogKey(catalog);
                const selected = homeSettings?.catalog_keys.includes(key) ?? false;
                return (
                  <label
                    key={key}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 7,
                      minWidth: 0,
                      padding: "7px 9px",
                      border: `1px solid ${
                        selected
                          ? "color-mix(in srgb, var(--accent) 55%, var(--border))"
                          : "var(--border)"
                      }`,
                      borderRadius: "var(--radius-sm)",
                      background: selected
                        ? "color-mix(in srgb, var(--accent) 9%, transparent)"
                        : "transparent",
                      color: selected ? "var(--text)" : "var(--text-dim)",
                      fontSize: 11,
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleHomeCatalog(catalog)}
                    />
                    <span
                      style={{
                        minWidth: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={`${catalog.name} · ${catalog.addon_name}`}
                    >
                      {catalog.name}
                      <span
                        style={{
                          display: "block",
                          fontFamily: "var(--font-mono)",
                          fontSize: 9,
                          color: "var(--text-dim)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {catalog.addon_name}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
                fontSize: 11,
                color: "var(--text-dim)",
              }}
            >
              <span style={{ fontFamily: "var(--font-mono)", fontSize: 10 }}>
                {homeSettings?.catalog_keys.length ?? 0} / 8 filas
              </span>
              <label style={{ display: "flex", alignItems: "center", gap: 7 }}>
                Elementos
                <select
                  value={homeSettings?.item_count ?? 14}
                  onChange={(event) =>
                    saveHome({ item_count: Number(event.target.value) })
                  }
                  style={{
                    padding: "5px 7px",
                    border: "1px solid var(--border)",
                    borderRadius: "var(--radius-sm)",
                    background: "var(--surface)",
                    color: "var(--text)",
                    fontFamily: "var(--font-mono)",
                    fontSize: 10.5,
                  }}
                >
                  {[8, 12, 16, 24].map((count) => (
                    <option key={count} value={count}>
                      {count}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                style={buttonStyle}
                disabled={busy !== null || (homeSettings?.catalog_keys.length ?? 0) === 0}
                onClick={() => saveHome({ catalog_keys: [] })}
              >
                Ninguno
              </button>
            </div>
          </>
        )}
      </div>

      <div style={sectionLabel}>AGREGAR FUENTE</div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input
          style={inputStyle}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") add();
          }}
          placeholder="https://addon.example/manifest.json"
          aria-label="URL del manifest de la fuente"
        />
        <button
          type="button"
          style={primaryButtonStyle}
          disabled={busy === "add"}
          onClick={add}
        >
          {busy === "add" ? "Validando…" : "Agregar"}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            marginTop: 10,
            padding: "8px 10px",
            borderRadius: "var(--radius-sm)",
            border: "1px solid color-mix(in srgb, var(--danger) 45%, var(--border))",
            background: "color-mix(in srgb, var(--danger) 10%, transparent)",
            color: "var(--danger)",
            fontSize: 11,
            fontFamily: "var(--font-mono)",
          }}
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          style={{
            marginTop: 10,
            padding: "8px 10px",
            borderRadius: "var(--radius-sm)",
            border: "1px solid color-mix(in srgb, var(--accent) 40%, var(--border))",
            background: "color-mix(in srgb, var(--accent) 10%, transparent)",
            color: "var(--text)",
            fontSize: 11,
            fontFamily: "var(--font-mono)",
          }}
        >
          {notice}
        </div>
      )}

      <div style={sectionLabel}>FUENTES INSTALADAS</div>
      {sources.length === 0 ? (
        <div style={{ padding: "10px 8px", fontSize: 11, color: "var(--text-dim)", opacity: 0.75 }}>
          Todavía no hay fuentes. Pegá una URL de manifest para empezar.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {sources.map((source) => (
            <div
              key={source.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                flexWrap: "wrap",
                padding: "10px 4px",
                borderBottom: "1px solid var(--border)",
              }}
            >
              <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 13, color: "var(--text)" }}>
                    {source.manifest.name}
                  </span>
                  <span
                    style={{
                      fontSize: 9.5,
                      fontFamily: "var(--font-mono)",
                      letterSpacing: 0.6,
                      padding: "2px 6px",
                      borderRadius: 999,
                      border: "1px solid var(--border)",
                      color: source.enabled && source.health.ok ? "var(--accent)" : "var(--text-dim)",
                      maxWidth: 190,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                    title={healthText(source)}
                  >
                    {healthText(source)}
                  </span>
                </div>
                <div
                  style={{
                    marginTop: 3,
                    fontSize: 10,
                    fontFamily: "var(--font-mono)",
                    color: "var(--text-dim)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                  title={source.url}
                >
                  {source.manifest.id} · {source.url}
                </div>
              </div>

              <button
                type="button"
                style={buttonStyle}
                disabled={busy !== null}
                onClick={() => move(source, -1)}
                aria-label={`Subir ${source.manifest.name}`}
                title="Subir"
              >
                ↑
              </button>
              <button
                type="button"
                style={buttonStyle}
                disabled={busy !== null}
                onClick={() => move(source, 1)}
                aria-label={`Bajar ${source.manifest.name}`}
                title="Bajar"
              >
                ↓
              </button>
              <button
                type="button"
                style={buttonStyle}
                disabled={busy !== null}
                onClick={() =>
                  run(
                    `toggle-${source.id}`,
                    () => api.updateFluxSource(source.id, { enabled: !source.enabled }),
                    source.enabled ? "Fuente pausada." : "Fuente habilitada."
                  )
                }
              >
                {source.enabled ? "Pausar" : "Activar"}
              </button>
              <button
                type="button"
                style={buttonStyle}
                disabled={busy !== null}
                onClick={() => run(`test-${source.id}`, () => api.testFluxSource(source.id))}
              >
                Probar
              </button>
              <button
                type="button"
                style={dangerButtonStyle}
                disabled={busy !== null}
                onClick={() => {
                  if (!window.confirm(`¿Quitar la fuente ${source.manifest.name}?`)) return;
                  run(`remove-${source.id}`, () => api.removeFluxSource(source.id));
                }}
                aria-label={`Quitar ${source.manifest.name}`}
              >
                <Icon name="x" size={13} strokeWidth={2} color="currentColor" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={sectionLabel}>LÍMITES DEL MOTOR P2P</div>
      <div style={{ display: "grid", gap: 8, padding: "0 4px" }}>
        <div
          style={{
            padding: "7px 9px",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-sm)",
            background: "color-mix(in srgb, var(--text) 3%, transparent)",
            fontFamily: "var(--font-mono)",
            fontSize: 10,
            color: "var(--text-dim)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
          title={cacheDir}
        >
          CACHÉ · {cacheDir || "sin configurar"}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--text-dim)" }}>
            Caché máxima (GB)
            <input
              style={{ ...inputStyle, flex: "0 0 92px", width: 92 }}
              type="number"
              min={1}
              value={cacheMaxGb}
              onChange={(event) => setCacheMaxGb(event.target.value)}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--text-dim)" }}>
            Máx. pares
            <input
              style={{ ...inputStyle, flex: "0 0 92px", width: 92 }}
              type="number"
              min={1}
              value={maxPeers}
              onChange={(event) => setMaxPeers(event.target.value)}
            />
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 11, color: "var(--text-dim)" }}>
            <input
              type="checkbox"
              checked={seedEnabled}
              onChange={(event) => setSeedEnabled(event.target.checked)}
            />
            Compartir al cerrar
          </label>
          <button
            type="button"
            style={buttonStyle}
            disabled={busy === "limits"}
            onClick={saveLimits}
          >
            {busy === "limits" ? "Guardando…" : "Guardar límites"}
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginTop: 10, fontSize: 11, color: "var(--text-dim)" }}>
          <span>
            CACHÉ USADA: {cache ? `${cache.used_gb.toFixed(1)} / ${cache.max_gb.toFixed(0)} GB` : "—"}
          </span>
          <button
            type="button"
            style={buttonStyle}
            disabled={busy === "cache"}
            onClick={() => run("cache", () => api.command("flux", "clear_cache"), "Caché limpiada.")}
          >
            {busy === "cache" ? "Limpiando…" : "Limpiar inactivos"}
          </button>
        </div>
      </div>

      <div style={{ ...sectionLabel, marginTop: 8 }}>CÓMO FUNCIONA</div>
      <div style={{ padding: "0 8px", fontSize: 10.5, lineHeight: 1.5, color: "var(--text-dim)", opacity: 0.8 }}>
        Las fuentes se validan al agregarlas. El motor P2P usa la caché local y se
        detiene al salir del canal; el progreso se guarda para reanudar.
      </div>
    </div>
  );
}
