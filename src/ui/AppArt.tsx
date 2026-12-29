import type { ReactNode } from "react";
import type { AppId } from "../app/examples.ts";

const PIXEL = 14;
const SHIP = [
  "....#....",
  "...###...",
  "...###...",
  ".#.###.#.",
  ".#######.",
  "#########",
  "##.###.##",
];

function Pixels({ rows, x, y }: { readonly rows: readonly string[]; x: number; y: number }) {
  return rows.flatMap((row, line) =>
    [...row].flatMap((cell, column) =>
      cell === "#"
        ? [
            <rect
              // The drawing never changes, so a place is as good as a name.
              key={`${line} ${column}`}
              className="solid"
              x={x + column * PIXEL}
              y={y + line * PIXEL}
              width={PIXEL + 0.5}
              height={PIXEL + 0.5}
            />,
          ]
        : [],
    ),
  );
}

interface CandleProps {
  readonly x: number;
  readonly top: number;
  readonly height: number;
  readonly isUp: boolean;
}

function Candle({ x, top, height, isUp }: CandleProps) {
  return (
    <>
      <path className="thin" d={`M${x + 11} ${top - 16}v${height + 32}`} />
      <rect className={isUp ? "solid" : "mid"} x={x} y={top} width={22} height={height} rx={4} />
    </>
  );
}

function Person({ x, isYou }: { readonly x: number; readonly isYou: boolean }) {
  return (
    <g className={isYou ? "solid" : "mid"}>
      <circle cx={x} cy={84} r={22} />
      <path d={`M${x - 38} 160a38 38 0 0 1 76 0z`} />
    </g>
  );
}

const KEY = "M0-34a34 34 0 1 0 31 48h33l12-12 12 12 14-14-14-14h-57a34 34 0 0 0-31-20z";

/** Where each drawing begins and how wide it is. All of them are 220 high. */
const PLACES: Record<AppId, string> = {
  grow: "20 0 320 220",
  arcade: "0 0 360 220",
  agent: "0 0 360 220",
  shop: "54 0 212 220",
  phone: "60 0 224 220",
  staker: "30 0 265 220",
  desk: "40 0 259 220",
  trader: "20 0 286 220",
  keeper: "46 0 218 220",
  accountant: "50 0 230 220",
  admin: "22 0 320 220",
  recovery: "27 0 246 220",
  own: "0 0 330 220",
};

/** One drawing for each app, in the app's own color. */
const ART: Record<AppId, ReactNode> = {
  grow: (
    <>
      <rect className="pale" x="20" y="164" width="44" height="56" rx="10" />
      <rect className="pale" x="89" y="142" width="44" height="78" rx="10" />
      <rect className="mid" x="158" y="116" width="44" height="104" rx="10" />
      <rect className="mid" x="227" y="86" width="44" height="134" rx="10" />
      <rect className="solid" x="296" y="52" width="44" height="168" rx="10" />
      <path className="line" d="M42 126C130 112 200 84 264 20M228 16l37 3 2 37" />
    </>
  ),
  arcade: (
    <>
      <rect className="pale" width="360" height="220" rx="20" />
      <rect className="mid" x="40" y="28" width="56" height="14" />
      <rect className="mid" x="124" y="28" width="56" height="14" />
      <rect className="mid" x="264" y="28" width="56" height="14" />
      <rect className="mid" x="82" y="50" width="56" height="14" />
      <rect className="mid" x="222" y="50" width="56" height="14" />
      <rect className="solid shot" x="173" y="76" width="14" height="14" />
      <Pixels rows={SHIP} x={117} y={104} />
    </>
  ),
  agent: (
    <>
      <rect className="mid" x="120" y="24" width="240" height="58" rx="24" />
      <text x="240" y="59" textAnchor="middle">
        Book my train for Friday
      </text>
      <rect className="paper" x="0" y="110" width="120" height="58" rx="24" />
      <g className="solid typing">
        <circle cx="38" cy="139" r="6" />
        <circle cx="60" cy="139" r="6" />
        <circle cx="82" cy="139" r="6" />
      </g>
    </>
  ),
  shop: (
    <>
      <circle className="pale" cx="160" cy="110" r="106" />
      <path className="line" d="M130 66q-10-12 0-24t0-24M166 66q-10-12 0-24t0-24" />
      <path className="line" d="M208 102h14a24 24 0 0 1 0 48h-20" />
      <path className="solid" d="M88 86h122v44a44 44 0 0 1-44 44h-34a44 44 0 0 1-44-44z" />
      <rect className="mid" x="72" y="184" width="154" height="10" rx="5" />
    </>
  ),
  phone: (
    <>
      <rect className="solid" x="60" y="4" width="112" height="212" rx="24" />
      <rect className="paper" x="70" y="14" width="92" height="192" rx="16" />
      <circle className="pale" cx="116" cy="102" r="30" />
      <path className="line" d="M103 103l9 9 17-19" />
      <path className="line" d="M206 78q20 32 0 64M234 60q32 50 0 100M262 42q44 68 0 136" />
    </>
  ),
  staker: (
    <>
      <rect className="mid" x="30" y="176" width="70" height="18" rx="9" />
      <rect className="mid" x="122" y="176" width="70" height="18" rx="9" />
      <rect className="mid" x="122" y="153" width="70" height="18" rx="9" />
      <rect className="mid" x="214" y="176" width="70" height="18" rx="9" />
      <rect className="mid" x="214" y="153" width="70" height="18" rx="9" />
      <rect className="mid" x="214" y="130" width="70" height="18" rx="9" />
      <path className="line" d="M249 126V74" />
      <path className="solid" d="M249 82q-46 2-50-42 46-2 50 42zM249 66q0-42 46-46 2 44-46 46z" />
    </>
  ),
  desk: (
    <>
      <rect
        className="mid"
        x="70"
        y="26"
        width="220"
        height="140"
        rx="18"
        transform="rotate(8 180 96)"
      />
      <rect className="solid" x="40" y="54" width="220" height="140" rx="18" />
      <rect className="paper" x="62" y="80" width="40" height="30" rx="7" />
      <rect className="mid" x="62" y="146" width="96" height="10" rx="5" />
      <rect className="mid" x="62" y="164" width="60" height="10" rx="5" />
    </>
  ),
  trader: (
    <>
      <Candle x={20} top={128} height={44} isUp />
      <Candle x={64} top={108} height={36} isUp={false} />
      <Candle x={108} top={92} height={58} isUp />
      <Candle x={152} top={70} height={40} isUp />
      <Candle x={196} top={82} height={50} isUp={false} />
      <Candle x={240} top={48} height={62} isUp />
      <Candle x={284} top={30} height={44} isUp />
    </>
  ),
  keeper: (
    <>
      <rect className="solid" x="60" y="8" width="204" height="196" rx="24" />
      <rect className="paper" x="76" y="24" width="172" height="164" rx="14" />
      <circle className="pale" cx="162" cy="106" r="48" />
      <circle className="line" cx="162" cy="106" r="30" />
      <path className="line" d="M162 62v88M118 106h88" />
      <circle className="solid" cx="162" cy="106" r="11" />
      <rect className="mid" x="46" y="50" width="14" height="36" rx="5" />
      <rect className="mid" x="46" y="126" width="14" height="36" rx="5" />
    </>
  ),
  accountant: (
    <>
      <rect className="paper" x="50" y="0" width="230" height="220" rx="16" />
      {[36, 80, 124].map((y) => (
        <g key={y}>
          <circle className="solid" cx="86" cy={y + 6} r="13" />
          <path className="check" d={`M80 ${y + 6}l4 5 8-9`} />
          <rect className="pale" x="114" y={y} width="86" height="12" rx="6" />
          <rect className="mid" x="220" y={y} width="34" height="12" rx="6" />
        </g>
      ))}
      <rect className="solid" x="74" y="172" width="182" height="16" rx="8" />
    </>
  ),
  admin: (
    <>
      <Person x={60} isYou={false} />
      <Person x={250} isYou={false} />
      <circle className="site-hole" cx="155" cy="84" r="30" />
      <Person x={155} isYou />
      <circle className="paper" cx="318" cy="120" r="24" />
      <path className="line" d="M318 109v22M307 120h22" />
    </>
  ),
  recovery: (
    <>
      <path className="lost" d={KEY} transform="translate(78 78) scale(1.5)" />
      <path className="solid" d={KEY} transform="translate(120 138) scale(1.5)" />
      <circle className="site-hole" cx="112" cy="138" r="16" />
    </>
  ),
  own: (
    <>
      <rect className="paper" width="330" height="216" rx="18" />
      <rect className="solid" x="24" y="28" width="96" height="14" rx="7" />
      <rect className="pale" x="24" y="66" width="282" height="56" rx="12" />
      <rect className="mid" x="24" y="136" width="134" height="54" rx="12" />
      <rect className="empty" x="172" y="136" width="134" height="54" rx="12" />
      <path className="thin" d="M239 153v20M229 163h20" />
    </>
  ),
};

export function AppArt({ id }: { readonly id: AppId }) {
  return (
    <svg className="art" viewBox={PLACES[id]} aria-hidden>
      {ART[id]}
    </svg>
  );
}
