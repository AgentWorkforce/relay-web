// Agent Relay's mark as a loader. The mark is two shapes: the solid one hands the work on, the echo takes it.
// While it works the echo slides out and back (the relay), the solid one leans into each hand-off, and a
// light runs across both. When the thinking is done ([data-done] on the Thinking State root) both settle into
// the still logo with a small pop. Colours are the mark's own, fixed (see src/shell/brand.tsx).
import { LOGO_MARK_COLORS } from "../../../src/shell/brand";

export function RelayLoader({ size = 16 }: { size?: number }) {
  return (
    <svg className="ar-loader" viewBox="-6 -6 124 103" width={size * (124 / 103)} height={size} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="ar-loader-light" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id="ar-loader-clip">
          <path d="M71.3682 21.7098L54.042 39.036C50.6567 42.4213 50.6568 47.9099 54.042 51.2952L71.3727 68.6259L52.8321 87.1665C48.6005 91.3981 41.7397 91.3981 37.5081 87.1665L3.17369 52.8321C-1.05789 48.6005 -1.0579 41.7397 3.17369 37.5081L37.5081 3.17369C41.7397 -1.0579 48.6005 -1.05789 52.8321 3.17369L71.3682 21.7098Z" />
          <path d="M75.5711 72.8243C78.9563 76.2096 84.445 76.2096 87.8302 72.8243L109.359 51.2952C112.745 47.9099 112.745 42.4213 109.359 39.036L87.8302 17.507C84.445 14.1218 78.9563 14.1218 75.5711 17.507L71.3682 21.7098L88.6989 39.0405C92.0842 42.4258 92.0842 47.9144 88.6989 51.2997L71.3727 68.6259L75.5711 72.8243Z" />
        </clipPath>
      </defs>
      <g className="ar-loader__echo">
        <path
          d="M75.5711 72.8243C78.9563 76.2096 84.445 76.2096 87.8302 72.8243L109.359 51.2952C112.745 47.9099 112.745 42.4213 109.359 39.036L87.8302 17.507C84.445 14.1218 78.9563 14.1218 75.5711 17.507L71.3682 21.7098L88.6989 39.0405C92.0842 42.4258 92.0842 47.9144 88.6989 51.2997L71.3727 68.6259L75.5711 72.8243Z"
          fill={LOGO_MARK_COLORS.echo}
        />
      </g>
      <g className="ar-loader__solid">
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M71.3682 21.7098L54.042 39.036C50.6567 42.4213 50.6568 47.9099 54.042 51.2952L71.3727 68.6259L52.8321 87.1665C48.6005 91.3981 41.7397 91.3981 37.5081 87.1665L3.17369 52.8321C-1.05789 48.6005 -1.0579 41.7397 3.17369 37.5081L37.5081 3.17369C41.7397 -1.0579 48.6005 -1.05789 52.8321 3.17369L71.3682 21.7098Z"
          fill={LOGO_MARK_COLORS.solid}
        />
      </g>
      {/* a soft light running across the mark while it works */}
      <g clipPath="url(#ar-loader-clip)">
        <rect className="ar-loader__light" x="-60" y="-10" width="60" height="111" fill="url(#ar-loader-light)" />
      </g>
    </svg>
  );
}
