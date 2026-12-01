import { useEffect, useState } from "react";
import { api, type FluxSource } from "../api/client";
import { Icon } from "../icons";

function openFuentes() {
  // Ajustes se monta recién cuando showConfig pasa a true; el tab se pide
  // en el siguiente tick para que el listener ya esté suscripto.
  window.dispatchEvent(new Event("catodo:open-settings"));
  window.setTimeout(() => {
    window.dispatchEvent(
      new CustomEvent("catodo:open-settings-tab", { detail: { tab: "fuentes" } })
    );
  }, 80);
}

function healthLabel(source: FluxSource): string {
  if (!source.enabled) return "PAUSADA";
  if (source.health.ok) return "EN LÍNEA";
  return "CON ERROR";
}

export default function FluxChannel() {
  const [sources, setSources] = useState<FluxSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    api
      .fluxSources()
      .then((result) => {
        setSources(result.sources);
        setError(null);
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "No se pudieron cargar las fuentes.");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    const refresh = () => load();
    window.addEventListener("catodo:flux_sources_changed", refresh);
    return () => window.removeEventListener("catodo:flux_sources_changed", refresh);
  }, []);

  return (
    <div className="flux-root">
      <header className="flux-header">
        <div className="flux-brand">
          <span className="flux-mark">
            <Icon name="play" size={20} strokeWidth={2} color="currentColor" />
          </span>
          <div>
            <span className="flux-eyebrow">CANAL</span>
            <h1 className="flux-title">Flux</h1>
          </div>
        </div>
        <div className="flux-counter">
          {loading ? "CARGANDO" : `${sources.length} ${sources.length === 1 ? "FUENTE" : "FUENTES"}`}
        </div>
      </header>

      <main className="flux-main">
        <section className="flux-hero">
          <div>
            <span className="flux-eyebrow">DESCUBRIMIENTO ABIERTO</span>
            <h2 className="flux-heading">Tu contenido, tus fuentes.</h2>
            <p className="flux-copy">
              Flux conecta catálogos compatibles y reproduce directo o por BitTorrent,
              sin salir del kiosko.
            </p>
          </div>
          <div className="flux-actions">
            <button type="button" className="flux-button primary" onClick={openFuentes}>
              <Icon name="settings" size={16} strokeWidth={2} color="currentColor" />
              Administrar fuentes
            </button>
          </div>
        </section>

        {error && (
          <div className="flux-error" role="alert">
            <Icon name="x" size={16} strokeWidth={2} color="currentColor" />
            {error}
          </div>
        )}

        {sources.length > 0 ? (
          <section className="flux-section">
            <div className="flux-section-head">
              <span className="flux-eyebrow">FUENTES ACTIVAS</span>
              <button type="button" className="flux-link" onClick={openFuentes}>
                Configurar
              </button>
            </div>
            <div className="flux-source-grid">
              {sources.map((source) => (
                <article key={source.id} className="flux-source-card">
                  <div className="flux-source-top">
                    <div className="flux-source-name">{source.manifest.name}</div>
                    <span
                      className={`flux-health ${source.enabled && source.health.ok ? "ok" : "bad"}`}
                    >
                      {healthLabel(source)}
                    </span>
                  </div>
                  <div className="flux-source-id">{source.manifest.id}</div>
                  <div className="flux-source-meta">
                    {source.manifest.resources.map((resource) => resource.name).join(" · ")}
                  </div>
                </article>
              ))}
            </div>
            <p className="flux-note">
              El discovery y la reproducción se conectan en la próxima etapa del canal.
            </p>
          </section>
        ) : (
          <section className="flux-onboarding">
            <div className="flux-steps">
              <article className="flux-step">
                <span className="flux-step-num">01</span>
                <h3>Agregá una fuente</h3>
                <p>Pegá la URL del manifest de un addon compatible desde Ajustes → Fuentes.</p>
              </article>
              <article className="flux-step">
                <span className="flux-step-num">02</span>
                <h3>Explorá catálogos</h3>
                <p>Flux reúne catálogos, búsqueda y fichas de las fuentes que habilites.</p>
              </article>
              <article className="flux-step">
                <span className="flux-step-num">03</span>
                <h3>Reproducí</h3>
                <p>Directo por HTTP/HLS o en streaming P2P con el motor BitTorrent.</p>
              </article>
            </div>

            <div className="flux-magnet-card">
              <div>
                <span className="flux-eyebrow">MAGNET MANUAL</span>
                <h3>Pegar un magnet</h3>
                <p>El motor P2P se habilita en la próxima etapa. Esta entrada queda preparada para cuando esté disponible.</p>
              </div>
              <div className="flux-magnet-form">
                <input
                  className="flux-input"
                  placeholder="magnet:?xt=urn:btih:…"
                  aria-label="Magnet"
                  disabled
                />
                <button type="button" className="flux-button" disabled>
                  Reproducir
                </button>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
