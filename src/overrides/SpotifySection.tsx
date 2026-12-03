// Settings → Spotify (takes the place of Lull's Connections page: inside Spotify there is nothing
// to connect). Your account, Spotify's own settings and normal look, and how to take Lull off.
import { useEffect, useState } from 'react';
import type { SpotifyStatus } from '@lull/types';
import { Button, Card, Row } from '@lull/components/settings/controls';
import { showSpotify } from '../host';
import { lookKey } from '../os';

// still used by Lull's playlist import dialog and welcome screen (neither shows inside Spotify)
export { AppleMusicLogo, useAppleConnect } from '@lull/components/settings/AccountsSection';

export default function SpotifySection() {
  const [status, setStatus] = useState<SpotifyStatus | null>(null);
  useEffect(() => {
    let alive = true;
    window.lull.spotify.status().then((s) => { if (alive) setStatus(s); }).catch(() => {});
    const off = window.lull.spotify.onStatus((s) => setStatus(s));
    return () => { alive = false; off(); };
  }, []);
  const user = status?.user;
  const product = (user?.product || '').toLowerCase();

  return (
    <>
      <Card title="Your Spotify" icon="🎧" keywords="account premium login spotify">
        <Row label={user?.name || 'Signed in'} hint={product ? `Spotify ${product.charAt(0).toUpperCase()}${product.slice(1)}` : 'Your songs, playlists and history are your Spotify ones.'}>
          {user?.image ? <img src={user.image} alt="" width={38} height={38} style={{ borderRadius: '50%', objectFit: 'cover' }} /> : null}
        </Row>
        <Row label="What Lull changes" hint="Only the look. Everything you play, like or add to a playlist happens in your Spotify account, the same as in Spotify’s normal look." />
      </Card>

      <Card title="Spotify’s own settings" icon="⚙️" keywords="audio quality crossfade normalize equalizer devices offline account log out">
        <Row label="Spotify settings" hint="Audio quality, crossfade, equalizer, devices, logging out…">
          <Button onClick={() => showSpotify('/preferences')}>Open</Button>
        </Row>
        <Row label="Spotify’s normal look" hint={`Switch back any time with the “Back to Lull” button, or ${lookKey}.`}>
          <Button onClick={() => showSpotify()}>Show</Button>
        </Row>
      </Card>

      <Card title="Taking Lull off" icon="🧹" keywords="remove uninstall restore">
        <Row stack label="Back to plain Spotify" hint={<>Run <code>lull restore</code> in PowerShell (or <code>lull uninstall</code> to remove it fully). Spotify updates also remove Lull; run <code>lull apply</code> to bring it back.</>} />
      </Card>
    </>
  );
}
