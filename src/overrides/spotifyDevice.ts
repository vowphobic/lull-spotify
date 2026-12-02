// Replaces Lull's src/audio/spotifyDevice.ts. In Lull that file starts its own Spotify player
// (the Web Playback SDK). Inside Spotify, Spotify itself is the player, so this is an inert
// stand-in with the same shape (src/player.ts drives Spotify directly).
export type SpotifyDeviceError = 'no_api' | 'no_scope' | 'premium' | 'unsupported' | 'auth' | 'timeout' | 'error';
export interface SdkState {
  paused: boolean;
  position: number;
  duration: number;
  timestamp?: number;
  track_window?: { current_track?: { id?: string | null; uri: string; name: string; duration_ms?: number; artists?: { name: string }[]; album?: { name?: string; images?: { url: string; width?: number | null }[] } } | null };
}

class InertDevice {
  lastError: SpotifyDeviceError | null = 'no_api';
  get id(): string | null { return null; }
  ensure(): Promise<string | null> { return Promise.resolve(null); }
  setVolume(_v: number) { /* Spotify's own volume is used */ }
  async state(): Promise<SdkState | null> { return null; }
  async pause() {}
  async resume() {}
  async seek(_ms: number) {}
  async next() {}
  async previous() {}
}

export const spotifyDevice = new InertDevice();
