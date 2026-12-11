import React from 'react';
import ReactDOM from 'react-dom/client';
import { AuthProvider } from './contexts/AuthContext';
import { DataModeProvider } from './contexts/DataModeContext';
import { AppRoutes } from './routes/AppRoutes';
import './styles/index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthProvider>
      <DataModeProvider>
        <AppRoutes />
      </DataModeProvider>
    </AuthProvider>
  </React.StrictMode>
);
