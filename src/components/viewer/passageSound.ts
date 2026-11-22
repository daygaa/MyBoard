// Son d'un passage abîmé (VIEW-67), extrait par ffmpeg (`passage_audio`, media/passage.rs : silence à la place des
// paquets abîmés, le son suivant reste à sa place) et joué par Web Audio, calé sur l'horloge du passage. Un élément
// `<audio>` sur le même fichier ne jouait rien : le moteur repart de l'image clé qui précède, dans la zone abîmée, et
// s'arrête en erreur (mesuré le 21/11).

import { api } from "@/lib/api";
import { usePlayer } from "@/stores/player";

/** Format renvoyé par `passage_audio` : 48 000 échantillons par seconde, 2 voies, f32 entrelacés. */
const RATE = 48_000;
let context: AudioContext | null = null;

/** Octets bruts → son de 2 voies ; null si vide (vidéo sans son). */
function toBuffer(c: AudioContext, bytes: ArrayBuffer): AudioBuffer | null {
  const samples = new Float32Array(bytes, 0, Math.floor(bytes.byteLength / 8) * 2);
  const frames = samples.length / 2;
  if (!frames) return null;
  const buffer = c.createBuffer(2, frames, RATE);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  for (let i = 0; i < frames; i++) {
    left[i] = samples[2 * i];
    right[i] = samples[2 * i + 1];
  }
  return buffer;
}

export type PassageSound = {
  /** (Re)demande le son de `start` à `to` ; il part dès qu'il est prêt, si l'horloge tourne. */
  load: (to: number) => void;
  /** Joue depuis l'instant de l'horloge (reprise après une pause). */
  play: () => void;
  /** Pause. */
  pause: () => void;
  /** Fin du passage. */
  close: () => void;
};

/** Fondu au départ et à l'arrêt du son (VIEW-67, 67.1 : un départ ou un arrêt net fait un clic). */
const FADE_S = 0.01;

/** Volume du lecteur, appliqué au son du passage. */
const level = () => {
  const { volume, muted } = usePlayer.getState();
  return muted ? 0 : volume;
};

/** `start` : instant de la vidéo où commence le son ; `position()` : instant de l'horloge du passage, null en pause. */
export function passageSound(mediaId: number, start: number, position: () => number | null, rate: number): PassageSound {
  let buffer: AudioBuffer | null = null;
  let node: AudioBufferSourceNode | null = null;
  let gain: GainNode | null = null;
  let ask = 0;
  let closed = false;
  // Volume changé pendant le passage (curseur, flèches haut / bas : VIEW-75) : suivi tout de suite.
  const unsubscribe = usePlayer.subscribe(() => {
    if (gain && context) gain.gain.setTargetAtTime(level(), context.currentTime, FADE_S / 3);
  });
  const pause = () => {
    if (node && gain && context) {
      const t = context.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + FADE_S);
      node.stop(t + FADE_S);
      const [n, g] = [node, gain];
      n.onended = () => {
        n.disconnect();
        g.disconnect();
      };
    }
    node = gain = null;
  };
  const play = () => {
    pause();
    const at = position();
    if (!buffer || at === null || closed || at - start >= buffer.duration) return;
    const c = (context ??= new AudioContext());
    void c.resume();
    gain = c.createGain();
    gain.gain.setValueAtTime(0, c.currentTime);
    gain.gain.linearRampToValueAtTime(level(), c.currentTime + FADE_S);
    gain.connect(c.destination);
    node = c.createBufferSource();
    node.buffer = buffer;
    node.playbackRate.value = rate;
    node.connect(gain);
    node.start(0, Math.max(0, at - start));
  };
  return {
    load: (to) => {
      const mine = ++ask;
      api
        .passageAudio(mediaId, start, to)
        .then((bytes) => {
          if (mine !== ask || closed) return;
          buffer = toBuffer((context ??= new AudioContext()), bytes);
          play();
        })
        // Pas de son : l'image reste figée et la vidéo reprend à l'heure.
        .catch(() => {});
    },
    play,
    pause,
    close: () => {
      closed = true;
      unsubscribe();
      pause();
    },
  };
}
