import { useEffect } from 'react';
import { getSocket } from './socket';

// Silent devices emit no disconnect event. Recheck expiry even when there is no traffic.
export function useDeviceRefresh(refresh: () => void) {
  useEffect(() => {
    const socket = getSocket();
    let pending: number | undefined;
    const schedule = () => {
      if (pending !== undefined || document.hidden) return;
      pending = window.setTimeout(() => {
        pending = undefined;
        refresh();
      }, 500);
    };
    const timer = window.setInterval(schedule, 30000);
    const events = ['connect', 'device:heartbeat', 'sensor:reading'];
    events.forEach(event => socket.on(event, schedule));
    document.addEventListener('visibilitychange', schedule);
    return () => {
      events.forEach(event => socket.off(event, schedule));
      document.removeEventListener('visibilitychange', schedule);
      window.clearTimeout(pending);
      window.clearInterval(timer);
    };
  }, [refresh]);
}
