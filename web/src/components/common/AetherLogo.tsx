export interface AetherLogoProps {
  size?: number;
}

// Bespoke architectural prism mark representing Property Operations + Cloud AI Brain.
// Uses currentColor / CSS variables only — zero bare hex colors, crisp at any DPI.
export function AetherLogo({ size = 26 }: AetherLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="8"
        fill="var(--ant-color-primary)"
      />
      <path
        d="M16 7.5L23.5 11.8V20.2L16 24.5L8.5 20.2V11.8L16 7.5Z"
        stroke="var(--ant-color-white)"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M16 7.5V16M16 16L23.5 11.8M16 16L8.5 11.8M16 16V24.5"
        stroke="var(--ant-color-white)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.88"
      />
      <circle cx="16" cy="16" r="2.2" fill="var(--ant-color-white)" />
    </svg>
  );
}
