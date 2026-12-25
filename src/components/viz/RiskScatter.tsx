import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { SEMANTIC } from './palette';
import { ChartEmpty } from './ChartEmpty';
import type { RiskPoint } from '../../lib/analytics/riskScatter';

const tick = { fill: 'var(--color-text-muted)', fontSize: 11 };

/** Time elapsed vs money used; points above the diagonal spend faster than time passes. */
export function RiskScatter({ points, height = 280 }: { points: RiskPoint[]; height?: number }) {
  if (points.length === 0) return <ChartEmpty height={height} />;
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 8, right: 16, bottom: 24, left: 12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
          <XAxis type="number" dataKey="elapsedPct" name="Time elapsed" unit="%" domain={[0, 100]} tick={tick}
            label={{ value: 'Time elapsed %', position: 'insideBottom', offset: -8, fill: 'var(--color-text-muted)', fontSize: 11 }} />
          <YAxis type="number" dataKey="utilisedPct" name="Money used" unit="%" domain={[0, 'auto']} tick={tick}
            label={{ value: 'Money used %', angle: -90, position: 'insideLeft', fill: 'var(--color-text-muted)', fontSize: 11 }} />
          <ZAxis type="number" dataKey="sanctioned" range={[40, 400]} name="Sanctioned" />
          <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 100, y: 100 }]} stroke="var(--color-text-muted)" strokeDasharray="4 4" />
          <Tooltip
            cursor={{ strokeDasharray: '3 3' }}
            contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: 8, fontSize: 12 }}
            labelFormatter={() => ''}
            formatter={(v, n) => [n === 'Sanctioned' ? `₹${Number(v).toLocaleString('en-IN')}` : `${v}%`, n]}
          />
          <Scatter data={points} fill={SEMANTIC.brand} fillOpacity={0.6} isAnimationActive={false} name="Projects" />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}
