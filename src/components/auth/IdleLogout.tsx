import { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { IDLE_LIMIT_MS, IDLE_WARNING_MS, idleMs, markActive } from '../../lib/auth/idle';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

// Not `scroll`: the page can scroll itself (chat streaming).
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

export function IdleLogout() {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <IdleWatch /> : null;
}

function IdleWatch() {
  const { expireSession, logout } = useAuth();
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  useEffect(() => {
    markActive();
    // Once the warning is due, only its button counts as activity. This also
    // stops a mouse move from reviving a session when a laptop wakes up.
    const onActivity = () => {
      const idle = idleMs();
      if (idle > 1000 && idle < IDLE_LIMIT_MS - IDLE_WARNING_MS) markActive();
    };
    const timer = setInterval(() => {
      const left = IDLE_LIMIT_MS - idleMs();
      if (left <= 0) void expireSession();
      else setSecondsLeft(left <= IDLE_WARNING_MS ? Math.ceil(left / 1000) : null);
    }, 1000);
    ACTIVITY.forEach(e => window.addEventListener(e, onActivity, { capture: true, passive: true }));
    return () => {
      clearInterval(timer);
      ACTIVITY.forEach(e => window.removeEventListener(e, onActivity, { capture: true }));
    };
  }, [expireSession]);

  const stay = () => {
    // The clock may have run out between two ticks (sleep): do not revive it.
    if (idleMs() >= IDLE_LIMIT_MS) { void expireSession(); return; }
    markActive();
    setSecondsLeft(null);
  };

  return (
    <Modal isOpen={secondsLeft !== null} onClose={stay} title="Are you still there?">
      <p className="text-sm text-text">
        You have not used SURYA for a while. To keep your data safe, you will be signed out in less than
        2 minutes. Work that is not saved can be lost.
      </p>
      {/* Hidden from screen readers: a countdown read out every second is noise. */}
      <p aria-hidden="true" className="mt-3 font-mono tabular-nums text-2xl text-text">
        {Math.floor((secondsLeft ?? 0) / 60)}:{String((secondsLeft ?? 0) % 60).padStart(2, '0')}
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => void logout()}>Sign out now</Button>
        <Button type="button" onClick={stay}>Stay signed in</Button>
      </div>
    </Modal>
  );
}
