import type { ReactNode } from "react";
import { ThemeProvider } from "@/hooks/useTheme";
import { DeveloperModeProvider } from "@/hooks/useDeveloperMode";

interface ProvidersProps {
  children: ReactNode;
}

export function Providers({ children }: ProvidersProps) {
  return (
    <ThemeProvider>
      <DeveloperModeProvider>{children}</DeveloperModeProvider>
    </ThemeProvider>
  );
}

export default Providers;
