import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ThemeMode, ThemeContextValue } from "@/types/theme";
import {
  applyAccentPalette,
  deriveAccentPalette,
  fetchWindowsAccentColor,
  type WindowsAccentPayload,
} from "@/services/system/accentColor";

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORAGE_KEY = "echo_ui_theme";

function applyResolvedTheme(nextResolved: "light" | "dark") {
  const root = document.documentElement;
  root.setAttribute("data-theme", nextResolved);
  if (nextResolved === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEY) as ThemeMode | null;
    return saved ?? "dark";
  });

  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem(STORAGE_KEY) as ThemeMode | null;
    if (saved === "light" || saved === "dark") return saved;
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }
    return "dark";
  });

  const lastAccentRef = useRef<WindowsAccentPayload | null>(null);

  const syncWindowsAccent = useCallback(async (mode: "light" | "dark") => {
    const payload = await fetchWindowsAccentColor();
    lastAccentRef.current = payload;
    if (payload) {
      applyAccentPalette(deriveAccentPalette(payload.r, payload.g, payload.b, mode));
    } else {
      applyAccentPalette(null);
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");

    const computeResolved = (mode: ThemeMode): "light" | "dark" => {
      if (mode === "system") {
        return media.matches ? "dark" : "light";
      }
      return mode;
    };

    const nextResolved = computeResolved(theme);
    setResolvedTheme(nextResolved);
    applyResolvedTheme(nextResolved);

    const listener = () => {
      if (theme === "system") {
        const auto = media.matches ? "dark" : "light";
        setResolvedTheme(auto);
        applyResolvedTheme(auto);
      }
    };

    media.addEventListener("change", listener);
    return () => media.removeEventListener("change", listener);
  }, [theme]);

  // Apply Windows DWM accent color without triggering React re-renders.
  // Re-checks on window focus/visibilitychange as a lightweight fallback
  // since native WM_DWMCOLORIZATIONCOLORCHANGED hooks are not registered.
  useEffect(() => {
    if (lastAccentRef.current) {
      const p = lastAccentRef.current;
      applyAccentPalette(deriveAccentPalette(p.r, p.g, p.b, resolvedTheme));
    }
    void syncWindowsAccent(resolvedTheme);

    const handleRefresh = () => {
      if (document.visibilityState === "visible") {
        void syncWindowsAccent(resolvedTheme);
      }
    };

    window.addEventListener("focus", handleRefresh);
    document.addEventListener("visibilitychange", handleRefresh);
    return () => {
      window.removeEventListener("focus", handleRefresh);
      document.removeEventListener("visibilitychange", handleRefresh);
    };
  }, [resolvedTheme, syncWindowsAccent]);

  const setTheme = (next: ThemeMode) => {
    setThemeState(next);
    localStorage.setItem(STORAGE_KEY, next);
  };

  const toggleTheme = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  };

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
