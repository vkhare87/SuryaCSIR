import { createContext, useContext, useState, useEffect, useMemo, type ReactNode } from 'react';

export type ViewMode = 'AUTO' | 'MOBILE' | 'DESKTOP';
export type DeviceType = 'mobile' | 'tablet' | 'desktop';

interface UIContextType {
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  deviceType: DeviceType;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  /** Whether "/" alone opens search. Can be off: speech input can press single keys by accident (WCAG 2.1.4). */
  slashShortcut: boolean;
  setSlashShortcut: (on: boolean) => void;
}

const UIContext = createContext<UIContextType | undefined>(undefined);

export function UIProvider({ children }: { children: ReactNode }) {
  const [viewMode, setViewMode] = useState<ViewMode>('AUTO');
  const [deviceType, setDeviceType] = useState<DeviceType>('desktop');
  const [slashShortcut, setSlashShortcut] = useState(() => localStorage.getItem('surya_slash_shortcut') !== 'off');

  useEffect(() => {
    localStorage.setItem('surya_slash_shortcut', slashShortcut ? 'on' : 'off');
  }, [slashShortcut]);

  useEffect(() => {
    const handleResize = () => {
      if (viewMode === 'AUTO') {
        const width = window.innerWidth;
        if (width < 768) setDeviceType('mobile');
        else if (width < 1024) setDeviceType('tablet');
        else setDeviceType('desktop');
      } else {
        setDeviceType(viewMode.toLowerCase() as DeviceType);
      }
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [viewMode]);

  const value = useMemo(() => ({
    viewMode,
    setViewMode,
    deviceType,
    isMobile: deviceType === 'mobile',
    isTablet: deviceType === 'tablet',
    isDesktop: deviceType === 'desktop',
    slashShortcut,
    setSlashShortcut,
  }), [viewMode, deviceType, slashShortcut]);

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}

export function useUI() {
  const context = useContext(UIContext);
  if (context === undefined) {
    throw new Error('useUI must be used within a UIProvider');
  }
  return context;
}
