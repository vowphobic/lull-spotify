// Runs before any of Lull's own files: Lull's stores read window.lull as soon as they load,
// and Spotify's scripts (which load after this bundle) must find the keyboard guard in place.
import { mountHost } from './host';
import { installShim } from './shim';
import { startAdblock } from './adblock';

mountHost();
startAdblock();
installShim();
// Spotify remembers what was playing; Lull's own "last session" would only bring back an old song
try { localStorage.removeItem('lull.session.v1'); } catch { /* ignore */ }
