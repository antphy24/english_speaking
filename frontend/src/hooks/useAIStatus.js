import { useEffect, useState } from 'react';

/** The AI scoring service's state ('ready' | 'busy' | 'exhausted') and its message, checked every 20 seconds. */
export function useAIStatus(apiBase) {
  const [state, setState] = useState({ status: 'ready', message: 'AI is ready' });

  useEffect(() => {
    let isMounted = true;
    const fetchStatus = async () => {
      try {
        const response = await fetch(`${apiBase}/ai-status`);
        if (!response.ok) return;
        const data = await response.json();
        if (isMounted) setState({ status: data.status, message: data.message });
      } catch (error) {
        console.error('Failed to fetch AI status:', error);
      }
    };
    fetchStatus();
    const interval = setInterval(fetchStatus, 20000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [apiBase]);

  return state;
}

export default useAIStatus;
