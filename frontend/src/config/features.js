// Real-time task timer. When false, employees enter "Time per Task (mins)"
// manually and submit directly (no live timer, no actual_time recorded).
// To bring the timer back, set VITE_REALTIME_TIMER=true at build time.
// Actual (real-time) worked time is for management only; employees see
// suggested/time-per-task values.
export const canSeeActualTime = () => {
    try {
        const u = JSON.parse(localStorage.getItem('user') || '{}');
        return u?.role !== 'employee';
    } catch {
        return true;
    }
};

export const REALTIME_TIMER_ENABLED = import.meta.env.VITE_REALTIME_TIMER === 'true';
