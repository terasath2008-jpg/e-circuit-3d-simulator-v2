import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

/*
 * Narration for one course lesson. It plays lesson-NN.mp3 when that file exists
 * and renders nothing when it does not.
 *
 * - Single-file offline build: the build embeds the narration files that exist and
 *   sets window.__ECIRCUIT_NARRATION__ (lesson number -> audio data URL). A lesson
 *   that is not in that list has no button.
 * - Normal app: the file is looked up as narration/lesson-NN.mp3 next to the page.
 *   The lookup checks the audio type, so a server that answers missing files with
 *   the web page does not count as a narration file.
 */

declare global {
  interface Window {
    __ECIRCUIT_NARRATION__?: Record<string, string>;
  }
}

export function narrationFileName(lessonNumber: number): string {
  return `lesson-${String(lessonNumber).padStart(2, '0')}.mp3`;
}

const lookups = new Map<number, Promise<string | null>>();

/** Finds the audio for a lesson once per page load. Resolves to a playable address, or null. */
export function findNarration(lessonNumber: number): Promise<string | null> {
  const cached = lookups.get(lessonNumber);
  if (cached) return cached;

  const embedded = typeof window !== 'undefined' ? window.__ECIRCUIT_NARRATION__ : undefined;
  let result: Promise<string | null>;
  if (embedded) {
    result = Promise.resolve(embedded[String(lessonNumber)] ?? null);
  } else {
    const url = `narration/${narrationFileName(lessonNumber)}`;
    result = fetch(url, { method: 'HEAD' })
      .then((res) => {
        const type = res.headers.get('content-type') ?? '';
        return res.ok && type.startsWith('audio/') ? url : null;
      })
      .catch(() => null);
  }
  lookups.set(lessonNumber, result);
  return result;
}

// Only one narration plays at a time: starting one stops the other.
let stopCurrent: (() => void) | null = null;

interface NarrationButtonProps {
  lessonNumber: number;
}

export const NarrationButton: React.FC<NarrationButtonProps> = ({ lessonNumber }) => {
  const [src, setSrc] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let alive = true;
    findNarration(lessonNumber).then((found) => {
      if (alive) setSrc(found);
    });
    return () => {
      alive = false;
    };
  }, [lessonNumber]);

  useEffect(() => {
    return () => {
      const audio = audioRef.current;
      if (audio) audio.pause();
    };
  }, []);

  const toggle = () => {
    if (!src) return;
    let audio = audioRef.current;
    if (!audio) {
      audio = new Audio(src);
      audio.onended = () => setIsPlaying(false);
      audio.onerror = () => setIsPlaying(false);
      audioRef.current = audio;
    }

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }

    if (stopCurrent) stopCurrent();
    const mine = audio;
    stopCurrent = () => {
      mine.pause();
      setIsPlaying(false);
    };
    mine
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false));
  };

  if (!src) return null;

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={isPlaying ? `Pause narration for lesson ${lessonNumber}` : `Play narration for lesson ${lessonNumber}`}
      className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 text-[11px] cursor-pointer"
    >
      {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
      {isPlaying ? 'Pause narration' : 'Play narration'}
    </button>
  );
};
