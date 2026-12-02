import type { CSSProperties } from "react";

import { IS_TWITCH_ONLY } from "../lib/constants";
import {
  LOGO_HEIGHT,
  LOGO_TEXT_D,
  LOGO_TWITCH_ACCENT_D,
  LOGO_TWITCH_TEXT_D,
  LOGO_VIEWBOX,
  LOGO_WIDTH,
  LOGO_X_D,
} from "../lib/logoPaths";

interface LogoProps {
  className?: string;
  style?: CSSProperties;
  /** Accessible name, matching the old img alt text. */
  label?: string;
  /** Override the PUBLIC_TWITCH_ONLY build flag. */
  twitchOnly?: boolean;
}

/**
 * Mixchat wordmark as inline SVG (path data in lib/logoPaths.ts, traced from
 * the legacy raster logos). The X mark, and the Twitch emote in twitch-only
 * builds, fill with --color-accent, so the logo automatically follows the
 * active theme's accent color.
 */
export default function Logo({
  className,
  style,
  label = "Mixchat",
  twitchOnly = IS_TWITCH_ONLY,
}: LogoProps) {
  const text = twitchOnly ? LOGO_TWITCH_TEXT_D : LOGO_TEXT_D;
  const accent = twitchOnly ? LOGO_TWITCH_ACCENT_D : LOGO_X_D;

  return (
    <svg
      viewBox={LOGO_VIEWBOX}
      width={LOGO_WIDTH}
      height={LOGO_HEIGHT}
      className={className}
      // aspect-ratio lets `height: Xpx; width: auto` consumers resolve the
      // width from the wordmark ratio (a square width/height would letterbox it).
      style={{ aspectRatio: `${LOGO_WIDTH} / ${LOGO_HEIGHT}`, ...style }}
      role="img"
      aria-label={label}
    >
      <g style={{ fill: "var(--color-text-white, #fff)" }}>
        {text.map((d, i) => (
          <path key={`text-${i}`} d={d} />
        ))}
      </g>
      <g style={{ fill: "var(--color-accent, #9e4073)" }}>
        {accent.map((d, i) => (
          <path key={`accent-${i}`} d={d} />
        ))}
      </g>
    </svg>
  );
}
