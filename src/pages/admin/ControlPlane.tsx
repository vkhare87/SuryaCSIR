import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, ServerCog } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useFeatureControls } from '../../contexts/FeatureControlContext';
import { useToast } from '../../contexts/ToastContext';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Cards';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../components/ui/Tabs';
import { PlatformHealth } from '../../components/admin/PlatformHealth';
import { PlatformAuditLog } from '../../components/admin/PlatformAuditLog';
import { PlatformAiSettings } from '../../components/admin/PlatformAiSettings';
import { PlatformIntegrations } from '../../components/admin/PlatformIntegrations';
import { GoLiveReadinessCard } from '../../components/admin/GoLiveReadinessCard';
import { MfaEnrollmentCard } from '../../components/auth/MfaEnrollmentCard';
import { ALL_NAV_ITEMS } from '../../constants/navigation';
import { refreshAnalyticsViews } from '../../lib/analytics/snapshotsApi';
import { friendlyError } from '../../lib/errors';

// Settings pages that already exist; this page links to them instead of copying them.
const SETTINGS_PATHS = [
  '/admin/features', '/admin/access-requests', '/admin/acting', '/admin/rules',
  '/admin/holidays', '/admin/setup', '/data', '/data/links', '/irins-sync', '/admin/rag',
];

export default function ControlPlane() {
  const { hasPermission } = useAuth();
  const { canAccess } = useFeatureControls();
  const toast = useToast();
  const [refreshingViews, setRefreshingViews] = useState(false);
  const canRefreshViews = hasPermission(['MasterAdmin', 'SystemAdmin']);

  const handleRefreshViews = async () => {
    setRefreshingViews(true);
    try {
      await refreshAnalyticsViews();
      toast.push('Executive analytics snapshots refreshed', 'success');
    } catch (e) {
      toast.push(friendlyError(e, 'Could not refresh analytics views'), 'error');
    } finally {
      setRefreshingViews(false);
    }
  };

  const links = useMemo(() => {
    const byPath = new Map(ALL_NAV_ITEMS.map(i => [i.path, i]));
    return SETTINGS_PATHS.map(p => byPath.get(p)).filter(i => i !== undefined && canAccess(i.path));
  }, [canAccess]);

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-[500] text-text uppercase tracking-tight font-serif flex items-center gap-3">
            <ServerCog size={26} className="text-terracotta" /> Control Plane
          </h1>
          <p className="text-text-muted mt-1 text-sm font-medium">
            Platform settings, live health and the log of every admin change, in one place.
          </p>
        </div>
        {canRefreshViews && (
          <Button
            variant="secondary"
            size="sm"
            isLoading={refreshingViews}
            onClick={() => void handleRefreshViews()}
            className="shrink-0"
          >
            <RefreshCw size={14} className="mr-1.5" />
            Refresh Analytics Views
          </Button>
        )}
      </div>

      <Tabs defaultValue="settings">
        <TabsList>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="readiness">Readiness</TabsTrigger>
          <TabsTrigger value="ai">AI models</TabsTrigger>
          <TabsTrigger value="health">Health</TabsTrigger>
          <TabsTrigger value="integrations">Integrations</TabsTrigger>
          <TabsTrigger value="audit">Change log</TabsTrigger>
        </TabsList>

        <TabsContent value="settings" className="pt-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {links.map(item => item && (
              <Link key={item.path} to={item.path}>
                <Card variant="interactive" className="flex items-center gap-3 h-full">
                  <item.icon size={20} className="text-terracotta shrink-0" />
                  <div>
                    <div className="font-semibold text-text">{item.label}</div>
                    <div className="text-xs text-text-muted">{item.keywords?.join(' · ')}</div>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
          <MfaEnrollmentCard showPolicyControl />
        </TabsContent>
        <TabsContent value="readiness" className="pt-6"><GoLiveReadinessCard /></TabsContent>
        <TabsContent value="ai" className="pt-6"><PlatformAiSettings /></TabsContent>
        <TabsContent value="health" className="pt-6"><PlatformHealth /></TabsContent>
        <TabsContent value="integrations" className="pt-6"><PlatformIntegrations /></TabsContent>
        <TabsContent value="audit" className="pt-6"><PlatformAuditLog /></TabsContent>
      </Tabs>
    </div>
  );
}
