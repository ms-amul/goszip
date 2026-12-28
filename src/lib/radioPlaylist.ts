export type RadioMood = 'all' | 'romantic' | 'party' | 'chill' | 'sad';
export type RadioLanguage = 'all' | 'hindi' | 'punjabi' | 'telugu' | 'english';

export interface RadioTrack {
  videoId: string;
  title: string;
  artist: string;
  durationSec: number;
  mood: Exclude<RadioMood, 'all'>;
  language: Exclude<RadioLanguage, 'all'>;
  streamUrl?: string;
}

export const RADIO_MOOD_OPTIONS: Array<{ value: RadioMood; label: string }> = [
  { value: 'all', label: 'All Moods' },
  { value: 'romantic', label: 'Romantic' },
  { value: 'party', label: 'Party & Dance' },
  { value: 'chill', label: 'Chill & Lo-Fi' },
  { value: 'sad', label: 'Soulful & Sad' },
];

export const RADIO_LANGUAGE_OPTIONS: Array<{ value: RadioLanguage; label: string }> = [
  { value: 'all', label: 'All Languages' },
  { value: 'hindi', label: 'Hindi / Bollywood' },
  { value: 'punjabi', label: 'Punjabi' },
  { value: 'telugu', label: 'Telugu' },
  { value: 'english', label: 'English / Lo-Fi' },
];

export const LIVE_AUDIO_STATIONS: RadioTrack[] = [
  {
    videoId: 'BddP6PYo2gs',
    title: 'Bollywood Hits FM',
    artist: 'Live Hindi · 24/7 Stream',
    durationSec: 0,
    mood: 'romantic',
    language: 'hindi',
    streamUrl: 'https://server.mixify.in/listen/new_hits/radio.mp3',
  },
  {
    videoId: 'jfKfPfyJRdk',
    title: 'Chill Ambient Radio',
    artist: 'SomaFM · Lo-Fi & Beats',
    durationSec: 0,
    mood: 'chill',
    language: 'english',
    streamUrl: 'https://ice1.somafm.com/groovesalad-128-mp3',
  },
];

// All videoIds below are verified embeddable via YouTube oEmbed.
export const BOLLYWOOD_TOP_PLAYLIST: RadioTrack[] = [
  { videoId: 'BddP6PYo2gs', title: 'Kesariya', artist: 'Arijit Singh · Brahmastra', durationSec: 268, mood: 'romantic', language: 'hindi' },
  { videoId: 'Umqb9KENgmk', title: 'Tum Hi Ho', artist: 'Arijit Singh · Aashiqui 2', durationSec: 262, mood: 'romantic', language: 'hindi' },
  { videoId: 'g6fnFALEseI', title: 'Kesariya (Acoustic)', artist: 'Pritam, Arijit Singh', durationSec: 230, mood: 'chill', language: 'hindi' },
  { videoId: 'sK7riqg2mr4', title: 'Agar Tum Saath Ho', artist: 'Alka Yagnik, Arijit Singh · Tamasha', durationSec: 341, mood: 'sad', language: 'hindi' },
  { videoId: 'VOLKJJvfAbg', title: 'Bekhayali', artist: 'Sachet-Parampara · Kabir Singh', durationSec: 371, mood: 'sad', language: 'hindi' },
  { videoId: 'fWQpb6T89d4', title: 'Chale Aana', artist: 'Armaan Malik · De De Pyaar De', durationSec: 271, mood: 'sad', language: 'hindi' },
  { videoId: 'k4yXQkG2s1E', title: 'Kala Chashma', artist: 'Badshah, Neha Kakkar', durationSec: 187, mood: 'party', language: 'hindi' },
  { videoId: 'huxhqphtDrM', title: 'Besharam Rang', artist: 'Shilpa Rao · Pathaan', durationSec: 194, mood: 'party', language: 'hindi' },
  { videoId: 'e_vl5aFXB4Q', title: 'Akh Lad Jaave', artist: 'Jubin Nautiyal, Asees Kaur', durationSec: 180, mood: 'party', language: 'hindi' },
  { videoId: 'abiL84EAWSY', title: 'Sultan', artist: 'Sukhwinder Singh, Shadab Faridi', durationSec: 280, mood: 'chill', language: 'hindi' },
  { videoId: '5Eqb_-j3FDA', title: 'Pasoori', artist: 'Ali Sethi, Shae Gill · Coke Studio', durationSec: 224, mood: 'chill', language: 'punjabi' },
  { videoId: 'VNs_cCtdbPc', title: 'Brown Munde', artist: 'AP Dhillon · Gurinder Gill', durationSec: 254, mood: 'party', language: 'punjabi' },
  { videoId: 'LK7-_dgAVQE', title: 'Tauba Tauba', artist: 'Karan Aujla · Bad Newz', durationSec: 207, mood: 'party', language: 'punjabi' },
  { videoId: '9g2tgsYDUnE', title: 'Inthandham', artist: 'SPB Charan · Sita Ramam', durationSec: 215, mood: 'romantic', language: 'telugu' },
  { videoId: 'YO7rue3nKX0', title: 'Butta Bomma', artist: 'Armaan Malik · Ala Vaikunthapurramuloo', durationSec: 198, mood: 'party', language: 'telugu' },
  { videoId: 'wFAj0pW6xX0', title: 'Ramuloo Ramulaa', artist: 'Anurag Kulkarni · Ala Vaikunthapurramuloo', durationSec: 245, mood: 'party', language: 'telugu' },
  { videoId: 'jfKfPfyJRdk', title: 'Lofi Hip Hop Radio', artist: 'Lofi Girl · Study & Relax', durationSec: 0, mood: 'chill', language: 'english' },
  { videoId: '4xDzrJKXOOY', title: 'Synthwave Chill', artist: 'Lofi Girl · Late Night', durationSec: 0, mood: 'chill', language: 'english' },
  { videoId: 'kJQP7kiw5Fk', title: 'Despacito', artist: 'Luis Fonsi ft. Daddy Yankee', durationSec: 282, mood: 'party', language: 'english' },
];

export function buildShuffledRadioQueue(tracks: RadioTrack[] = BOLLYWOOD_TOP_PLAYLIST): RadioTrack[] {
  const copy = [...tracks];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function buildFilteredRadioQueue(mood: RadioMood, language: RadioLanguage): RadioTrack[] {
  const allTracks = [...LIVE_AUDIO_STATIONS, ...BOLLYWOOD_TOP_PLAYLIST];
  let matched = allTracks.filter(
    track =>
      (mood === 'all' || track.mood === mood) &&
      (language === 'all' || track.language === language)
  );
  if (matched.length === 0) {
    matched = allTracks.filter(
      track =>
        (language !== 'all' && track.language === language) ||
        (mood !== 'all' && track.mood === mood)
    );
  }
  if (matched.length === 0) {
    matched = allTracks;
  }
  const streams = matched.filter(track => Boolean(track.streamUrl));
  const others = buildShuffledRadioQueue(matched.filter(track => !track.streamUrl));
  return [...streams, ...others];
}
