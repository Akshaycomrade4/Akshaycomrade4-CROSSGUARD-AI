import React from 'react';

/**
 * Illustrative UI overlay demonstrating how YOLO bounding boxes, ByteTrack IDs,
 * trajectory paths, and risk indicators will render once the Python FastAPI backend
 * streams inference metadata. Strictly labelled as an illustrative UI overlay.
 */
export function DetectionPreviewOverlay({ visible, showTrajectories = true, showZones = true }) {
  if (!visible) return null;

  return (
    <svg
      viewBox="0 0 960 540"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-label="Illustrative AI detection overlay preview"
    >
      {/* Top-left honest label inside overlay */}
      <g transform="translate(18, 18)">
        <rect
          width="330"
          height="28"
          rx="6"
          fill="rgba(11, 18, 32, 0.85)"
          stroke="rgba(34, 211, 238, 0.55)"
        />
        <text
          x="12"
          y="18"
          fill="#22D3EE"
          fontSize="11"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="600"
        >
          UI OVERLAY PREVIEW (SAMPLE — NOT REAL INFERENCE)
        </text>
      </g>

      {/* Illustrative conflict zone polygon */}
      {showZones && (
        <polygon
          points="320,305 630,305 675,410 275,410"
          fill="rgba(239, 68, 68, 0.14)"
          stroke="#EF4444"
          strokeWidth="2"
          strokeDasharray="6 4"
        />
      )}

      {/* Trajectory paths */}
      {showTrajectories && (
        <>
          <polyline
            points="170,382 230,374 295,365 362,356"
            fill="none"
            stroke="#22D3EE"
            strokeWidth="3"
            strokeDasharray="5 4"
          />
          <circle cx="362" cy="356" r="5" fill="#22D3EE" />

          <polyline
            points="690,235 612,268 532,302 456,336"
            fill="none"
            stroke="#EF4444"
            strokeWidth="3"
            strokeDasharray="5 4"
          />
          <circle cx="456" cy="336" r="5" fill="#EF4444" />

          {/* Predicted overlap marker */}
          <rect
            x="388"
            y="322"
            width="64"
            height="46"
            rx="6"
            fill="rgba(239, 68, 68, 0.22)"
            stroke="#EF4444"
            strokeWidth="2"
          />
          <text
            x="392"
            y="314"
            fill="#FCA5A5"
            fontSize="11"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="600"
          >
            TTC ~1.2s (SAMPLE)
          </text>
        </>
      )}

      {/* Pedestrian bounding box 1 */}
      <g>
        <rect
          x="332"
          y="296"
          width="54"
          height="108"
          rx="4"
          fill="rgba(34, 211, 238, 0.08)"
          stroke="#22D3EE"
          strokeWidth="2.5"
        />
        <rect x="332" y="274" width="118" height="22" rx="4" fill="#0B1220" stroke="#22D3EE" />
        <text
          x="338"
          y="289"
          fill="#22D3EE"
          fontSize="11"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="600"
        >
          PED-402 • Sample
        </text>
      </g>

      {/* Pedestrian bounding box 2 */}
      <g>
        <rect
          x="210"
          y="312"
          width="48"
          height="96"
          rx="4"
          fill="rgba(34, 211, 238, 0.08)"
          stroke="#22D3EE"
          strokeWidth="2"
        />
        <rect x="210" y="290" width="112" height="22" rx="4" fill="#0B1220" stroke="#22D3EE" />
        <text
          x="216"
          y="305"
          fill="#22D3EE"
          fontSize="11"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="600"
        >
          PED-405 • Sample
        </text>
      </g>

      {/* Two-wheeler bounding box */}
      <g>
        <rect
          x="448"
          y="265"
          width="112"
          height="92"
          rx="4"
          fill="rgba(239, 68, 68, 0.12)"
          stroke="#EF4444"
          strokeWidth="2.5"
        />
        <rect x="448" y="243" width="128" height="22" rx="4" fill="#0B1220" stroke="#EF4444" />
        <text
          x="454"
          y="258"
          fill="#FCA5A5"
          fontSize="11"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="600"
        >
          TW-118 • HIGH RISK
        </text>
      </g>
    </svg>
  );
}
