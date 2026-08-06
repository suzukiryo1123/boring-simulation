import React, { useEffect, useMemo, useRef, useState } from "react";

const MAP_W = 520;
const MAP_H = 520;
const SECTION_W = 520;
const SECTION_H = 300;
const DEPTH_MAX = 100;
const BORE_LIMIT = 6;
const HANDLE_R = 12;
const LINE_HIT = 14;
const ELEV_MIN = -80;
const ELEV_MAX = 120;
const CONTOUR_STEP = 20;

const GLOBAL_CSS = `
  * { box-sizing: border-box; }
  html, body, #root { width: 100%; min-width: 0; min-height: 100%; margin: 0; }
  body { display: block !important; background: #f8fafc; overflow-x: hidden; }
  #root { max-width: none !important; margin: 0 !important; padding: 0 !important; text-align: left !important; }
  button { font: inherit; }
  .app-shell { min-height: 100vh; background: #f8fafc; padding: 24px; color: #0f172a; }
  .app-container { width: min(1440px, 100%); margin: 0 auto; display: grid; gap: 24px; }
  .app-container.answer-open { width: min(1880px, 100%); }
  .game-layout { display: grid; grid-template-columns: minmax(0, 1.12fr) minmax(360px, 0.88fr); gap: 24px; align-items: start; }
  .game-layout.answer-mode { grid-template-columns: minmax(390px, 0.92fr) minmax(340px, 0.72fr) minmax(470px, 1.08fr); }
  .game-layout > *, .right-column, .panel, .panel-body { min-width: 0; }
  .right-column { display: grid; gap: 24px; }
  .map-sticky { position: sticky; top: 16px; }
  .right-column.answer-mode, .answer-column { position: sticky; top: 16px; max-height: calc(100vh - 32px); overflow-y: auto; overscroll-behavior: contain; padding-right: 4px; }
  .answer-column { display: grid; gap: 18px; }
  .share-status { color: #047857; font-size: 13px; font-weight: 700; min-height: 20px; }
  .sample-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 12px; width: 100%; }
  .sample-card { min-width: 0; overflow: hidden; }
  .answer-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
  .home-grid { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(320px, 0.9fr); gap: 24px; align-items: stretch; }
  .home-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .home-step { border: 1px solid #dbe4ee; background: #f8fafc; border-radius: 18px; padding: 16px; }
  .button-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  @media (max-width: 1380px) {
    .game-layout.answer-mode { grid-template-columns: minmax(420px, 1fr) minmax(360px, 0.82fr); }
    .answer-column { grid-column: 1 / -1; position: static; max-height: none; overflow: visible; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .right-column.answer-mode { position: sticky; }
  }
  @media (max-width: 1060px) {
    .game-layout, .game-layout.answer-mode, .home-grid { grid-template-columns: 1fr; }
    .map-sticky, .right-column.answer-mode, .answer-column { position: static; max-height: none; overflow: visible; }
    .right-column { width: 100%; }
    .answer-column { grid-template-columns: 1fr; }
  }
  @media (max-width: 760px) {
    .app-shell { padding: 12px; }
    .answer-grid, .home-steps { grid-template-columns: 1fr; }
    .sample-grid { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
  }
  @media (max-width: 460px) {
    .sample-grid { grid-template-columns: 1fr; }
  }
`;

const LAYERS = [
  { key: "topsoil", name: "表土", color: "#8B5E3C" },
  { key: "sand", name: "砂の層", color: "#D9B36C" },
  { key: "mud", name: "泥の層", color: "#7A6F68" },
  { key: "gravel", name: "れきの層", color: "#9B8F7A" },
  { key: "ash", name: "火山灰の層", color: "#C9C4D4" },
  { key: "limestone", name: "石灰岩の層", color: "#A9C8D4" },
  { key: "chert", name: "チャートの層", color: "#B36F68" },
  { key: "bedrock", name: "基盤岩", color: "#5B5E6B" },
] as const;

const DIRECTIONS = ["東", "西", "南", "北"] as const;

type LayerDef = (typeof LAYERS)[number];
type Direction = (typeof DIRECTIONS)[number];
type Screen = "home" | "game";

type Segment = {
  key: string;
  name: string;
  color: string;
  d1: number;
  d2: number;
  thickness: number;
};

type Bore = {
  x: number;
  y: number;
  surfaceZ: number;
  segments: Segment[];
};

type Scenario = ReturnType<typeof generateScenario>;

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

type RandomSource = () => number;

function createSeed() {
  if (typeof crypto !== "undefined" && "getRandomValues" in crypto) {
    const values = new Uint32Array(2);
    crypto.getRandomValues(values);
    return `${values[0].toString(36)}${values[1].toString(36)}`.slice(0, 12);
  }
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1e8).toString(36)}`;
}

function createSeededRandom(seed: string): RandomSource {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rand(min: number, max: number, random: RandomSource) {
  return random() * (max - min) + min;
}

function shuffle<T>(arr: readonly T[], random: RandomSource) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function getSeedFromUrl() {
  if (typeof window === "undefined") return null;
  const value = new URL(window.location.href).searchParams.get("seed");
  return value && /^[a-zA-Z0-9_-]{1,40}$/.test(value) ? value : null;
}

function writeSeedToUrl(seed: string) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("seed", seed);
  window.history.replaceState(null, "", url);
}

const INITIAL_SEED = getSeedFromUrl() ?? createSeed();
writeSeedToUrl(INITIAL_SEED);

function generateScenario(seed: string) {
  const random = createSeededRandom(seed);
  const dipAxis = random() < 0.5 ? "x" : "y";
  const dipSign = random() < 0.5 ? 1 : -1;
  const dipStrength = rand(0.06, 0.16, random);
  const fault = random() < 0.75;
  const faultX = rand(MAP_W * 0.35, MAP_W * 0.65, random);
  const throwSize = fault ? rand(12, 28, random) * (random() < 0.5 ? 1 : -1) : 0;

  // 表土と基盤岩の間に入る地層は、問題ごとに4〜6層生成する。
  // 石灰岩・チャートが出ない問題もあり、同じ種類の地層が
  // 「砂 → れき → 砂」のように離れて再び現れる問題もある。
  const depositCandidates: LayerDef[] = [
    LAYERS[1],
    LAYERS[2],
    LAYERS[3],
    LAYERS[4],
    LAYERS[5],
    LAYERS[6],
  ];
  const depositCount = 4 + Math.floor(random() * 3);
  const deposits = shuffle(depositCandidates, random).slice(0, depositCount);

  if (deposits.length >= 3 && random() < 0.42) {
    const sourceIndex = Math.floor(random() * (deposits.length - 2));
    const repeatIndex =
      sourceIndex +
      2 +
      Math.floor(random() * (deposits.length - sourceIndex - 2));
    deposits[repeatIndex] = deposits[sourceIndex];
  }

  const chosen: LayerDef[] = [LAYERS[0], ...deposits, LAYERS[7]];

  // 地層数が変わっても、基盤岩の上面が概ね82〜94mになるように
  // 各層の厚さを配分する。
  const targetBedrockDepth = rand(82, 94, random);
  const rawThicknesses = chosen.slice(0, -1).map((_, index) =>
    index === 0 ? rand(6, 12, random) : rand(10, 22, random),
  );
  const rawTotal = rawThicknesses.reduce((sum, value) => sum + value, 0);
  const layerDepths = [0];
  let cumulativeDepth = 0;

  for (const thickness of rawThicknesses) {
    cumulativeDepth += (thickness / rawTotal) * targetBedrockDepth;
    layerDepths.push(cumulativeDepth);
  }

  const hill1 = {
    cx: rand(MAP_W * 0.2, MAP_W * 0.8, random),
    cy: rand(MAP_H * 0.2, MAP_H * 0.8, random),
    amp: rand(25, 55, random),
    sx: rand(80, 140, random),
    sy: rand(80, 140, random),
  };
  const hill2 = {
    cx: rand(MAP_W * 0.15, MAP_W * 0.85, random),
    cy: rand(MAP_H * 0.15, MAP_H * 0.85, random),
    amp: rand(10, 35, random) * (random() < 0.6 ? 1 : -1),
    sx: rand(80, 160, random),
    sy: rand(80, 160, random),
  };

  function gaussian(
    x: number,
    y: number,
    g: { cx: number; cy: number; amp: number; sx: number; sy: number },
  ) {
    return (
      g.amp *
      Math.exp(
        -(
          (x - g.cx) ** 2 / (2 * g.sx ** 2) +
          (y - g.cy) ** 2 / (2 * g.sy ** 2)
        ),
      )
    );
  }

  function surfaceElevation(x: number, y: number) {
    const val = gaussian(x, y, hill1) + gaussian(x, y, hill2);
    return clamp(val, ELEV_MIN, ELEV_MAX);
  }

  function structuralOffset(x: number, y: number) {
    const n = dipAxis === "x" ? x - MAP_W / 2 : y - MAP_H / 2;
    let offset = n * dipStrength * dipSign;
    if (fault && x >= faultX) offset += throwSize;
    return clamp(offset, -20, 20);
  }

  function localBoundaryDepths(x: number, y: number) {
    const offset = structuralOffset(x, y);
    const depths = [0];
    for (let i = 1; i < layerDepths.length; i++) {
      const proposed = layerDepths[i] + offset;
      depths.push(Math.max(depths[i - 1] + 6, proposed));
    }

    const deepest = depths[depths.length - 1];
    if (deepest > DEPTH_MAX) {
      const scale = DEPTH_MAX / deepest;
      for (let i = 1; i < depths.length; i++) {
        depths[i] = Math.max(depths[i - 1] + 5, depths[i] * scale);
      }
    }

    for (let i = 1; i < depths.length; i++) {
      depths[i] = clamp(
        depths[i],
        depths[i - 1] + 5,
        DEPTH_MAX - (depths.length - 1 - i) * 3,
      );
    }
    return depths;
  }

  function boundaryElevations(x: number, y: number) {
    const surf = surfaceElevation(x, y);
    const depths = localBoundaryDepths(x, y);
    return depths.map((d, idx) => (idx === 0 ? surf : -d));
  }

  function planeBoundaryElevation(idx: number, x: number, y: number) {
    if (idx === 0) return surfaceElevation(x, y);
    const depths = localBoundaryDepths(x, y);
    return -depths[idx];
  }

  function boreColumn(x: number, y: number) {
    const surfaceZ = surfaceElevation(x, y);
    const boundaryZs = boundaryElevations(x, y);
    const segments: Segment[] = [];

    for (let i = 0; i < chosen.length; i++) {
      const zTop = i === 0 ? surfaceZ : boundaryZs[i];
      const zBottom =
        i < chosen.length - 1 ? boundaryZs[i + 1] : surfaceZ - DEPTH_MAX;

      const d1 = Math.max(0, surfaceZ - zTop);
      const d2 = Math.min(DEPTH_MAX, surfaceZ - zBottom);

      if (d1 >= DEPTH_MAX) break;
      if (d2 <= d1) continue;

      segments.push({
        key: chosen[i].key,
        name: chosen[i].name,
        color: chosen[i].color,
        d1,
        d2,
        thickness: Math.round(d2 - d1),
      });

      if (d2 >= DEPTH_MAX) break;
    }

    return { surfaceZ: Math.round(surfaceZ), segments };
  }

  function contourSegments(level: number) {
    const segs: { x: number; y: number }[][] = [];
    const step = 20;
    for (let y = 0; y < MAP_H; y += step) {
      for (let x = 0; x < MAP_W; x += step) {
        const x2 = Math.min(MAP_W, x + step);
        const y2 = Math.min(MAP_H, y + step);
        const p = [
          { x, y, v: surfaceElevation(x, y) },
          { x: x2, y, v: surfaceElevation(x2, y) },
          { x: x2, y: y2, v: surfaceElevation(x2, y2) },
          { x, y: y2, v: surfaceElevation(x, y2) },
        ];
        const edges = [
          [p[0], p[1]],
          [p[1], p[2]],
          [p[2], p[3]],
          [p[3], p[0]],
        ] as const;
        const pts: { x: number; y: number }[] = [];

        for (const [a, b] of edges) {
          if (
            (a.v <= level && b.v >= level) ||
            (a.v >= level && b.v <= level)
          ) {
            if (a.v === b.v) continue;
            const t = (level - a.v) / (b.v - a.v);
            if (t >= 0 && t <= 1) {
              pts.push({
                x: a.x + (b.x - a.x) * t,
                y: a.y + (b.y - a.y) * t,
              });
            }
          }
        }
        if (pts.length === 2) segs.push([pts[0], pts[1]]);
      }
    }
    return segs;
  }

  function contourLabelPoint(level: number) {
    const segs = contourSegments(level);
    if (!segs.length) return null;
    let best: { x: number; y: number } | null = null;
    for (const seg of segs) {
      const mid = {
        x: (seg[0].x + seg[1].x) / 2,
        y: (seg[0].y + seg[1].y) / 2,
      };
      if (!best || mid.x > best.x) best = mid;
    }
    return best;
  }

  const dipDirection: Direction =
    dipAxis === "x"
      ? dipSign > 0
        ? "東"
        : "西"
      : dipSign > 0
        ? "南"
        : "北";

  return {
    dipAxis,
    dipSign,
    fault,
    faultX,
    throwSize,
    chosen,
    boundaryElevations,
    planeBoundaryElevation,
    boreColumn,
    dipDirection,
    surfaceElevation,
    contourSegments,
    contourLabelPoint,
  };
}

function zToScreenY(z: number) {
  const minZ = ELEV_MIN - DEPTH_MAX;
  const ratio = (ELEV_MAX - z) / (ELEV_MAX - minZ);
  return clamp(ratio * SECTION_H, 0, SECTION_H);
}

function MiniCore({ segments }: { segments: Segment[] }) {
  const ticks = Array.from(
    { length: DEPTH_MAX / 10 + 1 },
    (_, i) => i * 10,
  );

  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        gap: 8,
      }}
    >
      <div
        style={{
          position: "relative",
          width: 32,
          height: 192,
          flexShrink: 0,
          fontSize: 9,
          color: "#64748b",
        }}
      >
        {ticks.map((t) => (
          <div
            key={t}
            style={{
              position: "absolute",
              left: 0,
              display: "flex",
              alignItems: "center",
              gap: 4,
              top: `${(t / DEPTH_MAX) * 100}%`,
              transform: "translateY(-50%)",
            }}
          >
            <span>{t}</span>
            <span
              style={{
                display: "inline-block",
                width: 8,
                borderTop: "1px solid #94a3b8",
              }}
            />
          </div>
        ))}
      </div>

      <div
        style={{
          position: "relative",
          width: 56,
          height: 192,
          overflow: "hidden",
          border: "1px solid #cbd5e1",
          background: "#fff",
          boxShadow: "inset 0 1px 3px rgba(0,0,0,0.08)",
          borderRadius: 12,
          flexShrink: 0,
        }}
      >
        {segments.map((seg, i) => (
          <div
            key={i}
            title={`${seg.name} ${seg.thickness}m`}
            style={{
              position: "absolute",
              left: 0,
              width: "100%",
              top: `${(seg.d1 / DEPTH_MAX) * 100}%`,
              height: `${((seg.d2 - seg.d1) / DEPTH_MAX) * 100}%`,
              background: seg.color,
              borderBottom: "1px solid rgba(255,255,255,0.6)",
            }}
          />
        ))}
      </div>
    </div>
  );
}

function Panel({
  title,
  children,
  className = "",
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`} style={panelStyle}>
      {title ? (
        <div style={{ padding: "20px 20px 8px", fontSize: 22, fontWeight: 700 }}>
          {title}
        </div>
      ) : null}
      <div className="panel-body" style={{ padding: 20 }}>
        {children}
      </div>
    </section>
  );
}

function SliceSection({
  scenario,
  axis,
  slicePos,
  title,
  fromLabel,
  toLabel,
  bores = [],
}: {
  scenario: Scenario;
  axis: "x" | "y";
  slicePos: number;
  title: string;
  fromLabel: string;
  toLabel: string;
  bores?: Bore[];
}) {
  const axisLength = axis === "x" ? MAP_W : MAP_H;
  const samples = Array.from({ length: Math.ceil(axisLength / 4) + 1 }).map(
    (_, i) => Math.min(axisLength, i * 4),
  );

  function toScreenX(pos: number) {
    return (pos / axisLength) * SECTION_W;
  }

  function surfaceAt(pos: number) {
    return axis === "x"
      ? scenario.surfaceElevation(pos, slicePos)
      : scenario.surfaceElevation(slicePos, pos);
  }

  function boundaryZ(idx: number, pos: number) {
    if (idx === 0) return surfaceAt(pos);
    return axis === "x"
      ? scenario.planeBoundaryElevation(idx, pos, slicePos)
      : scenario.planeBoundaryElevation(idx, slicePos, pos);
  }

  function boreGuidePos(bore: Bore) {
    return axis === "x" ? bore.x : bore.y;
  }

  const guideLevels = [];
  for (let lv = ELEV_MAX; lv >= ELEV_MIN - DEPTH_MAX; lv -= 20) {
    guideLevels.push(lv);
  }

  const surfacePath = samples
    .map(
      (pos, i) =>
        `${i === 0 ? "M" : "L"}${toScreenX(pos)} ${zToScreenY(surfaceAt(pos))}`,
    )
    .join(" ");

  const surfaceStartY = zToScreenY(surfaceAt(samples[0]));
  const surfaceEndY = zToScreenY(surfaceAt(samples[samples.length - 1]));
  const aboveSurfaceMask = [
    "M 0 0",
    `L ${SECTION_W} 0`,
    `L ${SECTION_W} ${surfaceEndY}`,
    ...[...samples]
      .reverse()
      .map((pos) => `L ${toScreenX(pos)} ${zToScreenY(surfaceAt(pos))}`),
    `L 0 ${surfaceStartY}`,
    "Z",
  ].join(" ");

  return (
    <Panel title={title}>
      <div
        style={{
          borderRadius: 24,
          overflow: "hidden",
          border: "1px solid #e2e8f0",
          background: "#f8fafc",
        }}
      >
        <svg
          viewBox={`0 0 ${SECTION_W} ${SECTION_H}`}
          style={{ width: "100%", height: "auto", display: "block" }}
        >
          <rect x="0" y="0" width={SECTION_W} height={SECTION_H} fill="#f8fafc" />

          {scenario.chosen.map((layer, idx) => {
            const pointsTop = samples.map(
              (pos) => `${toScreenX(pos)},${zToScreenY(boundaryZ(idx, pos))}`,
            );
            const pointsBottom = [...samples].reverse().map((pos) => {
              const z =
                idx < scenario.chosen.length - 1
                  ? boundaryZ(idx + 1, pos)
                  : ELEV_MIN - DEPTH_MAX;
              return `${toScreenX(pos)},${zToScreenY(z)}`;
            });
            return (
              <polygon
                key={`${layer.key}-${idx}`}
                points={[...pointsTop, ...pointsBottom].join(" ")}
                fill={layer.color}
                opacity="0.97"
              />
            );
          })}

          <path d={aboveSurfaceMask} fill="#f8fafc" stroke="none" />
          <path d={surfacePath} fill="none" stroke="#334155" strokeWidth="3" />

          {scenario.fault && axis === "x" && (
            <line
              x1={(scenario.faultX / MAP_W) * SECTION_W}
              y1={zToScreenY(ELEV_MAX)}
              x2={(scenario.faultX / MAP_W) * SECTION_W}
              y2={zToScreenY(ELEV_MIN - DEPTH_MAX)}
              stroke="#ef4444"
              strokeWidth="4"
              strokeDasharray="8 8"
            />
          )}

          {guideLevels.map((lv) => {
            const y = zToScreenY(lv);
            return (
              <g key={lv}>
                <line x1="0" y1={y} x2={SECTION_W} y2={y} stroke="#cbd5e1" />
                <text x="8" y={y - 4} fontSize="11" fill="#475569">
                  {lv} m
                </text>
              </g>
            );
          })}

          {bores.map((bore, i) => {
            const x = toScreenX(boreGuidePos(bore));
            return (
              <g key={`bore-guide-${i}`}>
                <line
                  x1={x}
                  y1={0}
                  x2={x}
                  y2={SECTION_H}
                  stroke="#64748b"
                  strokeWidth="1.5"
                  strokeDasharray="5 5"
                  opacity="0.4"
                />
                <text x={x + 4} y={16} fontSize="12" fill="#334155" opacity="0.85">
                  {i + 1}
                </text>
              </g>
            );
          })}

          <text x="8" y={SECTION_H - 10} fontSize="13" fill="#334155">
            {fromLabel}
          </text>
          <text x={SECTION_W - 20} y={SECTION_H - 10} fontSize="13" fill="#334155">
            {toLabel}
          </text>
        </svg>
      </div>
    </Panel>
  );
}

function HomePage({ onStart }: { onStart: () => void }) {
  return (
    <div className="app-shell">
      <style>{GLOBAL_CSS}</style>
      <main className="app-container">
        <section className="home-grid">
          <div style={{ ...panelStyle, padding: 32, display: "grid", alignContent: "center" }}>
            <div
              style={{
                width: 58,
                height: 58,
                borderRadius: 18,
                display: "grid",
                placeItems: "center",
                background: "#dbeafe",
                fontSize: 30,
                marginBottom: 18,
              }}
            >
              ⛏
            </div>
            <div style={{ fontSize: "clamp(30px, 5vw, 52px)", fontWeight: 800, lineHeight: 1.15 }}>
              ボーリング調査
              <br />
              シミュレーション
            </div>
            <p style={{ color: "#475569", fontSize: 17, lineHeight: 1.9, maxWidth: 700 }}>
              限られた調査地点の柱状図から、地下の地層の広がり、傾き、断層の有無を推測する中学生向け教材です。
            </p>
            <div className="button-row" style={{ marginTop: 8 }}>
              <button type="button" onClick={onStart} style={largePrimaryButton}>
                調査を始める
              </button>
            </div>
          </div>

          <div style={{ ...panelStyle, padding: 28 }}>
            <div style={{ fontSize: 24, fontWeight: 800, marginBottom: 18 }}>この教材で行うこと</div>
            <div style={{ display: "grid", gap: 12 }}>
              <FeatureRow number="1" title="調査地点を選ぶ" text="地表マップ上の最大6地点でボーリング調査を行います。" />
              <FeatureRow number="2" title="柱状図を比較する" text="地表面を0mとしたサンプルを並べ、地層のつながりを考えます。" />
              <FeatureRow number="3" title="地下構造を予想する" text="地層の傾きと断層の有無を回答します。" />
              <FeatureRow number="4" title="断面図で確かめる" text="縦線・横線を動かし、任意の位置の断面を確認します。" />
            </div>
          </div>
        </section>

        <Panel title="使い方">
          <div className="home-steps">
            <div className="home-step">
              <div style={stepNumberStyle}>1</div>
              <div style={{ fontWeight: 800, marginBottom: 6 }}>地図をクリック</div>
              <div style={{ color: "#64748b", lineHeight: 1.7 }}>調べたい場所を選び、柱状図を集めます。</div>
            </div>
            <div className="home-step">
              <div style={stepNumberStyle}>2</div>
              <div style={{ fontWeight: 800, marginBottom: 6 }}>予想を入力</div>
              <div style={{ color: "#64748b", lineHeight: 1.7 }}>地層の傾きと断層の有無を選択します。</div>
            </div>
            <div className="home-step">
              <div style={stepNumberStyle}>3</div>
              <div style={{ fontWeight: 800, marginBottom: 6 }}>断面図を確認</div>
              <div style={{ color: "#64748b", lineHeight: 1.7 }}>赤・青の線を動かして、地下の様子を確かめます。</div>
            </div>
          </div>
        </Panel>
      </main>
    </div>
  );
}

function FeatureRow({
  number,
  title,
  text,
}: {
  number: string;
  title: string;
  text: string;
}) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "42px minmax(0,1fr)",
        gap: 12,
        alignItems: "start",
        padding: 14,
        borderRadius: 16,
        background: "#f8fafc",
        border: "1px solid #e2e8f0",
      }}
    >
      <div
        style={{
          width: 38,
          height: 38,
          borderRadius: 12,
          background: "#2563eb",
          color: "white",
          display: "grid",
          placeItems: "center",
          fontWeight: 800,
        }}
      >
        {number}
      </div>
      <div>
        <div style={{ fontWeight: 800, marginBottom: 3 }}>{title}</div>
        <div style={{ color: "#64748b", lineHeight: 1.65, fontSize: 14 }}>{text}</div>
      </div>
    </div>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("home");
  const [seed, setSeed] = useState(INITIAL_SEED);
  const [scenario, setScenario] = useState(() => generateScenario(INITIAL_SEED));
  const [shareStatus, setShareStatus] = useState("");
  const [bores, setBores] = useState<Bore[]>([]);
  const [answerVisible, setAnswerVisible] = useState(false);
  const [dipGuess, setDipGuess] = useState<string>("");
  const [faultGuess, setFaultGuess] = useState<string>("");
  const [result, setResult] = useState<{
    dipOk: boolean;
    faultOk: boolean;
    faultAnswer: string;
    dipAnswer: string;
  } | null>(null);
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);
  const [sliceX, setSliceX] = useState(MAP_W / 2);
  const [sliceY, setSliceY] = useState(MAP_H / 2);
  const [dragMode, setDragMode] = useState<"x" | "y" | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const suppressMapClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);

  function resetGame() {
    const nextSeed = createSeed();
    setSeed(nextSeed);
    writeSeedToUrl(nextSeed);
    setScenario(generateScenario(nextSeed));
    setShareStatus("");
    setBores([]);
    setAnswerVisible(false);
    setDipGuess("");
    setFaultGuess("");
    setResult(null);
    setHoverPoint(null);
    setSliceX(MAP_W / 2);
    setSliceY(MAP_H / 2);
    setDragMode(null);
  }

  function startGame() {
    setScreen("game");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function getMapPoint(
    e: MouseEvent | PointerEvent | React.MouseEvent<SVGSVGElement, MouseEvent>,
  ) {
    if (!svgRef.current) return { x: 0, y: 0 };
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = MAP_W / rect.width;
    const scaleY = MAP_H / rect.height;
    return {
      x: clamp((e.clientX - rect.left) * scaleX, 0, MAP_W),
      y: clamp((e.clientY - rect.top) * scaleY, 0, MAP_H),
    };
  }

  function handleMapClick(e: React.MouseEvent<SVGSVGElement>) {
    if (suppressMapClickRef.current) {
      suppressMapClickRef.current = false;
      return;
    }
    if (dragMode || bores.length >= BORE_LIMIT) return;

    const p = getMapPoint(e);
    const roundedX = Math.round(clamp(p.x, 12, MAP_W - 12));
    const roundedY = Math.round(clamp(p.y, 12, MAP_H - 12));
    const bore = scenario.boreColumn(roundedX, roundedY);
    setBores((prev) => [
      ...prev,
      {
        x: roundedX,
        y: roundedY,
        surfaceZ: bore.surfaceZ,
        segments: bore.segments,
      },
    ]);
  }

  function handleMapMove(e: React.MouseEvent<SVGSVGElement>) {
    const p = getMapPoint(e);
    setHoverPoint(p);
    if (dragMode === "x") setSliceX(clamp(p.x, 0, MAP_W));
    if (dragMode === "y") setSliceY(clamp(p.y, 0, MAP_H));
  }

  function beginSliceDrag(
    mode: "x" | "y",
    e: React.PointerEvent<SVGRectElement>,
  ) {
    e.stopPropagation();
    e.preventDefault();
    suppressMapClickRef.current = true;
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
    setDragMode(mode);
  }

  useEffect(() => {
    function handleWindowPointerMove(e: PointerEvent) {
      if (!dragMode || !svgRef.current) return;
      const p = getMapPoint(e);
      setHoverPoint(p);
      if (dragMode === "x") setSliceX(clamp(p.x, 0, MAP_W));
      if (dragMode === "y") setSliceY(clamp(p.y, 0, MAP_H));
    }

    function handleWindowPointerUp() {
      if (!dragMode) return;
      setDragMode(null);
      suppressMapClickRef.current = true;
      suppressTimerRef.current = window.setTimeout(() => {
        suppressMapClickRef.current = false;
        suppressTimerRef.current = null;
      }, 250);
    }

    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerUp);
    return () => {
      window.removeEventListener("pointermove", handleWindowPointerMove);
      window.removeEventListener("pointerup", handleWindowPointerUp);
    };
  }, [dragMode]);

  useEffect(() => {
    return () => {
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, []);

  async function shareCurrentProblem() {
    writeSeedToUrl(seed);
    const url = new URL(window.location.href);
    url.searchParams.set("seed", seed);
    const shareUrl = url.toString();

    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareStatus("共有リンクをコピーしました。生徒に同じURLを配布してください。");
    } catch {
      window.prompt("このURLをコピーして生徒に配布してください。", shareUrl);
      setShareStatus("共有用URLを表示しました。");
    }
  }

  function judge() {
    const dipOk = dipGuess === scenario.dipDirection;
    const faultAnswer = scenario.fault ? "ある" : "ない";
    const faultOk = faultGuess === faultAnswer;
    setResult({
      dipOk,
      faultOk,
      faultAnswer,
      dipAnswer: scenario.dipDirection,
    });
  }

  const score = useMemo(() => {
    if (!result) return null;
    return (result.dipOk ? 50 : 0) + (result.faultOk ? 50 : 0);
  }, [result]);

  const legend = useMemo(() => {
    const seen = new Map<string, LayerDef>();
    scenario.chosen.forEach((l) => seen.set(l.key, l));
    return Array.from(seen.values());
  }, [scenario]);

  const contourLevels = useMemo(() => {
    const arr = [];
    for (let lv = -40; lv <= 80; lv += CONTOUR_STEP) arr.push(lv);
    return arr;
  }, []);

  if (screen === "home") {
    return <HomePage onStart={startGame} />;
  }

  return (
    <div className="app-shell">
      <style>{GLOBAL_CSS}</style>
      <main className={`app-container${answerVisible ? " answer-open" : ""}`}>
        <section style={panelStyle}>
          <div
            style={{
              padding: 24,
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              gap: 16,
              alignItems: "flex-start",
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "clamp(25px, 4vw, 36px)", fontWeight: 800 }}>
                ボーリング調査ゲーム
              </div>
              <p style={{ color: "#475569", margin: "8px 0 0", lineHeight: 1.75 }}>
                地表を上から見て調査地点を選び、柱状図から地下構造を推測します。
              </p>
            </div>
            <div className="button-row">
              <div
                style={{
                  padding: "9px 13px",
                  background: "#e2e8f0",
                  borderRadius: 9999,
                  fontSize: 14,
                  fontWeight: 700,
                }}
              >
                調査回数 {bores.length} / {BORE_LIMIT}
              </div>
              <button type="button" onClick={() => setScreen("home")} style={btnOutline}>
                トップへ戻る
              </button>
              <button type="button" onClick={resetGame} style={btnOutline}>
                新しい問題
              </button>
              <button type="button" onClick={shareCurrentProblem} style={btnPrimary}>
                この問題を共有
              </button>
              <div className="share-status" role="status">{shareStatus}</div>
            </div>
          </div>
        </section>

        <div className={`game-layout${answerVisible ? " answer-mode" : ""}`}>
          <div className="map-sticky" style={{ minWidth: 0 }}>
            <Panel title="地表マップ">
              <p style={{ margin: "0 0 14px", color: "#475569", fontSize: 14, lineHeight: 1.75 }}>
                地図をクリックするとボーリング調査を行います。赤い縦線と青い横線は、線そのものをドラッグして動かします。
              </p>

              <div
                style={{
                  borderRadius: 24,
                  overflow: "hidden",
                  border: "1px solid #e2e8f0",
                  background: "#dcfce7",
                  width: "min(100%, 620px)",
                  margin: "0 auto",
                }}
              >
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${MAP_W} ${MAP_H}`}
                  style={{
                    display: "block",
                    width: "100%",
                    aspectRatio: "1 / 1",
                    cursor: dragMode ? "grabbing" : "crosshair",
                    touchAction: "none",
                  }}
                  onClick={handleMapClick}
                  onMouseMove={handleMapMove}
                  onMouseLeave={() => {
                    if (!dragMode) setHoverPoint(null);
                  }}
                >
                  <rect x="0" y="0" width={MAP_W} height={MAP_H} fill="#dcfce7" />

                  {Array.from({ length: 11 }).map((_, i) => (
                    <line
                      key={`v-${i}`}
                      x1={i * (MAP_W / 10)}
                      y1="0"
                      x2={i * (MAP_W / 10)}
                      y2={MAP_H}
                      stroke="#bbf7d0"
                    />
                  ))}
                  {Array.from({ length: 11 }).map((_, i) => (
                    <line
                      key={`h-${i}`}
                      x1="0"
                      y1={i * (MAP_H / 10)}
                      x2={MAP_W}
                      y2={i * (MAP_H / 10)}
                      stroke="#bbf7d0"
                    />
                  ))}

                  {contourLevels.map((lv) => {
                    const labelPoint = scenario.contourLabelPoint(lv);
                    return (
                      <g key={lv}>
                        {scenario.contourSegments(lv).map((seg, idx) => (
                          <line
                            key={`${lv}-${idx}`}
                            x1={seg[0].x}
                            y1={seg[0].y}
                            x2={seg[1].x}
                            y2={seg[1].y}
                            stroke={lv === 0 ? "#166534" : "#15803d"}
                            strokeWidth={lv % 20 === 0 ? 1.5 : 1}
                            opacity="0.9"
                          />
                        ))}
                        {labelPoint && (
                          <text
                            x={labelPoint.x + 4}
                            y={labelPoint.y - 2}
                            fontSize="9"
                            fill="#166534"
                          >
                            {lv}m
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {hoverPoint && !dragMode && bores.length < BORE_LIMIT && (
                    <g>
                      <line
                        x1={hoverPoint.x}
                        y1="0"
                        x2={hoverPoint.x}
                        y2={MAP_H}
                        stroke="#0f172a"
                        strokeDasharray="5 5"
                        opacity="0.55"
                      />
                      <line
                        x1="0"
                        y1={hoverPoint.y}
                        x2={MAP_W}
                        y2={hoverPoint.y}
                        stroke="#0f172a"
                        strokeDasharray="5 5"
                        opacity="0.55"
                      />
                    </g>
                  )}

                  <line
                    x1={sliceX}
                    y1="0"
                    x2={sliceX}
                    y2={MAP_H}
                    stroke="#ef4444"
                    strokeWidth="3"
                  />
                  <line
                    x1="0"
                    y1={sliceY}
                    x2={MAP_W}
                    y2={sliceY}
                    stroke="#2563eb"
                    strokeWidth="3"
                  />

                  <rect
                    x={sliceX - LINE_HIT / 2}
                    y="0"
                    width={LINE_HIT}
                    height={MAP_H}
                    fill="transparent"
                    style={{ cursor: "ew-resize" }}
                    onPointerDown={(e) => beginSliceDrag("x", e)}
                    onClick={(e) => e.stopPropagation()}
                  />
                  <rect
                    x="0"
                    y={sliceY - LINE_HIT / 2}
                    width={MAP_W}
                    height={LINE_HIT}
                    fill="transparent"
                    style={{ cursor: "ns-resize" }}
                    onPointerDown={(e) => beginSliceDrag("y", e)}
                    onClick={(e) => e.stopPropagation()}
                  />

                  <circle
                    cx={sliceX}
                    cy="18"
                    r={HANDLE_R}
                    fill="#ef4444"
                    stroke="#111827"
                    strokeWidth="2"
                    pointerEvents="none"
                  />
                  <circle
                    cx={MAP_W - 18}
                    cy={sliceY}
                    r={HANDLE_R}
                    fill="#2563eb"
                    stroke="#111827"
                    strokeWidth="2"
                    pointerEvents="none"
                  />

                  {bores.map((b, i) => (
                    <g key={i}>
                      <line
                        x1={b.x}
                        y1="0"
                        x2={b.x}
                        y2={MAP_H}
                        stroke="#64748b"
                        strokeWidth="1"
                        strokeDasharray="4 4"
                        opacity="0.22"
                      />
                      <line
                        x1="0"
                        y1={b.y}
                        x2={MAP_W}
                        y2={b.y}
                        stroke="#64748b"
                        strokeWidth="1"
                        strokeDasharray="4 4"
                        opacity="0.22"
                      />
                      <circle
                        cx={b.x}
                        cy={b.y}
                        r="11"
                        fill="#f59e0b"
                        stroke="#111827"
                        strokeWidth="2"
                      />
                      <text x={b.x - 4} y={b.y + 4} fontSize="12" fill="#111827">
                        {i + 1}
                      </text>
                    </g>
                  ))}

                  <text x={MAP_W / 2 - 10} y="22" fontSize="18" fill="#334155">
                    北
                  </text>
                  <text x={MAP_W / 2 - 10} y={MAP_H - 10} fontSize="18" fill="#334155">
                    南
                  </text>
                  <text x="10" y={MAP_H / 2} fontSize="18" fill="#334155">
                    西
                  </text>
                  <text x={MAP_W - 28} y={MAP_H / 2} fontSize="18" fill="#334155">
                    東
                  </text>
                </svg>
              </div>

              <div className="button-row" style={{ marginTop: 16 }}>
                <button
                  type="button"
                  onClick={() => setAnswerVisible((v) => !v)}
                  style={btnOutline}
                >
                  {answerVisible ? "答えを隠す" : "答えを見る"}
                </button>
                <button
                  type="button"
                  onClick={judge}
                  style={{
                    ...btnPrimary,
                    opacity: !dipGuess || !faultGuess ? 0.45 : 1,
                    cursor: !dipGuess || !faultGuess ? "not-allowed" : "pointer",
                  }}
                  disabled={!dipGuess || !faultGuess}
                >
                  判定する
                </button>
              </div>
            </Panel>
          </div>

          <div className={`right-column${answerVisible ? " answer-mode" : ""}`}>
            <Panel title="ボーリングサンプル">
              {bores.length === 0 ? (
                <p style={{ color: "#64748b", fontSize: 14, lineHeight: 1.7 }}>
                  まだ調査していません。左の地表マップで地点を選ぶと、ここにサンプルが表示されます。
                </p>
              ) : (
                <div className="sample-grid">
                  {bores.map((b, i) => (
                    <article
                      key={i}
                      className="sample-card"
                      style={{
                        padding: 12,
                        borderRadius: 16,
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                      }}
                    >
                      <div
                        style={{
                          fontWeight: 800,
                          marginBottom: 12,
                          fontSize: 14,
                          textAlign: "center",
                        }}
                      >
                        地点 {i + 1}
                      </div>
                      <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
                        <MiniCore segments={b.segments} />
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: "#475569",
                          textAlign: "center",
                          marginBottom: 4,
                          overflowWrap: "anywhere",
                        }}
                      >
                        東西 {b.x} / 南北 {b.y}
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: "#64748b",
                          textAlign: "center",
                          marginBottom: 5,
                        }}
                      >
                        地点の標高 {b.surfaceZ}m
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: "#64748b",
                          textAlign: "center",
                          marginBottom: 8,
                        }}
                      >
                        地表面を0mとした柱状図
                      </div>
                      <div style={{ display: "grid", gap: 4, fontSize: 11 }}>
                        {b.segments.map((seg, j) => (
                          <div
                            key={j}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 6,
                              minWidth: 0,
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 4,
                                minWidth: 0,
                              }}
                            >
                              <span
                                style={{
                                  display: "inline-block",
                                  width: 10,
                                  height: 10,
                                  flex: "0 0 auto",
                                  borderRadius: 9999,
                                  background: seg.color,
                                }}
                              />
                              <span
                                style={{
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {seg.name}
                              </span>
                            </div>
                            <span style={{ color: "#64748b", flex: "0 0 auto" }}>
                              {seg.thickness}m
                            </span>
                          </div>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="予想してみよう">
              <div style={{ display: "grid", gap: 16 }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>
                    地層はどちらに傾いている？
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    {DIRECTIONS.map((d) => (
                      <button
                        type="button"
                        key={d}
                        onClick={() => setDipGuess(d)}
                        style={dipGuess === d ? btnPrimary : btnOutline}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>
                    断層はある？
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    {["ある", "ない"].map((v) => (
                      <button
                        type="button"
                        key={v}
                        onClick={() => setFaultGuess(v)}
                        style={faultGuess === v ? btnPrimary : btnOutline}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>

                {result && (
                  <div
                    style={{
                      borderRadius: 16,
                      padding: 16,
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      display: "grid",
                      gap: 10,
                    }}
                  >
                    <div style={{ fontWeight: 800, fontSize: 18 }}>
                      結果：{score}点 / 100点
                    </div>
                    <div style={{ fontSize: 14 }}>
                      地層の傾き：正解は「{result.dipAnswer}」
                    </div>
                    <div style={{ fontSize: 14 }}>
                      断層の有無：正解は「{result.faultAnswer}」
                    </div>
                  </div>
                )}
              </div>
            </Panel>

            <Panel title="地層の凡例">
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: 8,
                  fontSize: 14,
                }}
              >
                {legend.map((l) => (
                  <div
                    key={l.key}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      minWidth: 0,
                      borderRadius: 12,
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      padding: "8px 10px",
                    }}
                  >
                    <span
                      style={{
                        display: "inline-block",
                        width: 16,
                        height: 16,
                        flex: "0 0 auto",
                        borderRadius: 9999,
                        background: l.color,
                      }}
                    />
                    <span style={{ minWidth: 0 }}>{l.name}</span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>

          {answerVisible && (
            <aside className="answer-column" aria-label="答えの断面図">
              <SliceSection
                scenario={scenario}
                axis="y"
                slicePos={sliceX}
                bores={bores}
                title={`縦の線で切った断面図（東西 ${Math.round(sliceX)}）`}
                fromLabel="北"
                toLabel="南"
              />
              <SliceSection
                scenario={scenario}
                axis="x"
                slicePos={sliceY}
                bores={bores}
                title={`横の線で切った断面図（南北 ${Math.round(sliceY)}）`}
                fromLabel="西"
                toLabel="東"
              />
            </aside>
          )}
        </div>

      </main>
    </div>
  );
}

const panelStyle: React.CSSProperties = {
  borderRadius: 24,
  boxShadow: "0 8px 24px rgba(15,23,42,0.08)",
  background: "#fff",
  border: "1px solid #e2e8f0",
  overflow: "hidden",
};

const btnPrimary: React.CSSProperties = {
  padding: "10px 14px",
  borderRadius: 14,
  border: "1px solid #2563eb",
  background: "#2563eb",
  color: "#fff",
  cursor: "pointer",
  fontSize: 14,
  fontWeight: 700,
};

const btnOutline: React.CSSProperties = {
  padding: "10px 14px",
  borderRadius: 14,
  border: "1px solid #cbd5e1",
  background: "#fff",
  color: "#0f172a",
  cursor: "pointer",
  fontSize: 14,
  fontWeight: 700,
};

const largePrimaryButton: React.CSSProperties = {
  ...btnPrimary,
  padding: "14px 24px",
  borderRadius: 16,
  fontSize: 17,
};

const stepNumberStyle: React.CSSProperties = {
  width: 34,
  height: 34,
  borderRadius: 11,
  display: "grid",
  placeItems: "center",
  background: "#dbeafe",
  color: "#1d4ed8",
  fontWeight: 800,
  marginBottom: 12,
};
