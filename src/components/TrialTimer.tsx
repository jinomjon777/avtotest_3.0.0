import { Link } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { useTrialStatus, formatTimeRemaining } from '@/hooks/useTrialStatus';
import { useLearnT } from '@/hooks/useLearnT';

/** 24 soatlik sinov qolgan vaqti; bosilsa — Premium sahifasi. */
export const TrialTimer = () => {
  const { isTrialActive, timeRemaining, isPro } = useTrialStatus();
  const tl = useLearnT();

  if (!isTrialActive || isPro) return null;

  return (
    <Link
      to="/pro"
      title={tl("trial.badgeHint")}
      className="flex items-center gap-1.5 px-2 py-1 bg-red-500/10 border border-red-500/30 rounded-md hover:bg-red-500/15 transition-colors"
    >
      <Clock className="w-3.5 h-3.5 text-red-600" />
      <span className="text-xs font-semibold text-red-600 whitespace-nowrap">
        {tl("trial.badge")} · {formatTimeRemaining(timeRemaining)}
      </span>
    </Link>
  );
};