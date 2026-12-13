import { useState } from 'react';
import { Activity } from 'lucide-react';
import { Bar, BarChart } from 'recharts';

export default function Chart() {
  const [count, setCount] = useState<number>(1);
  return <main className="p-4 bg-slate-100">
    <button className="flex gap-2 font-bold" onClick={() => setCount(count + 1)}>
      <Activity size={20} /> Count {count}
    </button>
    <BarChart width={160} height={90} data={[{ value: count }]}>
      <Bar dataKey="value" fill="#2563eb" isAnimationActive={false} />
    </BarChart>
  </main>;
}
