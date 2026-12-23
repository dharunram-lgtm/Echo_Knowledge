import React, { useEffect, useState } from "react";
import type { AppRoute } from "@/types/navigation";
import { useDeveloperMode } from "@/hooks/useDeveloperMode";
import { AppShell } from "@/components/shell/AppShell";
import { ReaderWorkspace } from "@/components/reader/ReaderWorkspace";
import { Dashboard } from "@/pages/Dashboard";
import { MyKnowledge } from "@/pages/MyKnowledge";
import { AskEcho } from "@/pages/AskEcho";
import { KnowledgeGraph } from "@/pages/KnowledgeGraph";
import { Collections } from "@/pages/Collections";
import { Activity } from "@/pages/Activity";
import { Settings } from "@/pages/Settings";

export interface NavigationOptions {
  previewDocumentId?: string;
}

export interface RouterContextType {
  currentRoute: AppRoute;
  navigate: (route: AppRoute, options?: NavigationOptions) => void;
  previewDocumentId: string | null;
  clearPreviewDocumentId: () => void;
  readerDocumentId: string | null;
  openReader: (documentId: string) => void;
  closeReader: () => void;
}

export const RouterContext = React.createContext<RouterContextType | null>(null);

export function useRouter(): RouterContextType {
  const ctx = React.useContext(RouterContext);
  if (!ctx) {
    throw new Error("useRouter must be used within a RouterProvider");
  }
  return ctx;
}

export const AppRouter: React.FC = () => {
  const { isDeveloperMode } = useDeveloperMode();
  const [currentRoute, setCurrentRoute] = useState<AppRoute>("dashboard");
  const [previewDocumentId, setPreviewDocumentId] = useState<string | null>(null);
  const [readerDocumentId, setReaderDocumentId] = useState<string | null>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isDeveloperMode && currentRoute === "activity") {
      setCurrentRoute("dashboard");
    }
  }, [isDeveloperMode, currentRoute]);

  const navigate = React.useCallback((route: AppRoute, options?: NavigationOptions) => {
    setCurrentRoute(route);
    if (options?.previewDocumentId) {
      setPreviewDocumentId(options.previewDocumentId);
    }
  }, []);

  const clearPreviewDocumentId = React.useCallback(() => {
    setPreviewDocumentId(null);
  }, []);

  const openReader = React.useCallback((documentId: string) => {
    if (!documentId) return;
    setReaderDocumentId((prev) => {
      if (prev === documentId) return prev;
      if (!prev && typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
        previousFocusRef.current = document.activeElement;
      }
      return documentId;
    });
  }, []);

  const closeReader = React.useCallback(() => {
    setReaderDocumentId(null);
    const target = previousFocusRef.current;
    previousFocusRef.current = null;
    if (target) {
      requestAnimationFrame(() => target.focus());
    }
  }, []);

  const renderPage = () => {
    switch (currentRoute) {
      case "dashboard":
        return <Dashboard />;
      case "my-knowledge":
        return <MyKnowledge />;
      case "ask-echo":
        return <AskEcho />;
      case "knowledge-graph":
        return <KnowledgeGraph />;
      case "collections":
        return <Collections />;
      case "activity":
        return <Activity />;
      case "settings":
        return <Settings />;
      default:
        return <Dashboard />;
    }
  };

  return (
    <RouterContext.Provider
      value={{
        currentRoute,
        navigate,
        previewDocumentId,
        clearPreviewDocumentId,
        readerDocumentId,
        openReader,
        closeReader,
      }}
    >
        <div
          inert={Boolean(readerDocumentId)}
          aria-hidden={Boolean(readerDocumentId)}
          className={readerDocumentId ? "pointer-events-none select-none" : undefined}
        >
          <AppShell currentRoute={currentRoute} onNavigate={navigate}>
            {renderPage()}
          </AppShell>
        </div>
        {readerDocumentId && (
          <ReaderWorkspace documentId={readerDocumentId} onExit={closeReader} />
        )}
    </RouterContext.Provider>
  );
};

export default AppRouter;

