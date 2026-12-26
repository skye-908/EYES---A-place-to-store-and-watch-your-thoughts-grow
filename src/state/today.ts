import { useEffect, useState } from 'react';
import { dayKey } from '../lib/activity';

/** Today, as a day key; changes when the day does, also while the app was in the background. */
export function useToday(): string {
  const [day, setDay] = useState(() => dayKey(Date.now()));
  useEffect(() => {
    const check = () => setDay(dayKey(Date.now()));
    const t = window.setInterval(check, 20_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return day;
}
