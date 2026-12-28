export interface RadioTrack {
  videoId: string;
  title: string;
  artist: string;
  durationSec: number;
}

export const BOLLYWOOD_TOP_PLAYLIST: RadioTrack[] = [
  { videoId: 'BddP6PYo2gs', title: 'Kesariya', artist: 'Arijit Singh · Brahmastra', durationSec: 268 },
  { videoId: 'K_7To_y9N90', title: 'Apna Bana Le', artist: 'Arijit Singh · Bhediya', durationSec: 261 },
  { videoId: 'VOLKJJvfAbg', title: 'Tum Hi Ho', artist: 'Arijit Singh · Aashiqui 2', durationSec: 262 },
  { videoId: 'hexFqeN6_yU', title: 'Chaleya', artist: 'Arijit Singh, Shilpa Rao · Jawan', durationSec: 200 },
  { videoId: 'g6fnFALEseI', title: 'Raataan Lambiyan', artist: 'Jubin Nautiyal, Asees Kaur · Shershaah', durationSec: 230 },
  { videoId: 'sK7riqg2mr4', title: 'Agar Tum Saath Ho', artist: 'Alka Yagnik, Arijit Singh · Tamasha', durationSec: 341 },
  { videoId: 'abiL84EAWSY', title: 'Tera Ban Jaunga', artist: 'Akhil Sachdeva, Tulsi Kumar · Kabir Singh', durationSec: 236 },
  { videoId: 'VNs_cCtdbPc', title: 'Shayad', artist: 'Arijit Singh · Love Aaj Kal', durationSec: 247 },
  { videoId: 'k4yXQkG2s1E', title: 'Kala Chashma', artist: 'Badshah, Neha Kakkar · Baar Baar Dekho', durationSec: 187 },
  { videoId: 'xWi8nTIjHGA', title: 'Tujhe Kitna Chahne Lage', artist: 'Arijit Singh · Kabir Singh', durationSec: 284 },
  { videoId: 'Umqb9KENgmk', title: 'Tum Se Hi', artist: 'Mohit Chauhan · Jab We Met', durationSec: 321 },
  { videoId: 'e_vl5aFXB4Q', title: 'Heeriye', artist: 'Jasleen Royal, Arijit Singh', durationSec: 194 },
  { videoId: '1qmPNot9NMs', title: 'Maan Meri Jaan', artist: 'King', durationSec: 194 },
  { videoId: 'kJQP7kiw5Fk', title: 'Pasoori', artist: 'Ali Sethi, Shae Gill', durationSec: 224 },
  { videoId: 'w5jG2nL2z60', title: 'O Maahi', artist: 'Arijit Singh · Dunki', durationSec: 233 },
  { videoId: 'fWQpb6T89d4', title: 'Sajni', artist: 'Arijit Singh · Laapataa Ladies', durationSec: 170 },
];

export function buildShuffledRadioQueue(tracks: RadioTrack[] = BOLLYWOOD_TOP_PLAYLIST): RadioTrack[] {
  const copy = [...tracks];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
