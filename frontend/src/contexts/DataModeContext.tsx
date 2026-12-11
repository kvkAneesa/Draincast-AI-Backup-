import React, { createContext, useContext, useState } from 'react';
import { DataMode } from '../types';

interface DataModeContextValue {
  dataMode: DataMode;
  setDataMode: (mode: DataMode) => void;
  globalSearch: string;
  setGlobalSearch: (q: string) => void;
}

const DataModeContext = createContext<DataModeContextValue | null>(null);

export function DataModeProvider({ children }: { children: React.ReactNode }) {
  const [dataMode, setDataMode] = useState<DataMode>('all');
  const [globalSearch, setGlobalSearch] = useState<string>('');

  return (
    <DataModeContext.Provider value={{ dataMode, setDataMode, globalSearch, setGlobalSearch }}>
      {children}
    </DataModeContext.Provider>
  );
}

export function useDataMode() {
  const ctx = useContext(DataModeContext);
  if (!ctx) throw new Error('useDataMode must be used within DataModeProvider');
  return ctx;
}
