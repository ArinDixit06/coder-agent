/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "#0d1117",
        accent: "#E8536A",
        // Additional sleek dark hues
        panel: "#161b22",
        borderDark: "#30363d",
        textMain: "#c9d1d9",
        textMuted: "#8b949e",
        textBright: "#f0f6fc",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "monospace"],
      },
    },
  },
  plugins: [],
}
