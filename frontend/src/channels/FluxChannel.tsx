import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  api,
  type FluxCatalogItem,
  type FluxCatalogRef,
  type FluxMeta,
  type FluxState,
  type FluxStream,
  type FluxTracks,
  type FluxAudioTrack,
} from "../api/client";
import { Icon } from "../icons";
import { MEDIA_SKINS, UI, useMediaSkin } from "../media/skins";

function openFuentes() {
  window.dispatchEvent(new Event("catodo:open-settings"));
  window.setTimeout(() => {
    window.dispatchEvent(
      new CustomEvent("catodo:open-settings-tab", { detail: { tab: "fuentes" } })
    );
  }, 80);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function episodeLabel(video: { season?: number; episode?: number; title?: string }): string {
  if (video.season !== undefined && video.episode !== undefined) {
    return `T${String(video.season).padStart(2, "0")}E${String(video.episode).padStart(2, "0")}`;
  }
  return video.title || "Video";
}

function kindLabel(kind: FluxStream["kind"]): string {
  if (kind === "direct") return "HTTP";
  if (kind === "hls") return "HLS";
  if (kind === "torrent") return "P2P";
  return "N/D";
}

function audioLabel(track: FluxAudioTrack): string {
  const parts = [track.language ? track.language.toUpperCase() : "PISTA"];
  if (track.title) parts.push(track.title);
  if (track.channels) parts.push(`${track.channels} canales`);
  if (track.codec) parts.push(track.codec.toUpperCase());
  return parts.join(" · ");
}

function Player({
  state,
  onStop,
  onRetry,
  onAudio,
}: {
  state: FluxState;
  onStop: () => void;
  onRetry: () => void;
  onAudio: (index: number | null) => void;
}) {
  const [failed, setFailed] = useState(false);
  const [tracks, setTracks] = useState<FluxTracks | null>(null);
  const [subtitleSelection, setSubtitleSelection] = useState("off");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playback = state.playback;
  const { skin } = useMediaSkin();
  if (!playback) return null;
  const torrent = state.torrent;
  const speed = torrent?.stats.live?.download_speed?.mbps ?? 0;
  const peers = torrent?.stats.live?.snapshot?.peer_stats?.live ?? 0;
  const remux = Boolean(playback.remux);
  const [startAt, setStartAt] = useState(remux ? state.resume_seconds : 0);
  const mountedAt = useRef(Date.now());
  const lastSaved = useRef(0);

  useEffect(() => {
    let alive = true;
    api
      .fluxTracks(playback.handle)
      .then((result) => {
        if (alive) setTracks(result);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [playback.handle]);

  const subtitleOptions = [
    ...state.subtitles.map((subtitle, index) => ({
      key: `addon-${index}`,
      src: `/api/channels/flux/subtitles?track=${index}`,
      label: `${subtitle.label} · ${subtitle.addon_name}`,
      lang: subtitle.lang,
    })),
    ...(tracks?.subtitles ?? []).map((subtitle) => ({
      key: `embedded-${subtitle.index}`,
      src: `/api/channels/flux/embedded-subtitle?handle=${encodeURIComponent(
        playback.handle
      )}&index=${subtitle.index}`,
      label: [subtitle.language?.toUpperCase(), subtitle.title]
        .filter(Boolean)
        .join(" · ") || "Subtítulo",
      lang: subtitle.language || "und",
    })),
  ];

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const selected = subtitleSelection.startsWith("track-")
      ? Number(subtitleSelection.slice("track-".length))
      : -1;
    for (let index = 0; index < video.textTracks.length; index += 1) {
      video.textTracks[index].mode = index === selected ? "showing" : "disabled";
    }
  }, [subtitleSelection, subtitleOptions.length, playback.handle, startAt, state.selected_audio]);

  const saveProgress = (video: HTMLVideoElement, force = false) => {
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      return Promise.resolve();
    }
    const now = Date.now();
    if (!force && now - lastSaved.current < 5000) return Promise.resolve();
    lastSaved.current = now;
    const base = remux ? startAt : 0;
    return api
      .command("flux", "progress", {
        position: base + video.currentTime,
        duration: base + video.duration,
      })
      .catch(() => {});
  };

  const changeAudio = (value: string) => {
    const video = videoRef.current;
    const absolute = startAt + (video?.currentTime ?? 0);
    setStartAt(absolute);
    onAudio(value === "" ? null : Number(value));
  };

  return (
    <div className="flux-player">
      <div className="flux-player-top">
        <button type="button" className="flux-back" onClick={onStop}>
          <span aria-hidden>←</span> Volver
        </button>
        <div className="flux-player-titles">
          <span className="flux-eyebrow">FLUX · {playback.addon}</span>
          <h2>{playback.title}</h2>
        </div>
        <span className="flux-health ok" style={{ color: skin.accent }}>
          {kindLabel(playback.kind as FluxStream["kind"])}
        </span>
      </div>
      <video
        ref={videoRef}
        key={`${playback.handle}-${startAt}-${state.selected_audio ?? "orig"}`}
        className="flux-video"
        src={`/api/channels/flux/stream?handle=${encodeURIComponent(playback.handle)}&start=${startAt.toFixed(3)}`}
        style={{ borderRadius: skin.panel.radius }}
        controls
        autoPlay
        playsInline
        onLoadedMetadata={(event) => {
          if (remux) return;
          const video = event.currentTarget;
          const resume = state.resume_seconds;
          if (resume > 1 && Number.isFinite(video.duration) && resume < video.duration - 5) {
            video.currentTime = resume;
          }
        }}
        onSeeking={(event) => {
          if (!remux) return;
          const video = event.currentTarget;
          if (
            Date.now() - mountedAt.current > 1000 &&
            Math.abs(video.currentTime - startAt) > 1
          ) {
            mountedAt.current = Date.now();
            setStartAt(video.currentTime);
          }
        }}
        onTimeUpdate={(event) => saveProgress(event.currentTarget)}
        onPause={(event) => saveProgress(event.currentTarget, true)}
        onEnded={(event) => {
          saveProgress(event.currentTarget, true).finally(onStop);
        }}
        onError={() => setFailed(true)}
      >
        {subtitleOptions.map((subtitle) => (
          <track
            key={subtitle.key}
            kind="subtitles"
            src={subtitle.src}
            srcLang={subtitle.lang}
            label={subtitle.label}
          />
        ))}
      </video>
      {failed && (
        <div className="flux-player-error" role="alert">
          <span>No se pudo reproducir esta fuente.</span>
          <div>
            <button type="button" className="flux-button primary" onClick={onRetry}>
              Reintentar
            </button>
            <button type="button" className="flux-button" onClick={onStop}>
              Volver
            </button>
          </div>
        </div>
      )}
      <div className="flux-player-bottom">
        {torrent && (
          <span
            className="flux-torrent-stats"
            style={{ color: skin.accent, fontSize: UI.smallFont }}
          >
            P2P · {Math.round((torrent.progress ?? 0) * 100)}%
            {peers > 0 ? ` · ${peers} peers` : ""}
            {speed > 0 ? ` · ${speed.toFixed(1)} MB/s` : ""}
          </span>
        )}
        {(tracks?.audio.length ?? 0) > 0 && (
          <label>
            Audio
            <select
              value={state.selected_audio === null ? "" : String(state.selected_audio)}
              onChange={(event) => changeAudio(event.target.value)}
            >
              <option value="">Original</option>
              {tracks?.audio.map((track) => (
                <option key={track.index} value={track.index}>
                  {audioLabel(track)}
                </option>
              ))}
            </select>
          </label>
        )}
        {subtitleOptions.length > 0 && (
          <label>
            Subtítulos
            <select
              value={subtitleSelection}
              onChange={(event) => setSubtitleSelection(event.target.value)}
            >
              <option value="off">Apagados</option>
              {subtitleOptions.map((subtitle, index) => (
                <option key={subtitle.key} value={`track-${index}`}>
                  {subtitle.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}

function MagnetCard({
  value,
  onChange,
  onPlay,
  busy,
}: {
  value: string;
  onChange: (value: string) => void;
  onPlay: () => void;
  busy: boolean;
}) {
  return (
    <div className="flux-magnet-card">
      <div>
        <span className="flux-eyebrow">MAGNET MANUAL</span>
        <h3>Pegar un magnet</h3>
        <p>Reproducí un torrent sin pasar por un addon. Se elige el video más grande.</p>
      </div>
      <div className="flux-magnet-form">
        <input
          className="flux-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") onPlay();
          }}
          placeholder="magnet:?xt=urn:btih:…"
          aria-label="Magnet"
          disabled={busy}
        />
        <button type="button" className="flux-button" disabled={busy} onClick={onPlay}>
          {busy ? "Resolviendo…" : "Reproducir"}
        </button>
      </div>
    </div>
  );
}

function ItemCard({
  item,
  busy,
  onOpen,
}: {
  item: FluxCatalogItem;
  busy: boolean;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="flux-item" onClick={onOpen} disabled={busy}>
      <div className="flux-item-poster">
        {item.poster ? (
          <img src={item.poster} alt="" loading="lazy" />
        ) : (
          <span className="flux-item-placeholder">
            <Icon name="play" size={22} strokeWidth={1.8} color="currentColor" />
          </span>
        )}
      </div>
      <div className="flux-item-body">
        <span className="flux-item-addon">{item.addon_name}</span>
        <strong>{item.name}</strong>
        <span className="flux-item-meta">
          {item.type}
          {item.release_info ? ` · ${item.release_info}` : ""}
        </span>
      </div>
    </button>
  );
}

function MetaView({
  meta,
  state,
  busy,
  onBack,
  onVideo,
  onStream,
  onSubtitle,
}: {
  meta: FluxMeta;
  state: FluxState;
  busy: boolean;
  onBack: () => void;
  onVideo: (id: string) => void;
  onStream: (stream: FluxStream, index: number) => void;
  onSubtitle: (index: number) => void;
}) {
  const videos = meta.videos;
  return (
    <section className="flux-detail">
      <button type="button" className="flux-back" onClick={onBack}>
        <span aria-hidden>←</span> Volver
      </button>
      {state.error && (
        <div className="flux-error" role="alert">
          <Icon name="x" size={16} strokeWidth={2} color="currentColor" />
          {state.error}
        </div>
      )}
      <div
        className="flux-detail-hero"
        style={meta.background ? { backgroundImage: `url(${meta.background})` } : undefined}
      >
        <div className="flux-detail-shade" />
        <div className="flux-detail-poster">
          {meta.poster ? (
            <img src={meta.poster} alt="" />
          ) : (
            <span className="flux-item-placeholder">
              <Icon name="play" size={28} strokeWidth={1.8} color="currentColor" />
            </span>
          )}
        </div>
        <div className="flux-detail-copy">
          <span className="flux-eyebrow">{meta.addon_name}</span>
          <h2>{meta.name}</h2>
          <div className="flux-detail-meta">
            {meta.type}
            {meta.release_info ? ` · ${meta.release_info}` : ""}
          </div>
          {meta.description && <p>{meta.description}</p>}
        </div>
      </div>

      {videos.length > 0 && (
        <div className="flux-detail-section">
          <span className="flux-eyebrow">EPISODIOS</span>
          <div className="flux-video-grid">
            {videos.map((video) => (
              <button
                key={video.id}
                type="button"
                className={`flux-video-chip ${
                  state.selected_video === video.id ? "active" : ""
                }`}
                onClick={() => onVideo(video.id)}
                disabled={busy}
              >
                <span>{episodeLabel(video)}</span>
                {video.title && <small>{video.title}</small>}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flux-detail-section">
        <span className="flux-eyebrow">FUENTES</span>
        {state.loading === "streams" ? (
          <div className="flux-empty-line">Buscando fuentes…</div>
        ) : state.streams.length === 0 ? (
          <div className="flux-empty-line">
            No hay fuentes para este título. Probá otro addon o volvé atrás.
          </div>
        ) : (
          <div className="flux-stream-list">
            {state.streams.map((stream, index) => {
              const playable =
                stream.kind === "direct" ||
                stream.kind === "hls" ||
                stream.kind === "torrent";
              const label =
                stream.kind === "torrent" ? "Reproducir P2P" : playable ? "Reproducir" : "Próximamente";
              return (
                <div key={`${stream.addon_id}-${index}`} className="flux-stream-row">
                  <div className="flux-stream-copy">
                    <div className="flux-stream-title">
                      {stream.title || stream.name || "Fuente sin nombre"}
                    </div>
                    <div className="flux-stream-meta">
                      {stream.addon_name}
                      {stream.description ? ` · ${stream.description}` : ""}
                    </div>
                  </div>
                  <span className={`flux-kind ${stream.kind}`}>{kindLabel(stream.kind)}</span>
                  <button
                    type="button"
                    className="flux-button primary"
                    disabled={!playable || busy}
                    onClick={() => onStream(stream, index)}
                    title={playable ? "Reproducir" : "Fuente no soportada"}
                  >
                    {busy ? "Resolviendo…" : label}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {state.subtitles.length > 0 && (
        <div className="flux-detail-section">
          <span className="flux-eyebrow">SUBTÍTULOS</span>
          <div className="flux-subtitle-list">
            <button
              type="button"
              className={`flux-video-chip ${
                state.selected_subtitle === null ? "active" : ""
              }`}
              onClick={() => onSubtitle(-1)}
            >
              Apagados
            </button>
            {state.subtitles.map((subtitle, index) => (
              <button
                key={`${subtitle.url}-${index}`}
                type="button"
                className={`flux-video-chip ${
                  state.selected_subtitle === index ? "active" : ""
                }`}
                onClick={() => onSubtitle(index)}
              >
                {subtitle.label} <small>{subtitle.addon_name}</small>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export default function FluxChannel() {
  const { skin, skinId, setSkin } = useMediaSkin();
  const [state, setState] = useState<FluxState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [magnet, setMagnet] = useState("");

  const load = async () => {
    try {
      const next = await api.fluxState();
      setState(next);
      setError(next.error);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const refresh = () => load();
    window.addEventListener("catodo:flux_sources_changed", refresh);
    const onStats = (event: Event) => {
      const torrent = (
        event as CustomEvent<{ torrent: FluxState["torrent"] }>
      ).detail?.torrent;
      setState((previous) =>
        previous && previous.playback ? { ...previous, torrent } : previous
      );
    };
    window.addEventListener("catodo:flux_torrent_stats", onStats);
    const onPlayback = () => load();
    window.addEventListener("catodo:flux_playback_changed", onPlayback);
    return () => {
      window.removeEventListener("catodo:flux_sources_changed", refresh);
      window.removeEventListener("catodo:flux_torrent_stats", onStats);
      window.removeEventListener("catodo:flux_playback_changed", onPlayback);
    };
  }, []);

  const run = async (key: string, command: string, args: Record<string, unknown> = {}) => {
    setBusy(key);
    setError(null);
    try {
      await api.command("flux", command, args);
      await load();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  const search = () => {
    if (!query.trim()) return;
    run("search", "search", { query: query.trim() });
  };

  const openCatalog = (catalog: FluxCatalogRef) =>
    run(`catalog-${catalog.id}`, "open_catalog", {
      source_id: catalog.addon_id,
      type: catalog.type,
      id: catalog.id,
    });

  const openMeta = (item: FluxCatalogItem) =>
    run(`meta-${item.id}`, "open_meta", {
      source_id: item.addon_id,
      type: item.type,
      id: item.id,
    });

  const selectVideo = (id: string) => {
    if (!state?.meta) return;
    run(`video-${id}`, "select_video", {
      source_id: state.meta.addon_id,
      type: state.meta.type,
      id,
    });
  };

  const selectStream = (stream: FluxStream, index: number) => {
    if (
      stream.kind !== "direct" &&
      stream.kind !== "hls" &&
      stream.kind !== "torrent"
    ) {
      setError("Fuente no soportada.");
      return;
    }
    run(`stream-${index}`, "select_stream", { index });
  };

  const playMagnet = () => {
    if (!magnet.trim()) {
      setError("Pegá un magnet.");
      return;
    }
    run("magnet", "play_magnet", { magnet: magnet.trim() });
  };

  const selectSubtitle = (index: number) =>
    run(`subtitle-${index}`, "select_subtitle", { index });

  if (state?.stage === "playing" && state.playback) {
    return (
      <Player
        key={state.playback.handle}
        state={state}
        onStop={() => run("stop", "stop")}
        onRetry={() => run("retry", "retry")}
        onAudio={(index) => run(`audio-${index ?? "orig"}`, "select_audio", { index })}
      />
    );
  }

  const sources = state?.sources ?? [];
  const catalogs = state?.catalogs ?? [];
  const meta = state?.meta ?? null;
  const items = state?.items ?? [];
  const stage = state?.stage ?? "home";

  return (
    <div
      className="flux-root"
      style={
        {
          "--accent": skin.accent,
          "--surface": skin.panel.background,
          "--radius-lg": skin.panel.radius,
        } as CSSProperties
      }
    >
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
        <div className="flux-header-right">
          <label className="flux-skin">
            <span>SKIN</span>
            <select value={skinId} onChange={(event) => setSkin(event.target.value)}>
              {MEDIA_SKINS.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flux-counter">
            {loading
              ? "CARGANDO"
              : `${sources.length} ${sources.length === 1 ? "FUENTE" : "FUENTES"}`}
          </div>
        </div>
      </header>

      <main className="flux-main">
        {meta ? (
          <MetaView
            meta={meta}
            state={state!}
            busy={busy !== null}
            onBack={() => run("back", "back")}
            onVideo={selectVideo}
            onStream={selectStream}
            onSubtitle={selectSubtitle}
          />
        ) : stage === "catalog" || stage === "search" ? (
          <section className="flux-section">
            <div className="flux-section-head">
              <button type="button" className="flux-back" onClick={() => run("back", "back")}>
                <span aria-hidden>←</span> Volver
              </button>
              <span className="flux-eyebrow">
                {stage === "search"
                  ? `RESULTADOS · ${state?.query ?? ""}`
                  : state?.selected_catalog
                    ? `${state.selected_catalog.addon_name} · ${state.selected_catalog.name}`
                    : "CATÁLOGO"}
              </span>
            </div>
            {state?.loading === "search" || state?.loading === "catalog" ? (
              <div className="flux-empty-line">Cargando…</div>
            ) : items.length === 0 ? (
              <div className="flux-empty-line">Sin resultados.</div>
            ) : (
              <div className="flux-item-grid">
                {items.map((item) => (
                  <ItemCard
                    key={`${item.addon_id}-${item.id}`}
                    item={item}
                    busy={busy !== null}
                    onOpen={() => openMeta(item)}
                  />
                ))}
              </div>
            )}
          </section>
        ) : (
          <>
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

            <form
              className="flux-search"
              onSubmit={(event) => {
                event.preventDefault();
                search();
              }}
            >
              <Icon name="play" size={16} strokeWidth={1.8} color="currentColor" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar en todas las fuentes…"
                aria-label="Buscar en Flux"
              />
              <button type="submit" className="flux-button" disabled={busy !== null}>
                {busy === "search" ? "Buscando…" : "Buscar"}
              </button>
            </form>

            {error && (
              <div className="flux-error" role="alert">
                <Icon name="x" size={16} strokeWidth={2} color="currentColor" />
                {error}
              </div>
            )}

            {sources.length > 0 && catalogs.length > 0 && (
              <section className="flux-section">
                <div className="flux-section-head">
                  <span className="flux-eyebrow">CATÁLOGOS</span>
                  <button type="button" className="flux-link" onClick={openFuentes}>
                    Fuentes
                  </button>
                </div>
                <div className="flux-catalog-grid">
                  {catalogs.map((catalog) => (
                    <button
                      key={`${catalog.addon_id}-${catalog.type}-${catalog.id}`}
                      type="button"
                      className="flux-catalog"
                      onClick={() => openCatalog(catalog)}
                      disabled={busy !== null}
                    >
                      <span className="flux-eyebrow">{catalog.addon_name}</span>
                      <strong>{catalog.name}</strong>
                      <span className="flux-catalog-type">{catalog.type}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {sources.length > 0 && (
              <section className="flux-section">
                <MagnetCard
                  value={magnet}
                  onChange={setMagnet}
                  onPlay={playMagnet}
                  busy={busy === "magnet"}
                />
              </section>
            )}

            {sources.length > 0 && catalogs.length === 0 && (
              <div className="flux-empty-line">
                Las fuentes no declaran catálogos. Probá una búsqueda o agregá otra fuente.
              </div>
            )}

            {sources.length === 0 && (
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
                    <p>Directo por HTTP o en streaming P2P con el motor BitTorrent integrado.</p>
                  </article>
                </div>
                <MagnetCard
                  value={magnet}
                  onChange={setMagnet}
                  onPlay={playMagnet}
                  busy={busy === "magnet"}
                />
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
