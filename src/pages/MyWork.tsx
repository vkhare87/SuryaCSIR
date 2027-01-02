import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useHome } from '../contexts/HomeContext';
import { DataRequests } from '../components/work/DataRequests';
import { TodoList } from '../components/work/TodoList';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/Tabs';

export default function MyWork() {
  const { todo, todoReady, ensureLoaded } = useHome();
  const [params, setParams] = useSearchParams();
  const tab = params.has('r') || params.has('tab') ? 'requests' : 'todo';

  useEffect(() => { ensureLoaded(); }, [ensureLoaded]);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}
      className="max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-[500] text-text font-serif">My Work</h1>
        <p className="text-sm text-text-muted mt-1">Everything that waits for you, in one list.</p>
      </div>

      <Tabs value={tab} onValueChange={v => setParams(v === 'todo' ? {} : { tab: 'todo' })} className="space-y-5">
        <TabsList className="flex flex-wrap">
          <TabsTrigger value="todo" className="px-3">
            To do{todoReady && <> <span className="font-mono text-text-muted">{todo.length}</span></>}
          </TabsTrigger>
          <TabsTrigger value="requests" className="px-3">Data requests</TabsTrigger>
        </TabsList>
        <TabsContent value="todo"><TodoList /></TabsContent>
        <TabsContent value="requests"><DataRequests /></TabsContent>
      </Tabs>
    </motion.div>
  );
}
