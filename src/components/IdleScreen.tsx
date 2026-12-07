"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { titleFont } from "@/app/title-font";
import AnimatedTitle from "./AnimatedTitle";

// ----------------------------------------------------------------------------------------------- the canteen's wave
const WAVE_GAP = 4;
// How long the wave takes to run from the left edge to the right edge, and how far a cell's start is nudged
// up or down by its row so that the front is wavy instead of a straight line.
const WAVE_TRAVEL_S = 5;
const WAVE_RIPPLE_S = 0.5;

type WaveGrid = { cell: number; cols: number; rows: number };

/** How many cells it takes to cover the window (cell size follows the smaller side, within limits). */
function measureWaveGrid(): WaveGrid {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const cell = Math.round(Math.min(110, Math.max(40, Math.min(w, h) * 0.075)));
  return { cell, cols: Math.ceil(w / (cell + WAVE_GAP)) + 1, rows: Math.ceil(h / (cell + WAVE_GAP)) + 1 };
}

/** Hidden red and white cells that appear column by column from left to right, alternating in both directions. */
function WaveField({ grid }: { grid: WaveGrid }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{
        display: "grid",
        gridTemplateColumns: `repeat(${grid.cols}, ${grid.cell}px)`,
        gridAutoRows: `${grid.cell}px`,
        gap: WAVE_GAP,
        padding: WAVE_GAP,
      }}
    >
      {Array.from({ length: grid.cols * grid.rows }, (_, i) => {
        const row = Math.floor(i / grid.cols);
        const col = i % grid.cols;
        const delay = (col / grid.cols) * WAVE_TRAVEL_S + (Math.sin(row * 0.7) + 1) * 0.5 * WAVE_RIPPLE_S;
        return (
          <div
            key={i}
            className="wave-cell"
            style={{
              ["--tone" as string]: (row + col) % 2 ? "#ffffff" : "#ee8fb0",
              animationDelay: `${delay.toFixed(2)}s`,
            }}
          />
        );
      })}
    </div>
  );
}

// -------------------------------------------------------------------------------------------- the other scenes
const css = (vars: Record<string, string | number>) => vars as React.CSSProperties;

/** Sports: balls bounce across a red court floor (the court booking service). */
function SportsScene() {
  const balls = ["🏸", "🏀", "⚽", "🏓", "🏐", "🎾", "🏸", "⚽"];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-x-0 bottom-0 h-[13%]" style={{ background: "linear-gradient(#e5365f, #be1651)" }}>
        <div className="absolute inset-x-0 top-[40%] h-1 bg-white/70" />
      </div>
      {balls.map((b, i) => (
        <span
          key={i}
          className="idle-cross"
          style={css({ "--c": `${16 + ((i * 5) % 11)}s`, animationDelay: `${-i * 3.1}s`, bottom: "9%" })}
        >
          <span
            className="idle-ball"
            style={css({ "--b": `${1.5 + (i % 4) * 0.3}s`, "--h": `${22 + ((i * 7) % 26)}vh`, "--s": `${34 + (i % 3) * 12}px`, animationDelay: `${-i * 0.37}s` })}
          >
            {b}
          </span>
        </span>
      ))}
    </div>
  );
}

/** Cost notebook: numbers and units drift upwards like a column of figures. */
function CostScene() {
  const things = ["30.000đ", "+", "40.000đ", "×", "12g", "%", "500ml", "−", "1,5kg", "=", "đ", "÷", "25%", "Σ", "100g", "₫", "7,5%", "250ml"];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {things.map((t, i) => (
        <span
          key={i}
          className="idle-rise"
          style={css({
            left: `${3 + ((i * 37) % 92)}%`,
            "--d": `${9 + ((i * 5) % 8)}s`,
            "--s": `${22 + ((i * 11) % 30)}px`,
            "--r": `${((i % 5) - 2) * 14}deg`,
            "--tone": i % 3 === 0 ? "#9f1239" : "#be1651",
            animationDelay: `${-i * 1.3}s`,
          })}
        >
          {t}
        </span>
      ))}
    </div>
  );
}

/** Home and administration: the icons of the services circle around the logo. */
function HomeScene() {
  const icons = ["🍱", "🏸", "🧮", "⚙️", "🚗", "🛏️"];
  return (
    <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-0 w-0">
      <div className="idle-orbit">
        {icons.map((icon, i) => (
          <span key={i} className="idle-orbit-item" style={css({ "--a": `${i * 60}deg` })}>
            <span className="idle-orbit-icon">{icon}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// ----------------------------------------------------------------------------------------------------- the screen
type Scene = "canteen" | "home" | "sports" | "costly";

const SCENES: Record<Scene, { title: string; subtitle: string; background: string }> = {
  canteen: { title: "HMU THC Canteen", subtitle: "Hệ thống đặt ăn tại Canteen", background: "linear-gradient(to bottom, #fbe4ed, #f6d3e1)" },
  home: { title: "Dịch vụ tổng hợp", subtitle: "Phân hiệu Đại học Y Hà Nội tại tỉnh Thanh Hóa", background: "linear-gradient(to bottom, #ffffff, #fde4ea)" },
  sports: { title: "Thể thao Phân hiệu", subtitle: "Đặt sân thể thao", background: "linear-gradient(to bottom, #ffffff, #fdd5de)" },
  costly: { title: "Giá vốn", subtitle: "Sổ tính giá vốn nguyên liệu", background: "linear-gradient(to bottom, #ffffff, #fcdde4)" },
};

/** Each part of the website has its own idle screen. */
function sceneOf(path: string): Scene {
  if (path === "/" || path.startsWith("/admin")) return "home";
  if (path.startsWith("/courts")) return "sports";
  if (path.startsWith("/costly")) return "costly";
  return "canteen";
}

/** How long without any input before the idle screen takes over. */
const IDLE_MS = 45 * 1000;

// Anything that counts as someone being at the screen.
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;

/**
 * Full-screen idle screen: the logo and the title of the part of the site you are in, with its own moving scene
 * (canteen: a wave of cells, courts: bouncing balls, cost notebook: rising figures, home and administration: the
 * services circling the logo). It appears after 45 seconds without input and goes away on the next touch, click, key
 * press or mouse movement. It keeps moving even when the system asks for less motion: it only shows while nobody is
 * using the page, and is the whole point of the screen.
 */
export default function IdleScreen() {
  const scene = sceneOf(usePathname());
  const [idle, setIdle] = useState(false);
  const [grid, setGrid] = useState<WaveGrid | null>(null);
  const lastActivity = useRef(0);
  const idleRef = useRef(false);

  useEffect(() => {
    let wakeTimer: ReturnType<typeof setTimeout> | undefined;
    lastActivity.current = Date.now();

    const onActivity = (e: Event) => {
      lastActivity.current = Date.now();
      if (!idleRef.current) return;
      // A click/tap that wakes the screen must not also press whatever button lies underneath it,
      // so a pointer or touch press leaves the overlay up for a moment to swallow the rest of the click.
      const press = e.type === "pointerdown" || e.type === "touchstart";
      clearTimeout(wakeTimer);
      wakeTimer = setTimeout(
        () => {
          idleRef.current = false;
          setIdle(false);
        },
        press ? 300 : 0,
      );
    };

    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, onActivity, { passive: true });

    const check = setInterval(() => {
      if (!idleRef.current && Date.now() - lastActivity.current >= IDLE_MS) {
        idleRef.current = true;
        setIdle(true);
      }
    }, 1000);

    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity);
      clearInterval(check);
      clearTimeout(wakeTimer);
    };
  }, []);

  // The wave's grid is measured when the idle screen opens and again whenever the window is resized.
  useEffect(() => {
    if (!idle || scene !== "canteen") return;
    const update = () => setGrid(measureWaveGrid());
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [idle, scene]);

  if (!idle) return null;
  const { title, subtitle, background } = SCENES[scene];

  return (
    <div
      role="dialog"
      aria-label="Màn hình chờ"
      className="idle-screen fixed inset-0 z-[100] flex items-center justify-center overflow-hidden px-4 text-center print:hidden"
      style={{ background }}
    >
      {scene === "canteen" && grid && <WaveField grid={grid} />}
      {scene === "sports" && <SportsScene />}
      {scene === "costly" && <CostScene />}
      {scene === "home" && <HomeScene />}
      {/* No panel: the scene runs right through behind the logo and title. A soft white glow and halos keep them readable. */}
      <div
        className="relative px-8 py-8 sm:px-14 sm:py-10"
        style={{
          background:
            "radial-gradient(ellipse closest-side, rgba(255,255,255,0.8) 0%, rgba(255,255,255,0.55) 60%, rgba(255,255,255,0) 100%)",
        }}
      >
        <Image
          src="/logo.webp"
          alt="Đại học Y Hà Nội - Phân hiệu Thanh Hóa"
          width={160}
          height={160}
          className="mx-auto mb-6 h-36 w-36 rounded-full bg-white object-cover shadow-[0_12px_32px_rgba(110,10,50,0.5)] ring-[6px] ring-white animate-logo-float sm:h-44 sm:w-44"
        />
        <div className="[filter:drop-shadow(0_0_2px_#fff)_drop-shadow(0_0_8px_#fff)_drop-shadow(0_4px_6px_rgba(110,10,50,0.35))]">
          <AnimatedTitle key={scene} title={title} subtitle={subtitle} fontClassName={titleFont.className} large />
        </div>
      </div>
    </div>
  );
}
