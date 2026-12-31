// Settings → Sound. The sound is Spotify's: crossfade here is Spotify's own setting, its equalizer
// and quality are in Spotify's settings. (Lull's equalizer only shapes audio Lull plays itself,
// which it doesn't here.)
import { Button, Card, Row, Slider, Toggle } from '@lull/components/settings/controls';
import { CROSSFADE_MAX, useCrossfade } from '../crossfade';
import { showSpotify } from '../host';
import { updateSp, useSp } from '../spSettings';

export default function SoundSection() {
  const [fade, setFade] = useCrossfade();
  const { smoothFade } = useSp();
  return (
    <Card title="Sound" icon="🎚️" keywords="equalizer eq crossfade quality volume normalize">
      {fade !== null && (
        <Row label="Crossfade" hint="The end of a song fades into the start of the next one. Slide to 0 to turn it off." keywords="fade transition blend mix gapless seconds">
          <Slider label="Crossfade" value={fade} min={0} max={CROSSFADE_MAX} step={1} format={(v) => (v <= 0 ? 'Off' : `${Math.round(v)} s`)} onChange={setFade} />
        </Row>
      )}
      {!!fade && (
        <Row label="Smooth endings" hint="Each fade starts where the song winds down, up to the length above. Off: always the full length." keywords="crossfade fade smooth automatic length ending">
          <Toggle label="Smooth endings" checked={smoothFade} onChange={(v) => updateSp({ smoothFade: v })} />
        </Row>
      )}
      <Row label="More sound settings" hint="Equalizer, audio quality and volume levelling are set in Spotify’s settings.">
        <Button onClick={() => showSpotify('/preferences')}>Open</Button>
      </Row>
    </Card>
  );
}
