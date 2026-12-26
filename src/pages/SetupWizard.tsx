import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { provisionDatabase, isProvisioned } from '../utils/supabaseClient';
import { Card } from '../components/ui/Cards';
import { Button } from '../components/ui/Button';
import { SuryaMark } from '../components/ui/SuryaMark';
import { usePageTitle } from '../hooks/usePageTitle';

export default function SetupWizard() {
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  usePageTitle('Setup');

  if (isProvisioned()) {
    return <Navigate to="/login" replace />;
  }

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmedUrl = url.trim();
    const trimmedKey = key.trim();
    try {
      const parsed = new URL(trimmedUrl);
      const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
        setError('Project URL must use https:// (or http://localhost for local development).');
        return;
      }
    } catch {
      setError('Enter a valid Supabase Project URL.');
      return;
    }
    if (!trimmedKey) {
      setError('Enter the Supabase anon key.');
      return;
    }
    setIsLoading(true);
    provisionDatabase(trimmedUrl, trimmedKey);
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-background p-4 relative overflow-hidden">

      {/* Background decorations */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-terracotta/5 rounded-full blur-3xl" />

      <Card className="w-full max-w-lg p-8 z-10 mx-4 border-border-cream dark:border-dark-surface">
        <SuryaMark className="mx-auto mb-6 h-20 w-20 rounded-2xl p-1.5" />
        <div className="flex items-center gap-3 mb-6">
          <div className="p-3 bg-surface-hover text-terracotta rounded-lg">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
          </div>
          <div>
            <h2 className="text-xl font-[500] text-text font-serif">System Unprovisioned</h2>
            <p className="text-text-muted text-sm">SURYA Vault Connection Required</p>
          </div>
        </div>

        <div className="bg-surface-hover p-4 rounded-lg mb-6 text-sm border border-border">
          <p className="text-text">
            The platform requires a connection to the CSIR-AMPRI Cloud Vault (Supabase).
            If you are a Master Administrator, please initialize the registry below.
          </p>
        </div>

        {import.meta.env.PROD ? (
          <div className="bg-badge-danger-bg text-badge-danger-fg p-4 rounded-lg text-sm border border-border">
            <p className="font-medium mb-1">Production environment not configured</p>
            <p>
              This production bundle was built without <code>VITE_SUPABASE_URL</code> and{' '}
              <code>VITE_SUPABASE_ANON_KEY</code>. Runtime provisioning is disabled in production builds.
              Rebuild and redeploy with those environment variables configured.
            </p>
          </div>
        ) : (
        <form onSubmit={handleProvision} className="space-y-4">
          {error && (
            <div className="bg-badge-danger-bg text-badge-danger-fg p-3 rounded-lg text-sm">
              {error}
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-text mb-1">
              Project URL
            </label>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full px-4 py-2 bg-background border border-border rounded-[12px] focus:ring-2 focus:ring-focus-blue focus:border-focus-blue outline-none text-text text-sm"
              placeholder="https://xyzcompany.supabase.co"
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text mb-1">
              API Key (Anon)
            </label>
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className="w-full px-4 py-2 bg-background border border-border rounded-[12px] focus:ring-2 focus:ring-focus-blue focus:border-focus-blue outline-none text-text text-sm"
              placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpX..."
              required
            />
          </div>

          <div className="pt-4">
            <Button
              type="submit"
              className="w-full"
              isLoading={isLoading}
            >
              Initialize Vault
            </Button>
          </div>
        </form>
        )}
      </Card>
    </div>
  );
}
