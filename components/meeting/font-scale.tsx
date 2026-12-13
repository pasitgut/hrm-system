"use client";

import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";

const SCALE_KEY = "thome:font-scale:v1";
const DEFAULT_SCALE = 115;
const MIN_SCALE = 100;
const MAX_SCALE = 140;
const SCALE_STEP = 5;

function readScale() {
  try {
    const saved = Number(window.localStorage.getItem(SCALE_KEY));
    return Number.isFinite(saved) && saved >= MIN_SCALE && saved <= MAX_SCALE && saved % SCALE_STEP === 0
      ? saved
      : DEFAULT_SCALE;
  } catch {
    return DEFAULT_SCALE;
  }
}

function applyScale(scale: number) {
  document.documentElement.style.setProperty("--font-scale", String(scale / 100));
  try {
    window.localStorage.setItem(SCALE_KEY, String(scale));
  } catch {
    // The current page still uses the selected size when storage is unavailable.
  }
}

export function FontScaleRuntime() {
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--font-scale",
      String(readScale() / 100),
    );
  }, []);

  return null;
}

export function FontScaleControl() {
  const [scale, setScale] = useState(DEFAULT_SCALE);

  useEffect(() => {
    const saved = readScale();
    setScale(saved);
    document.documentElement.style.setProperty("--font-scale", String(saved / 100));
  }, []);

  const changeScale = (direction: -1 | 1) => {
    const next = Math.min(
      MAX_SCALE,
      Math.max(MIN_SCALE, scale + direction * SCALE_STEP),
    );
    setScale(next);
    applyScale(next);
  };

  return (
    <div className="font-scale-control">
      <span className="font-scale-label">ขนาดตัวอักษร</span>
      <div className="font-scale-actions" role="group" aria-label="ปรับขนาดตัวอักษร">
        <button
          className="font-scale-button"
          type="button"
          aria-label="ลดขนาดตัวอักษร"
          onClick={() => changeScale(-1)}
          disabled={scale <= MIN_SCALE}
        >
          <Minus size={16} aria-hidden="true" />
        </button>
        <output className="font-scale-value" aria-live="polite">
          {scale}%
        </output>
        <button
          className="font-scale-button"
          type="button"
          aria-label="เพิ่มขนาดตัวอักษร"
          onClick={() => changeScale(1)}
          disabled={scale >= MAX_SCALE}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
