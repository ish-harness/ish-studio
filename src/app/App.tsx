import { RouterProvider } from '@tanstack/react-router';
import { Loader2 } from 'lucide-react';
import { router } from './router';
import { ConnectScreen } from './ConnectScreen';
import { Providers } from './providers';
import { useAuth } from './store';

function AuthGate() {
  const { apiKey, connected } = useAuth();
  if (!apiKey) return <ConnectScreen />;
  if (!connected) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-2 text-sm text-fg-3">
          <Loader2 className="h-4 w-4 animate-spin" /> Connecting to ish-server…
        </div>
      </div>
    );
  }
  return <RouterProvider router={router} />;
}

export function App() {
  return (
    <Providers>
      <AuthGate />
    </Providers>
  );
}
