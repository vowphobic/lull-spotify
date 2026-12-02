// Settings → Sound. The sound is Spotify's: its equalizer, quality and crossfade live in Spotify's
// own settings. (Lull's equalizer only shapes audio Lull plays itself, which it doesn't here.)
import { Button, Card, Row } from '@lull/components/settings/controls';
import { showSpotify } from '../host';

export default function SoundSection() {
  return (
    <Card title="Sound" icon="🎚️" keywords="equalizer eq crossfade quality volume normalize">
      <Row label="Spotify plays the music" hint="Equalizer, audio quality, crossfade and volume levelling are set in Spotify’s settings.">
        <Button onClick={() => showSpotify('/preferences')}>Open</Button>
      </Row>
    </Card>
  );
}
