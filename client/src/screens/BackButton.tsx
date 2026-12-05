import { go } from '../app/router';

export function BackButton({ to = () => go({ name: 'home' }) }: { to?: () => void }) {
  return (
    <button className="btn btn-ghost btn-icon" aria-label="Back" onClick={to}>
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M15 5 8 12l7 7"
          stroke="currentColor"
          strokeWidth="2.4"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
