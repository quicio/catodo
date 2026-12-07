import type { ChannelInfo } from "./api/client";

/** Colores de canal compartidos por Home y Ajustes. */
const CHANNEL_COLORS: Record<string, string> = {
  spotify: "var(--ch-spotify)",
  youtube: "var(--ch-youtube)",
  anime: "var(--ch-anime)",
  tv: "var(--ch-tv)",
  crunchyroll: "var(--ch-crunchyroll)",
  arcade: "var(--ch-arcade)",
  iptv: "var(--ch-iptv)",
  flux: "var(--ch-flux)",
  "screen-cast": "var(--ch-screen)",
  screen: "var(--ch-screen)",
};

export function channelColor(
  channel: Pick<ChannelInfo, "id" | "color"> | null | undefined,
): string {
  if (!channel) return "var(--accent)";
  return channel.color || CHANNEL_COLORS[channel.id] || "var(--text)";
}
