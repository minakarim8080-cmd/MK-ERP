import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-ibm-plex-arabic)", "system-ui", "sans-serif"],
      },
      colors: {
        brand: {
          50: "#eff6ff",
          100: "#dbeafe",
          200: "#bfdbfe",
          300: "#93c5fd",
          400: "#60a5fa",
          500: "#3b82f6",
          600: "#2563eb",
          700: "#1d4ed8",
          800: "#1e40af",
          900: "#1e3a8a",
          950: "#172554",
        },
        sidebar: {
          DEFAULT: "#0b1120",
          hover: "#172033",
          active: "#1d4ed8",
          border: "#1e293b",
        },
      },
      boxShadow: {
        card: "0 2px 6px -1px rgba(15, 23, 42, 0.03), 0 10px 28px -6px rgba(37, 99, 235, 0.06)",
        "card-hover":
          "0 14px 34px -8px rgba(37, 99, 235, 0.14), 0 4px 10px -2px rgba(15, 23, 42, 0.04)",
        elevated: "0 22px 48px -12px rgba(15, 23, 42, 0.16)",
        island:
          "0 14px 38px -10px rgba(15, 23, 42, 0.08), 0 2px 8px -2px rgba(37, 99, 235, 0.05)",
      },
    },
  },
  plugins: [],
};

export default config;
