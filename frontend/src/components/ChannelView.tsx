import type { AppState, ChannelInfo } from "../api/client";
import Spotify from "../channels/Spotify";
import MediaChannel from "../channels/MediaChannel";
import ScreenCastView from "../channels/ScreenCastView";
import ArcadeLauncher from "../channels/ArcadeLauncher";
import IptvChannel from "../channels/IptvChannel";
import FluxChannel from "../channels/FluxChannel";

const REGISTRY: Record<string, React.FC<{ volume: number; state: AppState }>> = {
  spotify: Spotify,
};

export default function ChannelView({
  current,
  volume,
  state,
  onHome,
}: {
  current: ChannelInfo | null;
  volume: number;
  state: AppState;
  onHome?: () => void;
}) {
  if (!current) {
    return (
      <div className="channel-view placeholder">
        <h1>Cátodo</h1>
        <p>Press 1&ndash;4 to switch channels.</p>
      </div>
    );
  }
  if (current.type === "app") {
    return (
      <div className="channel-view">
        <MediaChannel channelId={current.id} volume={volume} onHome={onHome} />
      </div>
    );
  }
  if (current.type === "cast") {
    return (
      <div className="channel-view">
        <ScreenCastView />
      </div>
    );
  }
  if (current.type === "iptv") {
    return (
      <div className="channel-view">
        <IptvChannel />
      </div>
    );
  }
  if (current.type === "flux") {
    return (
      <div className="channel-view">
        <FluxChannel />
      </div>
    );
  }
  if (current.type === "launcher") {
    return (
      <div className="channel-view">
        <ArcadeLauncher state={state} />
      </div>
    );
  }
  const View = REGISTRY[current.id];
  if (!View) {
    return (
      <div className="channel-view placeholder">
        <h1>{current.name}</h1>
        <p>No view registered.</p>
      </div>
    );
  }
  return (
    <div className="channel-view">
      <View volume={volume} state={state} />
    </div>
  );
}
