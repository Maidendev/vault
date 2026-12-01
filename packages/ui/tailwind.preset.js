// Tailwind preset shared by the desktop renderer and the website. Every colour
// reads a token from src/tokens.css, so a light theme only has to swap tokens.

/** @param {string} token */
const hsl = (token) => `hsl(var(--${token}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: [],
  theme: {
    extend: {
      colors: {
        background: hsl("background"),
        foreground: hsl("foreground"),
        border: hsl("border"),
        input: hsl("input"),
        ring: hsl("ring"),
        raised: hsl("raised"),
        accent: hsl("accent"),
        track: hsl("track"),
        bar: hsl("bar"),
        cloud: hsl("cloud"),
        popover: {
          DEFAULT: hsl("popover"),
          foreground: hsl("popover-foreground"),
          border: hsl("popover-border"),
        },
        card: {
          DEFAULT: hsl("card"),
          foreground: hsl("card-foreground"),
          border: hsl("card-border"),
        },
        sidebar: {
          DEFAULT: hsl("sidebar"),
          foreground: hsl("sidebar-foreground"),
          border: hsl("sidebar-border"),
        },
        primary: {
          DEFAULT: hsl("primary"),
          foreground: hsl("primary-foreground"),
          border: hsl("primary-border"),
          text: hsl("primary-text"),
        },
        muted: {
          DEFAULT: hsl("muted"),
          foreground: hsl("muted-foreground"),
        },
        selected: {
          DEFAULT: hsl("selected"),
          strong: hsl("selected-strong"),
          foreground: hsl("selected-foreground"),
          track: hsl("selected-track"),
          bar: hsl("selected-bar"),
        },
        success: { DEFAULT: hsl("success"), bg: hsl("success-bg"), text: hsl("success-text") },
        warning: { DEFAULT: hsl("warning"), bg: hsl("warning-bg"), text: hsl("warning-text") },
        error: { DEFAULT: hsl("destructive"), bg: hsl("error-bg"), text: hsl("error-text") },
      },
      fontFamily: {
        sans: "var(--font-sans)",
        mono: "var(--font-mono)",
      },
      borderRadius: {
        control: "var(--radius-control)",
        button: "var(--radius-button)",
        card: "var(--radius-card)",
      },
    },
  },
};
