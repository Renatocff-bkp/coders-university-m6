import { useEffect, useState } from 'react';

import { loadCronTools, type CronTools } from '@/lib/cron';

/** Carrega as bibliotecas de cron sob demanda; `undefined` enquanto carrega. */
export function useCronTools(): { tools?: CronTools; failed: boolean } {
  const [state, setState] = useState<{ tools?: CronTools; failed: boolean }>({
    failed: false,
  });
  useEffect(() => {
    let active = true;
    loadCronTools().then(
      (tools) => active && setState({ tools, failed: false }),
      () => active && setState({ failed: true }),
    );
    return () => {
      active = false;
    };
  }, []);
  return state;
}
