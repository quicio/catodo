const BASE = "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { ...(init?.headers as Record<string, string> | undefined) };
  if (init?.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      // Sin body JSON: conservar el status.
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export interface ChannelInfo {
  id: string;
  name: string;
  icon: string;
  type: string;
  color?: string;
  order?: number;
  search_url?: string;
}

export interface AppState {
  current_channel_id: string | null;
  playing: boolean;
  volume: number;
  available_channels: ChannelInfo[];
  history: string[];
  uptime_seconds: number;
  spotify?: {
    title?: string;
    artist?: string;
    album?: string;
    art_url?: string;
    status?: string;
    position?: number;
  };
  arcade?: {
    playing: boolean;
    game?: unknown;
    error?: string;
    boxart_revision?: number;
  };
}

export interface RuntimeConfig {
  [key: string]: unknown;
  theme?: string;
  themes?: ThemeInfo[];
  theme_crt_enabled?: boolean;
  theme_overrides?: ThemeOverridesInput;
  home_layout_id?: string;
}

export interface ThemeOverridesInput {
  font?: string;
  radius?: string;
  density?: string;
  iconPack?: string;
  channelIcons?: string;
  crt?: boolean;
  glow?: boolean;
}

export interface ThemeInfo {
  id: string;
  name: string;
  colorScheme: "dark" | "light";
  colors: Record<string, string>;
  typography: { display: string; mono: string };
  shape: string;
  density: string;
  effects: { crt: boolean; glow: boolean };
  icons: string;
  channelIcons?: string;
}

export interface ModePreset {
  id: string;
  name: string;
  payload: Record<string, unknown>;
}

export interface PairDevice {
  id: string;
  name: string;
  created?: number;
  expires?: number | null;
}

export interface LibraryInfo {
  id: string;
  name: string;
  path: string;
  kind: "series" | "movies" | "collections";
  icon?: string;
  color?: string | null;
  order?: number;
}

export interface WallpaperItem {
  id: string;
  file: string;
  url: string;
  thumb: string;
  category: string;
  source: "wallhaven" | "local" | string;
  added_at: number;
}

export interface WallpaperCategory {
  id: string;
  label: string;
  count: number;
  downloadable: boolean;
}

export interface WallpaperMix {
  id: string;
  name: string;
  categories: string[];
}

export interface WallpaperSettings {
  active_mix: string;
  mixes: WallpaperMix[];
  rotation_seconds: number;
}

export type WallpaperRating = "up" | "down" | "none";

export interface WallpaperLibrary {
  wallpapers: WallpaperItem[];
  categories: WallpaperCategory[];
  ratings: Record<string, WallpaperRating>;
  settings: WallpaperSettings;
  total: number;
}

export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  type: string;
  bundled: boolean;
  installed: boolean;
  enabled: boolean;
  origin: string;
  valid?: boolean;
  drm?: boolean;
  url?: string;
  user_agent?: string;
  partition?: string;
  order?: number | null;
  config_key?: string;
  available_version?: string;
  installed_version?: string;
}

export interface FluxSourceHealth {
  ok: boolean;
  checked_at?: number | null;
  latency_ms?: number | null;
  detail?: string | null;
}

export interface FluxResource {
  name: string;
  types: string[];
  id_prefixes: string[];
}

export interface FluxManifest {
  id: string;
  name: string;
  version?: string | null;
  description?: string | null;
  logo?: string | null;
  types: string[];
  resources: FluxResource[];
  catalogs: unknown[];
  id_prefixes: string[];
  behavior_hints: unknown;
}

export interface FluxSource {
  id: string;
  url: string;
  base_url: string;
  manifest: FluxManifest;
  enabled: boolean;
  order: number;
  health: FluxSourceHealth;
  added_at: number;
}

export interface FluxSourcesResponse {
  sources: FluxSource[];
}

export interface FluxCatalogRef {
  addon_id: string;
  addon_name: string;
  type: string;
  id: string;
  name: string;
  extras: string[];
}

export interface FluxCatalogItem {
  addon_id: string;
  addon_name: string;
  catalog_id: string;
  type: string;
  id: string;
  name: string;
  poster?: string;
  background?: string;
  description?: string;
  release_info?: string;
}

export interface FluxVideo {
  id: string;
  title?: string;
  season?: number;
  episode?: number;
  thumbnail?: string;
  overview?: string;
  released?: string;
}

export interface FluxMeta {
  addon_id: string;
  addon_name: string;
  type: string;
  id: string;
  name: string;
  poster?: string;
  background?: string;
  description?: string;
  release_info?: string;
  videos: FluxVideo[];
}

export interface FluxStream {
  addon_id: string;
  addon_name: string;
  name?: string;
  title?: string;
  description?: string;
  url?: string;
  info_hash?: string;
  file_idx?: number;
  sources: string[];
  headers: [string, string][];
  behavior_hints: unknown;
  kind: "direct" | "hls" | "torrent" | "unsupported";
}

export interface FluxSubtitle {
  addon_id: string;
  addon_name: string;
  id: string;
  url: string;
  lang: string;
  label: string;
}

export interface FluxPlayback {
  handle: string;
  title: string;
  addon: string;
  kind: string;
  remux: boolean;
}

export interface FluxTorrentState {
  info_hash: string;
  file_id: number;
  file_name: string;
  file_len: number;
  title: string;
  progress: number;
  stats: {
    total_bytes?: number;
    progress_bytes?: number;
    uploaded_bytes?: number;
    live?: {
      download_speed?: { mbps?: number };
      upload_speed?: { mbps?: number };
      snapshot?: {
        peer_stats?: {
          live?: number;
          connecting?: number;
          queued?: number;
        };
      };
    } | null;
  };
}

export interface FluxAudioTrack {
  index: number;
  codec?: string;
  language?: string;
  title?: string;
  channels?: number;
  default: boolean;
}

export interface FluxSubtitleTrack {
  index: number;
  codec?: string;
  language?: string;
  title?: string;
  forced: boolean;
  default: boolean;
}

export interface FluxTracks {
  duration?: number;
  audio: FluxAudioTrack[];
  subtitles: FluxSubtitleTrack[];
}

export interface FluxHomeSettings {
  catalog_keys: string[];
  item_count: number;
}

export interface FluxHomeRow {
  catalog: FluxCatalogRef;
  items: FluxCatalogItem[];
}

export interface FluxHistoryEntry {
  addon_id: string;
  addon_name: string;
  kind: string;
  id: string;
  video_id: string;
  season?: number;
  episode?: number;
  episode_title?: string;
  name: string;
  poster?: string;
  background?: string;
  release_info?: string;
  position: number;
  duration: number;
  watched: boolean;
  updated_at: number;
}

export interface FluxState {
  id: string;
  name: string;
  available: boolean;
  open: boolean;
  sources: FluxSource[];
  source_count: number;
  enabled_sources: number;
  catalogs: FluxCatalogRef[];
  home_settings: FluxHomeSettings;
  home_rows: FluxHomeRow[];
  home_loading: boolean;
  history: FluxHistoryEntry[];
  stage: "home" | "catalog" | "search" | "meta" | "playing" | string;
  query: string;
  items: FluxCatalogItem[];
  catalog_has_more: boolean;
  selected_catalog: FluxCatalogRef | null;
  meta: FluxMeta | null;
  selected_video: string | null;
  streams: FluxStream[];
  subtitles: FluxSubtitle[];
  selected_subtitle: number | null;
  selected_audio: number | null;
  resume_seconds: number;
  playback: FluxPlayback | null;
  loading: string | null;
  error: string | null;
  torrent: FluxTorrentState | null;
  cache?: FluxCacheState;
}

export interface FluxCacheState {
  dir?: string;
  used_bytes: number;
  max_bytes: number;
  used_gb: number;
  max_gb: number;
  active_info_hash?: string | null;
  last_evicted?: string | null;
}

export interface IptvEntry {
  id: string;
  name: string;
  logo?: string;
  available?: boolean;
  error?: string | null;
}

export interface IptvGroup {
  name: string;
  channels: IptvEntry[];
}

export interface IptvHealth {
  checking: boolean;
  checked: number;
  total: number;
  available: number;
  unavailable: number;
  checked_at?: number | null;
}

export interface IptvState {
  id: string;
  configured: boolean;
  groups: IptvGroup[];
  current: IptvEntry | null;
  count: number;
  error?: string | null;
  health?: IptvHealth;
}

export interface SpotifyStatus {
  id: string;
  name: string;
  enabled: boolean;
  available: boolean;
  reason: string;
  detail: string;
  registered: boolean;
  running: boolean;
}

export interface IptvPlaylistResult {
  ok: boolean;
  source: string;
  count: number;
  groups: number;
  bytes: number;
}

export interface ArcadeEmulator {
  system: string;
  name: string;
  program: string;
  installed: boolean;
  version: string | null;
  latest: string | null;
  update_available: boolean;
  download_url: string;
}

export const api = {
  health: () => request<{ status: string }>("/api/health"),
  version: () => request<{ version: string }>("/api/version"),
  devices: () => request<{ devices: PairDevice[] }>("/api/pair/devices"),
  revokeDevice: (id: string) =>
    request<{ ok: boolean }>(`/api/pair/devices/${id}`, { method: "DELETE" }),
  channels: () => request<ChannelInfo[]>("/api/channels"),
  spotifyStatus: () => request<SpotifyStatus>("/api/spotify"),
  libraries: () => request<LibraryInfo[]>("/api/libraries"),
  addLibrary: (body: {
    name: string;
    path: string;
    kind: "series" | "movies" | "collections";
    icon?: string;
    color?: string | null;
    order?: number;
  }) =>
    request<{ ok: boolean; id: string }>("/api/libraries", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateLibrary: (
    id: string,
    body: Partial<{
      name: string;
      path: string;
      kind: "series" | "movies" | "collections";
      icon: string;
      color: string | null;
      order: number;
    }>
  ) =>
    request<{ ok: boolean; id: string }>(`/api/libraries/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  removeLibrary: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/libraries/${id}`, {
      method: "DELETE",
    }),
  plugins: () => request<PluginInfo[]>("/api/plugins"),
  catalog: () => request<PluginInfo[]>("/api/plugins/catalog"),
  installPlugin: (id: string) =>
    request<PluginInfo>("/api/plugins/install", {
      method: "POST",
      body: JSON.stringify({ id }),
    }),
  uninstallPlugin: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/plugins/${id}`, { method: "DELETE" }),
  setPluginEnabled: (id: string, enabled: boolean) =>
    request<{ ok: boolean; id: string }>(
      `/api/plugins/${id}/${enabled ? "enable" : "disable"}`,
      { method: "POST" }
    ),
  wallpaperLibrary: () => request<WallpaperLibrary>("/api/wallpapers/library"),
  saveWallpaperSettings: (settings: WallpaperSettings) =>
    request<WallpaperSettings>("/api/wallpapers/settings", {
      method: "PUT",
      body: JSON.stringify(settings),
    }),
  rateWallpaper: (id: string, rating: WallpaperRating) =>
    request<{ id: string; rating: WallpaperRating }>("/api/wallpapers/ratings", {
      method: "POST",
      body: JSON.stringify({ id, rating }),
    }),
  fetchWallpapers: (categories: string[], n: number) =>
    request<{ accepted: boolean; in_progress: boolean }>(
      `/api/wallpapers/fetch?n=${n}&categories=${encodeURIComponent(categories.join(","))}`,
      { method: "POST" }
    ),
  importWallpapers: (path: string) =>
    request<{ ok: boolean; imported: number; skipped: number; scanned: number }>(
      "/api/wallpapers/import",
      { method: "POST", body: JSON.stringify({ path }) }
    ),
  deleteWallpaper: (file: string) =>
    request<{ ok: boolean; file: string }>(
      `/api/wallpapers/files/${encodeURIComponent(file)}`,
      { method: "DELETE" }
    ),
  setPluginOrder: (id: string, order: number | null) =>
    request<{ ok: boolean; id: string; order: number | null }>(
      `/api/plugins/${id}/order`,
      { method: "POST", body: JSON.stringify({ order }) }
    ),
  fluxHome: () =>
    request<{ settings: FluxHomeSettings; catalogs: FluxCatalogRef[] }>(
      "/api/flux/home"
    ),
  saveFluxHome: (settings: FluxHomeSettings) =>
    request<{
      ok: boolean;
      settings: FluxHomeSettings;
      catalogs: FluxCatalogRef[];
    }>("/api/flux/home", {
      method: "PUT",
      body: JSON.stringify(settings),
    }),
  fluxSources: () => request<FluxSourcesResponse>("/api/flux/sources"),
  fluxState: () => request<FluxState>("/api/channels/flux/state"),
  fluxTracks: (handle: string) =>
    request<FluxTracks>(
      `/api/channels/flux/tracks?handle=${encodeURIComponent(handle)}`
    ),
  addFluxSource: (url: string) =>
    request<FluxSourcesResponse & { ok: boolean; source: FluxSource }>(
      "/api/flux/sources",
      { method: "POST", body: JSON.stringify({ url }) }
    ),
  updateFluxSource: (
    id: string,
    patch: { enabled?: boolean; order?: number }
  ) =>
    request<FluxSourcesResponse & { ok: boolean; source: FluxSource }>(
      `/api/flux/sources/${id}`,
      { method: "PATCH", body: JSON.stringify(patch) }
    ),
  removeFluxSource: (id: string) =>
    request<FluxSourcesResponse & { ok: boolean }>(`/api/flux/sources/${id}`, {
      method: "DELETE",
    }),
  testFluxSource: (id: string) =>
    request<
      FluxSourcesResponse & { ok: boolean; health: FluxSourceHealth }
    >(`/api/flux/sources/${id}/test`, { method: "POST" }),
  playFluxTorrent: async (file: Blob) => {
    const response = await fetch("/api/flux/torrent", {
      method: "POST",
      headers: { "content-type": "application/x-bittorrent" },
      body: file,
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new Error(payload?.detail || `No se pudo abrir el .torrent (${response.status})`);
    }
    return (await response.json()) as { ok: boolean };
  },
  state: () => request<AppState>("/api/state"),
  config: () => request<RuntimeConfig>("/api/config"),
  setConfig: (patch: Record<string, unknown>) =>
    request<RuntimeConfig>("/api/config", {
      method: "POST",
      body: JSON.stringify(patch),
    }),
  iptvState: () => request<IptvState>("/api/channels/iptv/state"),
  uploadIptvPlaylist: (content: string) =>
    request<IptvPlaylistResult>("/api/iptv/playlist", {
      method: "POST",
      headers: { "Content-Type": "audio/x-mpegurl" },
      body: content,
    }),
  clearIptvPlaylist: () =>
    request<{ ok: boolean }>("/api/iptv/playlist", { method: "DELETE" }),
  open: (id: string) =>
    request<{ ok: boolean; current: string }>(`/api/channels/${id}/open`, {
      method: "POST",
    }),
  next: () =>
    request<{ ok: boolean; current: string }>(`/api/channels/next`, {
      method: "POST",
    }),
  previous: () =>
    request<{ ok: boolean; current: string }>(`/api/channels/previous`, {
      method: "POST",
    }),
  command: (id: string, command: string, extra?: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/channels/${id}/command`, {
      method: "POST",
      body: JSON.stringify({ command, ...extra }),
    }),
  emulators: (id: string) =>
    request<ArcadeEmulator[]>(`/api/channels/${id}/emulators`),
  volume: (level: number | "+" | "-") =>
    request<{ ok: boolean; volume: number }>(
      `/api/volume?level=${encodeURIComponent(String(level))}`,
      { method: "POST" }
    ),
  activity: () => request<{ ok: boolean }>("/api/activity", { method: "POST" }),
  // --- Mode presets ---
  modes: () => request<{ presets: ModePreset[] }>("/api/modes"),
  createMode: (name: string, payload: Record<string, unknown>) =>
    request<ModePreset>("/api/modes", {
      method: "POST",
      body: JSON.stringify({ name, payload }),
    }),
  updateMode: (
    id: string,
    patch: { name?: string; payload?: Record<string, unknown> }
  ) =>
    request<ModePreset>(`/api/modes/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteMode: (id: string) =>
    request<{ deleted: string }>(`/api/modes/${id}`, { method: "DELETE" }),
  applyMode: (id: string) =>
    request<{ ok: boolean; preset_id: string; config: RuntimeConfig }>(
      `/api/modes/${id}/apply`,
      { method: "POST" }
    ),
};
