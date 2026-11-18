import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        nexus: {
          void: "#020617",     // slate-950
          panel: "#0f172a",    // slate-900
          border: "#1e293b",   // slate-800
          cyan: "#22d3ee",     // cyan-400
          indigo: "#6366f1",   // indigo-500
          emerald: "#34d399",  // emerald-400
          amber: "#fbbf24",    // amber-400
          rose: "#f43f5e",     // rose-500
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      boxShadow: {
        "nexus-cyan": "0 0 24px -4px rgba(34, 211, 238, 0.25)",
        "nexus-indigo": "0 0 24px -4px rgba(99, 102, 241, 0.25)",
        "nexus-emerald": "0 0 20px -4px rgba(52, 211, 153, 0.25)",
        "nexus-rose": "0 0 20px -4px rgba(244, 63, 94, 0.28)",
      },
      keyframes: {
        "pulse-glow": {
          "0%, 100%": { opacity: "0.75", transform: "scale(1)" },
          "50%": { opacity: "1", transform: "scale(1.03)" },
        },
        scanline: {
          "0%": { transform: "translateY(-100%)" },
          "100%": { transform: "translateY(100%)" },
        },
        "data-flow": {
          "0%": { strokeDashoffset: "24" },
          "100%": { strokeDashoffset: "0" },
        },
      },
      animation: {
        "pulse-glow": "pulse-glow 2.4s ease-in-out infinite",
        scanline: "scanline 6s linear infinite",
        "data-flow": "data-flow 1.2s linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
