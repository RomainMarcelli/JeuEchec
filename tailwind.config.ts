import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}", "./lib/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        board: {
          light: "#f0d9b5",
          dark: "#b58863"
        },
        accent: {
          500: "#0ea5e9",
          600: "#0284c7"
        }
      },
      boxShadow: {
        panel: "0 12px 28px -12px rgba(8, 47, 73, 0.4)"
      }
    }
  },
  plugins: []
};

export default config;
