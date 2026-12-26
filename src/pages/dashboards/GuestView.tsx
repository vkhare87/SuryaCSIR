import { Building2 } from 'lucide-react';
import { useData } from '../../contexts/DataContext';
import { useHome } from '../../contexts/HomeContext';
import { NoticesBlock } from '../../components/home/common/NoticesBlock';
import { KpiCard } from '../../components/ui/KpiCard';
import { InsightsStrip } from '../../components/viz/InsightsStrip';
import { Card } from '../../components/ui/Cards';

export function GuestView() {
  // Guests may read divisions only; staff, projects and outputs would always show 0.
  const { divisions } = useData();
  const { notices = [] } = useHome();

  const activeDivisions = divisions.filter(d => d.divStatus === 'Active').length;

  return (
    <div className="space-y-8 pb-12">
      <div>
        <h1 className="text-3xl font-[500] text-text uppercase tracking-tight font-serif">
          CSIR-AMPRI Overview
        </h1>
        <p className="text-stone-gray mt-1 text-sm font-medium">
          Guest view — read-only institute summary
        </p>
      </div>

      <InsightsStrip cols={4}>
        <KpiCard label="Divisions" value={activeDivisions} icon={<Building2 size={18} />} sublabel="Active research units" />
      </InsightsStrip>

      <Card className="p-0 overflow-hidden">
        <div className="px-6 py-4 border-b border-border-cream">
          <h2 className="text-base font-semibold text-text uppercase tracking-wide">Research Divisions</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-surface-hover">
                <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-stone-gray">Division</th>
                <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-stone-gray">Research Areas</th>
                <th className="px-6 py-3 text-left text-[11px] font-semibold uppercase tracking-widest text-stone-gray">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-cream">
              {divisions.map(d => (
                <tr key={d.divCode} className="hover:bg-surface-hover transition-colors">
                  <td className="px-6 py-3">
                    <div className="font-medium text-text">{d.divName}</div>
                    <div className="text-[11px] text-warm-silver font-mono">{d.divCode}</div>
                  </td>
                  <td className="px-6 py-3 text-stone-gray text-xs max-w-[280px]">{d.divResearchAreas}</td>
                  <td className="px-6 py-3">
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      d.divStatus === 'Active' ? 'bg-archive-green/10 text-archive-green' : 'bg-surface-hover text-stone-gray'
                    }`}>
                      {d.divStatus}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {notices.length > 0 && <NoticesBlock />}
    </div>
  );
}
