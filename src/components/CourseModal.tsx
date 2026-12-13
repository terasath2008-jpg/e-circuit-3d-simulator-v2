import React from 'react';
import { BookOpen, CheckCircle2, X } from 'lucide-react';
import { COURSE_LESSONS, type CourseLesson } from '../simulation/courseLessons';
import { nextCourseLesson } from '../utils/courseStorage';
import { NarrationButton } from './NarrationButton';

interface CourseModalProps {
  isOpen: boolean;
  enabled: boolean;
  doneLessons: number[];
  onToggleEnabled: (enabled: boolean) => void;
  onOpenLesson: (lesson: CourseLesson) => void;
  onToggleDone: (lessonNumber: number, done: boolean) => void;
  onClose: () => void;
}

const LEVEL_STYLE: Record<CourseLesson['level'], string> = {
  Easy: 'text-emerald-300',
  Medium: 'text-sky-300',
  Hard: 'text-amber-300',
  Extreme: 'text-rose-300',
};

export const CourseModal: React.FC<CourseModalProps> = ({
  isOpen,
  enabled,
  doneLessons,
  onToggleEnabled,
  onOpenLesson,
  onToggleDone,
  onClose,
}) => {
  if (!isOpen) return null;

  const total = COURSE_LESSONS.length;
  const finished = new Set(doneLessons);
  const next = nextCourseLesson(doneLessons, total);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 pointer-events-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Optional course"
        className="w-full max-w-2xl max-h-[82vh] flex flex-col rounded-xl border border-sky-500/40 bg-[#090e1a] shadow-[0_20px_60px_rgba(0,0,0,0.85)] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-900/60">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-sky-400 shrink-0" />
            <div>
              <h2 className="font-display font-bold text-base text-white">Optional Course ({finished.size}/{total} Done)</h2>
              <p className="text-[11px] text-slate-400 mt-0.5">Easy to hard. Only if you want it. Your progress is saved in this browser.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close course"
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => onToggleEnabled(e.target.checked)}
              className="w-4 h-4 accent-sky-500"
            />
            Take the 100-lesson course
          </label>
          {enabled && next !== null && (
            <button
              type="button"
              onClick={() => onOpenLesson(COURSE_LESSONS[next - 1])}
              className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              Continue at lesson {next}
            </button>
          )}
        </div>

        {enabled ? (
          <div className="flex-1 overflow-y-auto lab-scroll p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {COURSE_LESSONS.map((lesson) => {
              const done = finished.has(lesson.number);
              return (
                <div
                  key={lesson.number}
                  className={`p-3 rounded-lg border ${
                    done ? 'bg-emerald-950/30 border-emerald-500/40' : 'bg-slate-900/80 border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className={`text-[11px] font-mono-tech font-semibold ${LEVEL_STYLE[lesson.level]}`}>
                      LESSON {lesson.number} · {lesson.level}
                    </span>
                    {done && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                  </div>
                  <div className="font-display font-bold text-sm text-white">{lesson.title}</div>
                  <div className="text-[11px] text-slate-400 mt-1">{lesson.explanation}</div>
                  <div className="text-[11px] text-slate-300 mt-1">Try this: {lesson.tryThis}</div>
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => onOpenLesson(lesson)}
                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300 text-[11px] cursor-pointer"
                    >
                      Open on workbench
                    </button>
                    <NarrationButton lessonNumber={lesson.number} />
                    <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={(e) => onToggleDone(lesson.number, e.target.checked)}
                        className="w-3.5 h-3.5 accent-emerald-500"
                      />
                      Done
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-4 text-sm text-slate-300">
            The course is off. Tick the box above if you want to take it. The rest of the game works the same either way.
          </div>
        )}
      </div>
    </div>
  );
};
