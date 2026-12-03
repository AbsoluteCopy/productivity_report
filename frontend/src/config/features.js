// Real-time task timer. When false, employees enter "Time per Task (mins)"
// manually and submit directly (no live timer, no actual_time recorded).
// To bring the timer back, set VITE_REALTIME_TIMER=true at build time.
export const REALTIME_TIMER_ENABLED = import.meta.env.VITE_REALTIME_TIMER === 'true';
