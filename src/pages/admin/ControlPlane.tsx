import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ServerCog } from 'lucide-react';
import { useFeatureControls } from '../../contexts/FeatureControlContext';
import { Card } from '../../components/ui/Cards';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../components/ui/Tabs';
import { PlatformHealth } from '../../components/admin/PlatformHealth';
import { PlatformAuditLog } from '../../components/admin/PlatformAuditLog';
import { PlatformAiSettings } from '../../components/admin/PlatformAiSettings';
import { MfaResetCard } from '../../components/auth/MfaResetCard';
import { NAV_SECTIONS } from '../../constants/navigation';

// Settings pages that already exist; this page links to them instead of copying them.
const SETTINGS_PATHS = [
  '/admin/features', '/admin/access-requests', '/admin/acting', '/admin/rules',
  '/admin/holidays', '/data', '/data/links', '/irins-sync', '/admin/rag',
];

export default function ControlPlane() {
  const { canAccess } = useFeatureControls();

  const links = useMemo(() => {
    const byPath = new Map(NAV_SECTIONS.flatMap(s => s.items).map(i => [i.path, i]));
    return SETTINGS_PATHS.map(p => byPath.get(p)).filter(i => i !== undefined && canAccess(i.path));
  }, [canAccess]);

  return (
    <div className="space-y-8 pb-12">
      <div>
        <h1 className="text-3xl font-[500] text-text uppercase tracking-tight font-serif flex items-center gap-3">
          <ServerCog size={26} className="text-terracotta" /> Control Plane
        </h1>
        <p className="text-text-muted mt-1 text-sm font-medium">
          Platform settings, live health and the log of every admin change, in one place.
        </p>
      </div>

      <Tabs defaultValue="settings">
        <TabsList>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="ai">AI models</TabsTrigger>
          <TabsTrigger value="health">Health</TabsTrigger>
          <TabsTrigger value="audit">Change log</TabsTrigger>
        </TabsList>

        <TabsContent value="settings" className="pt-6">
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
          <div className="mt-6 max-w-xl"><MfaResetCard /></div>
        </TabsContent>
        <TabsContent value="ai" className="pt-6"><PlatformAiSettings /></TabsContent>
        <TabsContent value="health" className="pt-6"><PlatformHealth /></TabsContent>
        <TabsContent value="audit" className="pt-6"><PlatformAuditLog /></TabsContent>
      </Tabs>
    </div>
  );
}
